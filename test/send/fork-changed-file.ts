// Not from upstream. A file that changes after its size was read and before its
// content is. In send 1.2.1 (Express 5.3.0) an empty file that had got its content by
// then sent one byte after a response of 0 bytes, so the client couldn't read the next
// response on the connection. A file that had got shorter left the client waiting for
// the rest until the connection timed out.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import express from '../..'
import send from '../../lib/send'

const CODE = 'EXPRESS_ERR_SEND_FILE_CHANGED'

describe('send: a file that changes while it is sent (fork)', function () {
  let root: string
  let server: http.Server
  // one connection, so that a request comes after the one before on it
  let agent: http.Agent

  before(function () {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'express-changed-file-'))
  })

  after(function () {
    fs.rmSync(root, { recursive: true })
  })

  afterEach(function () {
    agent.destroy()
    server.closeAllConnections()
    server.close()
  })

  async function listen(handler: http.RequestListener) {
    agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
    server = http.createServer(handler)
    // the server never closes a connection by itself
    server.keepAliveTimeout = 0
    await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve))
  }

  function get(url: string): Promise<{ status?: number; length?: string; body: string; error?: string }> {
    return new Promise((resolve, reject) => {
      const { port } = server.address() as AddressInfo
      http
        .get({ agent, host: '127.0.0.1', port, path: url }, (res) => {
          const chunks: Buffer[] = []
          const answer = (error?: string) =>
            resolve({
              status: res.statusCode,
              length: res.headers['content-length'],
              body: Buffer.concat(chunks).toString(),
              ...(error && { error })
            })
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () => answer())
          res.on('error', (err: NodeJS.ErrnoException) => answer(err.code))
        })
        .on('error', reject)
    })
  }

  function file(name: string, content: string) {
    const full = path.join(root, name)
    fs.writeFileSync(full, content)
    return full
  }

  describe('an empty file that gets its content', function () {
    it('sends nothing after a response of 0 bytes', async function () {
      const name = file('empty.txt', '')
      const app = express()
      app.use('/static', express.static(root, { setHeaders: () => fs.writeFileSync(name, 'content') }))
      app.get('/next', (_req, res) => void res.send('next'))
      await listen(app)
      assert.deepStrictEqual(await get('/static/empty.txt'), { status: 200, length: '0', body: '' })
      assert.deepStrictEqual(await get('/next'), { status: 200, length: '4', body: 'next' })
    })
  })

  describe('start and end options that leave nothing', function () {
    for (const [start, end] of [
      [3, 2],
      [3, 1],
      [10, 20]
    ] as const) {
      it(`sends nothing for start: ${start}, end: ${end}`, async function () {
        const name = file('ten.txt', '0123456789')
        const calls: unknown[] = []
        const app = express()
        app.get('/part', (_req, res) => void res.sendFile(name, { start, end } as object, (err) => calls.push(err)))
        app.get('/next', (_req, res) => void res.send('next'))
        await listen(app)
        assert.deepStrictEqual(await get('/part'), { status: 200, length: '0', body: '' })
        assert.deepStrictEqual(await get('/next'), { status: 200, length: '4', body: 'next' })
        assert.deepStrictEqual(calls, [undefined])
      })
    }
  })

  describe('a file that gets shorter', function () {
    const LONG = 'x'.repeat(5000)
    const CUT = { status: 200, length: '5000', body: 'x'.repeat(1000), error: 'ECONNRESET' }
    const MESSAGE = 'The file ended after 1000 of 5000 bytes: it changed while it was sent'

    it('closes the connection, and gives the error handler an error, with express.static()', async function () {
      const name = file('long.txt', LONG)
      const seen: unknown[] = []
      const app = express()
      app.use(express.static(root, { setHeaders: () => fs.truncateSync(name, 1000) }))
      app.use(((err, _req, _res, _next) => {
        seen.push([err.status, err.code, err.message])
      }) as express.ErrorRequestHandler)
      await listen(app)
      assert.deepStrictEqual(await get('/long.txt'), CUT)
      assert.deepStrictEqual(seen, [[500, CODE, MESSAGE]])
    })

    it('gives the callback of res.sendFile() the error, once', async function () {
      const name = file('long.txt', LONG)
      const seen: unknown[] = []
      const app = express()
      app.get('/', function (_req, res) {
        const { setHeader } = res
        res.setHeader = function (header, value) {
          if (header === 'Content-Length') fs.truncateSync(name, 1000)
          return setHeader.call(this, header, value)
        }
        res.sendFile(name, (err) => seen.push((err as NodeJS.ErrnoException | undefined)?.code))
      })
      await listen(app)
      assert.deepStrictEqual(await get('/'), CUT)
      await new Promise((resolve) => setImmediate(resolve))
      assert.deepStrictEqual(seen, [CODE])
    })

    it('closes the connection when nothing listens for errors', async function () {
      const name = file('long.txt', LONG)
      const errors: unknown[] = []
      await listen(function (req, res) {
        const stream = send(req, 'long.txt', { root })
        // it would answer with an error page, which throws here: the headers are sent
        stream.error = (...args) => void errors.push(args)
        stream.on('headers', () => fs.truncateSync(name, 1000)).pipe(res)
      })
      assert.deepStrictEqual(await get('/'), CUT)
      assert.deepStrictEqual(errors, [])
    })

    it('trusts another class of stream, which may not count its bytes', async function () {
      file('long.txt', LONG)
      const { createReadStream } = fs
      fs.createReadStream = function () {
        const stream = Object.assign(new PassThrough(), { bytesRead: 0 })
        stream.end(LONG)
        return stream
      } as unknown as typeof fs.createReadStream
      try {
        const seen: unknown[] = []
        const app = express()
        app.use(express.static(root))
        app.use(((err, _req, _res, _next) => {
          seen.push(err)
        }) as express.ErrorRequestHandler)
        await listen(app)
        assert.deepStrictEqual(await get('/long.txt'), { status: 200, length: '5000', body: LONG })
        assert.deepStrictEqual(seen, [])
      } finally {
        fs.createReadStream = createReadStream
      }
    })
  })
})
