// How res.sendFile() reads send's events, in cases mutation testing found
// unchecked. A HEAD response ends with no body stream, so res.sendFile() knows
// the transfer was not aborted only from send's `file` event, which send emits
// from three places; nothing checked the last two (a file found through
// `extensions`, an index file). And a client that goes away while the file is
// streaming is told apart from a finished transfer by the `stream` event. Two
// more: the callback runs once when send reports a directory after the client
// went away, and a failed write isn't passed to next().

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import express from '../'
import request from 'supertest'

const FIXTURES = path.join(__dirname, 'fixtures')

// An app that sends `file` with `options`, and the error its callback got.
function app(file: string, options: Record<string, unknown>) {
  let called: (err: unknown) => void = function () {}
  const result = new Promise(function (resolve) {
    called = resolve
  })
  const app = express()
  app.get('/', function (req, res) {
    res.sendFile(file, options, function (err) {
      called(err)
    })
  })
  return { app, result }
}

describe('res.sendFile() after HEAD', function () {
  it('calls back with no error for a file found through extensions', async function () {
    const { app: server, result } = app(path.join(FIXTURES, 'name'), { extensions: ['txt'] })
    await request(server).head('/').expect(200)
    assert.strictEqual(await result, undefined)
  })

  it('calls back with no error for an index file', async function () {
    // send looks for an index only after a "/", on Windows too
    const { app: server, result } = app(path.join(FIXTURES, 'blog') + '/', {})
    await request(server).head('/').expect(200)
    assert.strictEqual(await result, undefined)
  })
})

describe('res.sendFile() when the client goes away', function () {
  let dir: string
  let big: string

  before(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'express-sendfile-'))
    big = path.join(dir, 'big.bin')
    fs.writeFileSync(big, Buffer.alloc(32 * 1024 * 1024))
  })

  after(function () {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('calls back with ECONNABORTED while the file is streaming', async function () {
    let called: (err: unknown) => void = function () {}
    const result = new Promise<unknown>(function (resolve) {
      called = resolve
    })
    const app = express()
    app.get('/', function (req, res) {
      res.sendFile(big, function (err) {
        called(err)
      })
    })

    const server = app.listen(0)
    try {
      await new Promise<void>(function (resolve) {
        server.once('listening', resolve)
      })
      const { port } = server.address() as AddressInfo
      const req = http.get({ port, path: '/' }, function (res) {
        // the first bytes have arrived: the file is streaming
        res.once('data', function () {
          req.destroy()
        })
      })
      req.on('error', function () {})

      const err = (await result) as NodeJS.ErrnoException
      assert.ok(err)
      assert.strictEqual(err.code, 'ECONNABORTED')
    } finally {
      server.close()
    }
  })

  // A client that resets the connection, as above, is an ECONNRESET. A
  // connection closed without an error tells only by the `stream` event that
  // the file wasn't sent whole.
  it('calls back with ECONNABORTED when the connection closes without an error halfway', async function () {
    let called: (err: unknown) => void = function () {}
    const result = new Promise<unknown>(function (resolve) {
      called = resolve
    })
    let close: () => void = function () {}
    const app = express()
    app.get('/', function (req, res) {
      close = function () {
        req.socket.destroy()
      }
      res.sendFile(big, function (err) {
        called(err)
      })
    })

    const server = app.listen(0)
    try {
      await new Promise<void>(function (resolve) {
        server.once('listening', resolve)
      })
      const { port } = server.address() as AddressInfo
      const req = http.get({ port, path: '/' }, function (res) {
        res.on('error', function () {})
        res.once('data', function () {
          // the client reads no more, so the file can't be sent whole
          res.pause()
          close()
        })
      })
      req.on('error', function () {})

      const err = (await result) as NodeJS.ErrnoException
      assert.ok(err)
      assert.strictEqual(err.code, 'ECONNABORTED')
    } finally {
      server.close()
    }
  })
})

describe('res.sendFile() when the connection closes before the file is found', function () {
  // Sends one request to `app`, whose handler closes the connection.
  async function requestTo(app: ReturnType<typeof express>, done: Promise<unknown>) {
    const server = app.listen(0)
    try {
      await new Promise<void>(function (resolve) {
        server.once('listening', resolve)
      })
      const { port } = server.address() as AddressInfo
      http.get({ port, path: '/' }).on('error', function () {})
      await done
    } finally {
      server.close()
    }
  }

  it('calls back once when the path turns out to be a directory', async function () {
    // fs.stat answers only after the callback got ECONNABORTED
    const dir = path.join(FIXTURES, 'blog')
    const realStat = fs.stat
    const calls: unknown[] = []
    let answer: () => void = function () {}
    let answered: () => void = function () {}
    const done = new Promise<void>(function (resolve) {
      answered = resolve
    })
    fs.stat = function (p, cb) {
      if (p !== dir) return realStat.apply(fs, arguments)
      answer = function () {
        realStat.call(fs, p, function (err, stat) {
          cb(err, stat)
          answered()
        })
      }
    } as typeof fs.stat

    const app = express()
    app.get('/', function (req, res) {
      res.sendFile(dir, function (err) {
        calls.push((err as NodeJS.ErrnoException).code)
        if (calls.length === 1) answer()
      })
      req.socket.destroy()
    })

    try {
      await requestTo(app, done)
    } finally {
      fs.stat = realStat
    }
    assert.deepStrictEqual(calls, ['ECONNABORTED'])
  })

  it('does not pass a failed write to next()', async function () {
    const failed = Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' })
    const other = Object.assign(new Error('read EIO'), { code: 'EIO', syscall: 'read' })
    for (const [err, expected] of [
      [failed, []],
      [other, [other]]
    ] as const) {
      const passed: unknown[] = []
      const app = express()
      const done = new Promise<void>(function (resolve) {
        app.get('/', function (req, res) {
          res.sendFile(path.join(FIXTURES, 'name.txt'))
          res.once('close', resolve)
          req.socket.destroy(err)
        })
      })
      app.use(function (err: unknown, req: unknown, res: unknown, next: unknown) {
        passed.push(err)
      })
      await requestTo(app, done)
      assert.deepStrictEqual(passed, expected)
    }
  })
})
