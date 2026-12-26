// How res.sendFile() reads send's events, in cases mutation testing found
// unchecked. A HEAD response ends with no body stream, so res.sendFile() knows
// the transfer was not aborted only from send's `file` event, which send emits
// from three places; nothing checked the last two (a file found through
// `extensions`, an index file). And a client that goes away while the file is
// streaming is told apart from a finished transfer by the `stream` event.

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
})
