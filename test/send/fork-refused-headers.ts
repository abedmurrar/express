// Node refuses some headers only when the response ends, such as a Trailer next to a
// Content-Length. For a file that's in a callback of `fs`, where send 1.2.1 and
// serve-static 2.2.1 let it end the process. The app must get the error instead.

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import express from '../..'
import send from '../../lib/send'
import type { AddressInfo } from 'node:net'

const FIXTURES = path.join(__dirname, '../fixtures')
const REFUSED = 'ERR_HTTP_TRAILER_INVALID'

async function get(handler: http.RequestListener, method: string, url: string, headers = {}) {
  const server = http.createServer(handler)
  await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve))
  try {
    return await new Promise<{ status?: number; body: string }>((resolve, reject) => {
      const { port } = server.address() as AddressInfo
      const req = http.request({ host: '127.0.0.1', port, method, path: url, headers, agent: false }, (res) => {
        let body = ''
        res.setEncoding('utf8').on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode, body }))
      })
      req.on('error', reject).end()
    })
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

describe('a header that Node refuses at the end of a response (fork)', function () {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'express-refused-'))
  fs.writeFileSync(path.join(folder, 'file.txt'), '0123456789')
  after(function () {
    fs.rmSync(folder, { recursive: true })
  })

  const cases: Record<string, [method: string, url: string, headers?: Record<string, string>]> = {
    'HEAD for a file, with res.sendFile': ['HEAD', '/file'],
    'HEAD for a file, with express.static': ['HEAD', '/static/name.txt'],
    'no bytes of a file': ['GET', '/nothing'],
    'the redirect to a folder': ['GET', '/static/users'],
    'HEAD for the redirect to a folder': ['HEAD', '/static/users']
  }

  for (const [name, [method, url, headers]] of Object.entries(cases)) {
    it(`is an error for the app: ${name}`, async function () {
      const errors: unknown[] = []
      const app = express()
      app.use((_req, res, next) => {
        res.set('Trailer', 'X-Sum')
        next()
      })
      app.get('/file', (_req, res) => res.sendFile('name.txt', { root: FIXTURES }))
      app.get('/nothing', (_req, res) => res.sendFile('file.txt', { root: folder, start: 3, end: 2 }))
      app.use('/static', express.static(FIXTURES))
      app.use((err, _req, res, _next) => {
        errors.push(err.code, err.status)
        res.removeHeader('Trailer')
        res.status(500).send('from the app')
      })
      const res = await get(app, method, url, headers)
      assert.deepStrictEqual(res, { status: 500, body: method === 'HEAD' ? '' : 'from the app' })
      assert.deepStrictEqual(errors, [REFUSED, 500])
    })
  }

  // a tool that replaced res.end may look at how many arguments it gets
  for (const [name, method, options] of [
    ['HEAD', 'HEAD', {}],
    ['no bytes of a file', 'GET', { start: 3, end: 2 }]
  ] as const) {
    it(`calls res.end() without arguments, as send 1.2.1: ${name}`, async function () {
      const calls: unknown[][] = []
      const res = await get(
        function (req, res) {
          const { end } = res
          res.end = function (this: http.ServerResponse, ...args: never[]) {
            calls.push(args)
            return end.apply(this, args)
          } as typeof end
          send(req, 'file.txt', { root: folder, ...options }).pipe(res)
        },
        method,
        '/'
      )
      assert.deepStrictEqual(res, { status: 200, body: '' })
      assert.deepStrictEqual(calls, [[]])
    })
  }

  it('is left out of a 304, which has no body', async function () {
    const errors: unknown[] = []
    const app = express()
    app.use((_req, res, next) => {
      res.set('Trailer', 'X-Sum')
      next()
    })
    app.get('/file', (_req, res) => res.sendFile('name.txt', { root: FIXTURES }))
    app.use(express.static(FIXTURES))
    app.use((err, _req, _res, next) => {
      errors.push(err)
      next(err)
    })
    for (const url of ['/file', '/name.txt']) {
      assert.deepStrictEqual(await get(app, 'GET', url, { 'If-None-Match': '*' }), { status: 304, body: '' })
    }
    assert.deepStrictEqual(errors, [])
  })

  // once only, as express-session: a second try in Express would hide the error
  it('is an error for the app when a replaced res.end throws for a 304', async function () {
    const app = express()
    app.use((_req, res, next) => {
      const { end } = res
      res.end = () => {
        res.end = end
        throw new Error('from res.end')
      }
      next()
    })
    app.get('/file', (_req, res) => res.sendFile('name.txt', { root: FIXTURES }))
    app.use(express.static(FIXTURES))
    app.use((err, _req, res, _next) => void res.status(500).send(err.message))
    for (const url of ['/file', '/name.txt']) {
      const res = await get(app, 'GET', url, { 'If-None-Match': '*' })
      assert.deepStrictEqual(res, { status: 500, body: 'from res.end' }, url)
    }
  })

  it("is a 500 from Express's own final handler, whose page has no Trailer", async function () {
    const app = express().set('env', 'test')
    app.use((_req, res, next) => {
      res.set('Trailer', 'X-Sum')
      next()
    })
    app.use(express.static(FIXTURES))
    assert.strictEqual((await get(app, 'HEAD', '/name.txt')).status, 500)
    assert.match((await get(app, 'GET', '/users')).body, /Trailers are invalid/)
  })

  it("is a 500 from send alone, for its own redirect and with no 'error' listener", async function () {
    const handler: http.RequestListener = (req, res) => {
      res.setHeader('Trailer', 'X-Sum')
      send(req, req.url as string, { root: FIXTURES }).pipe(res)
    }
    for (const url of ['/users', '/name.txt']) {
      assert.strictEqual((await get(handler, 'HEAD', url)).status, 500, url)
    }
    const page = await get(handler, 'GET', '/users')
    assert.strictEqual(page.status, 500)
    assert.match(page.body, /Internal Server Error/)
  })
})
