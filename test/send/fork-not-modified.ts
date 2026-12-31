// Not from upstream. A file's 304 has no Content-Type, and send 1.2.1 sets one and
// removes it again; ours sets it only once it knows that the answer isn't a 304.
// And the text of a Last-Modified date is remembered. Neither may show: the same
// requests go to Express 5.3.0.

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import baseline from 'express-baseline'
import express from '../..'
import type { AddressInfo } from 'node:net'

type Express = typeof express
type Setup = (app: express.Express, from: Express) => void

const DATE = new Date('2026-12-28T10:00:00.400Z')

describe('a file the client has (fork)', function () {
  let root: string

  before(function () {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'send-304-'))
    for (const name of ['a.txt', 'b.html', 'c.unknown', 'noext', 'empty.txt']) {
      fs.writeFileSync(path.join(root, name), name === 'empty.txt' ? '' : name)
      fs.utimesSync(path.join(root, name), DATE, DATE)
    }
  })

  after(function () {
    fs.rmSync(root, { recursive: true })
  })

  /** The bytes `from` answers `request` with, and the names given to setHeader() on the way. */
  function answer(from: Express, setup: Setup, request: string): Promise<{ bytes: string; set: string[] }> {
    const app = from()
    const set: string[] = []
    // no stack traces in the error pages
    app.set('env', 'production')
    // 6.x sends none
    app.disable('x-powered-by')
    app.use((_req, res, next) => {
      const { setHeader } = res
      res.sendDate = false
      res.setHeader = function (name, value) {
        set.push(name)
        return setHeader.call(this, name, value)
      }
      next()
    })
    setup(app, from)
    return new Promise((resolve, reject) => {
      const server = http.createServer(app).listen(0, '127.0.0.1', () => {
        const socket = net.connect((server.address() as AddressInfo).port, '127.0.0.1')
        let bytes = ''
        socket.setEncoding('latin1')
        socket.on('data', (chunk) => (bytes += chunk))
        socket.on('error', (err: NodeJS.ErrnoException) => {
          // After thousands of connections, Windows may have no port or buffer left for
          // the next one until it lets go of old ones: nothing was sent, so ask again
          if (err.syscall === 'connect' && (err.code === 'ENOBUFS' || err.code === 'EADDRINUSE')) {
            setTimeout(() => resolve(answer(from, setup, request)), 100)
          } else {
            reject(err)
          }
        })
        socket.on('close', () => server.close(() => resolve({ bytes, set })))
        socket.write(request + 'Host: a\r\nConnection: close\r\n\r\n')
      })
    })
  }

  /** Express 5.3.0's answer, once ours has the same bytes. */
  async function same(setup: Setup, request: string) {
    const [ours, theirs] = [await answer(express, setup, request), await answer(baseline as Express, setup, request)]
    assert.strictEqual(ours.bytes, theirs.bytes, request)
    return ours
  }

  const files: Setup = (app, from) => app.use(from.static(root))
  const get = (name: string, ...headers: string[]) =>
    ['GET /' + name + ' HTTP/1.1', ...headers].map((line) => line + '\r\n').join('')

  const CONDITIONS = [
    'If-None-Match: *',
    'If-None-Match: "x"',
    'If-Modified-Since: Mon, 28 Dec 2026 10:00:00 GMT',
    'If-Modified-Since: Mon, 28 Dec 2026 09:59:59 GMT',
    'If-Match: "x"',
    'If-Match: *',
    'If-Unmodified-Since: Mon, 28 Dec 2026 09:00:00 GMT',
    'If-Unmodified-Since: Mon, 28 Dec 2026 11:00:00 GMT'
  ]
  const setups: Record<string, Setup> = {
    'express.static()': files,
    'express.static() with a type set before': (app, from) => {
      app.use((_req, res, next) => next(void res.type('css')))
      files(app, from)
    },
    'express.static() with a type from setHeaders': (app, from) =>
      app.use(from.static(root, { setHeaders: (res) => res.setHeader('Content-Type', 'x/y') })),
    'res.sendFile() with an error handler': (app) => {
      app.get('/:name', (req, res, next) =>
        res.sendFile(req.params.name as string, { root }, (err) => err && next(err))
      )
      app.use(((err, _req, res, _next) => {
        res.status(err.status).send('type ' + res.get('Content-Type'))
      }) as express.ErrorRequestHandler)
    }
  }

  for (const [name, setup] of Object.entries(setups)) {
    it('gets what Express 5.3.0 answers, from ' + name, async function () {
      for (const file of ['a.txt', 'b.html', 'c.unknown', 'noext', 'empty.txt']) {
        await same(setup, get(file))
        for (const condition of CONDITIONS) {
          await same(setup, get(file, condition))
          await same(setup, get(file, condition).replace('GET', 'HEAD'))
          await same(setup, get(file, condition, 'Range: bytes=0-1'))
        }
      }
    })
  }

  it('never sets a Content-Type for a 304', async function () {
    const { bytes, set } = await same(files, get('a.txt', 'If-None-Match: *'))
    assert.match(bytes, /^HTTP\/1\.1 304 /)
    assert.deepStrictEqual(set.slice(-4), ['Accept-Ranges', 'Cache-Control', 'Last-Modified', 'ETag'])
  })

  it('leaves the Content-Type of a failed precondition to an error handler', async function () {
    const { bytes } = await same(
      setups['res.sendFile() with an error handler'] as Setup,
      get('b.html', 'If-Match: "x"')
    )
    assert.match(bytes, /^HTTP\/1\.1 412 [^]*type text\/html; charset=utf-8$/)
  })

  describe('Last-Modified', function () {
    const lastModified = (bytes: string) => /Last-Modified: (.*)\r\n/.exec(bytes)?.[1]

    it('is the date of the file, also after it changes', async function () {
      const file = path.join(root, 'changing.txt')
      fs.writeFileSync(file, 'x')
      for (const date of [DATE, new Date(0), new Date(DATE.getTime() + 1000), DATE, new Date('1969-07-20T20:17:40Z')]) {
        fs.utimesSync(file, date, date)
        const { bytes } = await same(files, get('changing.txt'))
        // what Node says: on Windows it reads a date before 1970 as one after 2100
        assert.strictEqual(lastModified(bytes), fs.statSync(file).mtime.toUTCString())
      }
    })

    it('is the date setHeaders gives the file', async function () {
      for (const date of [new Date(5000), new Date(NaN)]) {
        const setup: Setup = (app, from) =>
          app.use(from.static(root, { etag: false, setHeaders: (_res, _path, stat) => void (stat.mtime = date) }))
        const { bytes } = await same(setup, get('a.txt'))
        assert.strictEqual(lastModified(bytes), date.toUTCString())
      }
    })

    it('is right for more files than are remembered', async function () {
      let time = 0
      const app = express()
      app.use(express.static(root, { setHeaders: (_res, _path, stat) => void (stat.mtime = new Date(time)) }))
      const server = http.createServer(app).listen(0, '127.0.0.1')
      await new Promise((resolve) => server.once('listening', resolve))
      const agent = new http.Agent({ keepAlive: true })
      try {
        for (let i = 0; i < 2100; i++) {
          time = (i % 1050) * 1000
          const { headers } = await new Promise<http.IncomingMessage>((resolve, reject) => {
            const { port } = server.address() as AddressInfo
            http
              .get({ port, host: '127.0.0.1', path: '/empty.txt', agent }, (res) =>
                res.resume().on('end', () => resolve(res))
              )
              .on('error', reject)
          })
          assert.strictEqual(headers['last-modified'], new Date(time).toUTCString())
        }
      } finally {
        agent.destroy()
        server.close()
      }
    })
  })
})
