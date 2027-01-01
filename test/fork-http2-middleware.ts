// Not from upstream. Popular middleware gives the same answers over HTTP/2 as over
// HTTP/1.1. Some of it uses what only Node's HTTP/1 classes have: express-session
// calls res._implicitHeader() for every answer, and vhost reads req.headers.host.
// cookie-session isn't here: the `cookies` package calls the setHeader() of Node's
// HTTP/1 response, whatever response it gets.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import http2 from 'node:http2'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import express from '..'

const compression = require('compression')
const session = require('express-session')
const { createProxyMiddleware } = require('http-proxy-middleware')
const morgan = require('morgan')
const multer = require('multer')
const onHeaders = require('on-headers')
const { Passport } = require('passport')
const vhost = require('vhost')

const TEXT = 'All work and no play makes Jack a dull boy. '.repeat(100)
const FILE = path.join(__dirname, 'fixtures', 'name.txt')

type Asked = { method?: string; headers?: Record<string, string>; body?: string }
type Answer = { status?: number; headers: Record<string, unknown>; body: string }

// Per connection, or different each time: the length is HTTP/2's own to leave out
const LEFT_OUT = ['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length']

function answerOf(status: number | undefined, raw: Record<string, unknown>, chunks: Buffer[]): Answer {
  const headers: Record<string, unknown> = {}
  for (const name of Object.keys(raw).sort()) {
    if (name[0] !== ':' && !LEFT_OUT.includes(name)) headers[name] = raw[name]
  }
  return { status, headers, body: Buffer.concat(chunks).toString('latin1') }
}

function overHttp1(port: number, { method = 'GET', headers, body }: Asked) {
  return new Promise<Answer>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, headers, agent: false }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk) => chunks.push(chunk)).on('error', reject)
      res.on('end', () => resolve(answerOf(res.statusCode, res.headers, chunks)))
    })
    req.on('error', reject).end(body)
  })
}

async function overHttp2(
  port: number,
  { method = 'GET', headers: { host = 'localhost', ...headers } = {}, body }: Asked
) {
  const client = http2.connect('http://127.0.0.1:' + port)
  try {
    return await new Promise<Answer>((resolve, reject) => {
      const chunks: Buffer[] = []
      let raw: http2.IncomingHttpHeaders & { ':status'?: number } = {}
      const stream = client.request({ ':method': method, ':authority': host, ...headers })
      stream.on('response', (headers) => {
        raw = headers
      })
      stream.on('data', (chunk) => chunks.push(chunk)).on('error', reject)
      stream.on('end', () => resolve(answerOf(raw[':status'], raw, chunks)))
      stream.end(body)
    })
  } finally {
    client.close()
  }
}

async function listen(server: http.Server | http2.Http2Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

const close = (server: http.Server | http2.Http2Server) => new Promise((resolve) => server.close(resolve))

/** The answers of the app that `setUp` makes, over both, and over HTTP/2 with its own classes. */
async function same(setUp: (app: any) => void, asked: Asked = {}) {
  const answers: Answer[] = []
  for (const make of [
    (app) => http.createServer(app),
    (app) => http2.createServer(app),
    (app) => http2.createServer(app.serverOptions(), app)
  ]) {
    const app = express().set('env', 'test')
    setUp(app)
    const server = make(app)
    const port = await listen(server)
    try {
      answers.push(await (answers.length === 0 ? overHttp1 : overHttp2)(port, asked))
    } finally {
      await close(server)
    }
  }
  assert.deepStrictEqual(answers[1], answers[0])
  assert.deepStrictEqual(answers[2], answers[0])
  return answers[0]
}

/** express-session with a store that answers later, as one in a database does. */
function sessions(options = {}) {
  const store = new session.MemoryStore()
  for (const method of ['get', 'set', 'touch', 'destroy']) {
    const now = store[method]
    store[method] = function (...args) {
      setTimeout(() => now.apply(this, args), 5)
    }
  }
  return session({ secret: 's', resave: false, saveUninitialized: true, genid: () => 'id', store, ...options })
}

describe('middleware over HTTP/2 (fork)', function () {
  describe('express-session', function () {
    const handlers = {
      'a text': [200, (_req, res) => res.send(TEXT)],
      'an answer without a length': [200, (_req, res) => res.end('text')],
      'an answer in two parts': [
        200,
        (_req, res) => {
          res.write('one ')
          res.end('two')
        }
      ],
      'a redirect': [302, (_req, res) => res.redirect('/home')],
      'no body': [204, (_req, res) => res.sendStatus(204)],
      'a file': [200, (_req, res) => res.sendFile(FILE)],
      'the 404 page': [404, (_req, _res, next) => next()],
      'an error': [500, () => assert.fail('mine')],
      'a session that ends': [200, (req, res) => req.session.destroy(() => res.send('bye'))]
    } as const
    for (const [name, [status, handler]] of Object.entries(handlers)) {
      for (const method of ['GET', 'HEAD']) {
        it(`${method}: ${name}`, async function () {
          const answer = await same((app) => app.use(sessions(), handler), { method })
          assert.strictEqual(answer.status, status)
          const cookie = answer.headers['set-cookie']
          if (name !== 'a session that ends') assert.match(String(cookie), /^connect\.sid=/)
        })
      }
    }

    it('removes a session that a handler unset', async function () {
      const answer = await same((app) =>
        app.use(sessions({ unset: 'destroy' }), (req, res) => {
          req.session = null
          res.send('bye')
        })
      )
      assert.strictEqual(answer.body, 'bye')
    })

    it('works with compression and an error handler of the app', async function () {
      const answer = await same(
        (app) => {
          app.use(compression(), sessions(), (_req, res) => res.type('text').send(TEXT))
          app.use((err, _req, res, _next) => res.status(500).send('failed: ' + err.message))
        },
        { headers: { 'accept-encoding': 'gzip' } }
      )
      assert.deepStrictEqual([answer.status, answer.headers['content-encoding']], [200, 'gzip'])
    })

    it('keeps the login of passport', async function () {
      const passport = new Passport()
      passport.serializeUser((user, done) => done(null, user.id))
      const answer = await same((app) =>
        app.use(sessions(), passport.session(), (req, res, next) =>
          req.login({ id: 7 }, (err) => (err ? next(err) : res.json(req.user)))
        )
      )
      assert.deepStrictEqual([answer.status, answer.body], [200, '{"id":7}'])
    })
  })

  describe('the host', function () {
    it('is in req.headers.host and req.get()', async function () {
      const answer = await same(
        (app) => app.use((req, res) => res.json([req.headers.host, req.get('Host'), req.host, req.hostname])),
        { headers: { host: 'api.test:8080' } }
      )
      assert.deepStrictEqual(JSON.parse(answer.body), ['api.test:8080', 'api.test:8080', 'api.test:8080', 'api.test'])
    })

    it('chooses the app of vhost', async function () {
      const answer = await same(
        (app) => {
          app.use(vhost('*.test', (req, res) => res.end('for ' + req.vhost[0])))
          app.use((_req, res) => res.send('main'))
        },
        { headers: { host: 'api.test' } }
      )
      assert.strictEqual(answer.body, 'for api')
    })

    it('stays as middleware changed it, for an app further in', async function () {
      const show = (req, res) => res.json([req.headers.host, req.host])
      for (const call of [(inner) => inner, (inner) => (req, res) => inner(req, res)]) {
        const answer = await same((app) => {
          const inner = express().use(show)
          // with a member of its own, the inner app changes the prototypes
          Object.assign(inner.request, { own: true })
          app.use((req, _res, next) => {
            req.headers.host = 'changed.test'
            next()
          }, call(inner))
        })
        assert.deepStrictEqual(JSON.parse(answer.body), ['changed.test', 'changed.test'])
      }
    })

    it('is there when a function calls the app with a callback', async function () {
      const app = express().use((req, res) => void res.json([req.headers.host, req.host]))
      for (const options of [{}, app.serverOptions()]) {
        const server = http2.createServer(options, (req, res) => (app as any)(req, res, () => res.end('none')))
        try {
          const answer = await overHttp2(await listen(server), { headers: { host: 'api.test' } })
          assert.deepStrictEqual(JSON.parse(answer.body), ['api.test', 'api.test'])
        } finally {
          await close(server)
        }
      }
    })

    it('is the one of :authority when the client sends another Host too', async function () {
      const app = express().use((req, res) => void res.json([req.headers.host, req.host]))
      const server = http2.createServer(app)
      const client = http2.connect('http://127.0.0.1:' + (await listen(server)))
      try {
        const stream = client.request({ ':authority': 'one.test', host: 'other.test' })
        let body = ''
        for await (const chunk of stream.setEncoding('utf8')) body += chunk
        assert.deepStrictEqual(JSON.parse(body), ['one.test', 'one.test'])
      } finally {
        client.close()
        await close(server)
      }
    })

    it('is the Host of a client that sends no :authority', async function () {
      const app = express().use((req, res) => void res.json([req.headers[':authority'], req.headers.host, req.host]))
      const server = http2.createServer(app)
      const client = http2.connect('http://127.0.0.1:' + (await listen(server)))
      try {
        let body = ''
        for await (const chunk of client.request({ host: 'old.test' }).setEncoding('utf8')) body += chunk
        assert.deepStrictEqual(JSON.parse(body), [null, 'old.test', 'old.test'])
      } finally {
        client.close()
        await close(server)
      }
    })
  })

  // Node ends the stream of a HEAD request at once, which on-finished took for the end of the answer
  it('morgan logs a HEAD request after its answer', async function () {
    const lines: string[] = []
    const stream = { write: (line: string) => lines.push(line) }
    await same(
      (app) => {
        app.use(morgan(':method :url :status :res[x-late]', { stream }))
        app.use((_req, res) => void setTimeout(() => res.set('X-Late', '1').status(201).send('text'), 5))
      },
      { method: 'HEAD' }
    )
    assert.deepStrictEqual(lines, Array(3).fill('HEAD / 201 1\n'))
  })

  it('morgan logs the same line, on-headers sets a header late', async function () {
    const lines: string[] = []
    const stream = { write: (line: string) => lines.push(line) }
    const answer = await same((app) => {
      app.use(morgan(':method :url :status :res[content-length] :remote-addr', { stream }))
      app.use((_req, res, next) => {
        onHeaders(res, function (this: any) {
          this.setHeader('X-Late', String(this.statusCode))
        })
        next()
      })
      app.use((_req, res) => res.status(201).send('text'))
    })
    assert.strictEqual(answer.headers['x-late'], '201')
    assert.deepStrictEqual(lines, Array(3).fill('GET / 201 4 127.0.0.1\n'))
  })

  it('gives a body once to middleware that replaces res.write() and res.end()', async function () {
    const seen: string[] = []
    const handlers = {
      text: (_req, res) => res.send('text'),
      'write and end': (_req, res) => {
        res.write('one ')
        res.end('two')
      },
      encoding: (_req, res) => res.end('dGV4dA==', 'base64'),
      callback: (_req, res) => res.end('text', () => seen.push('called back')),
      'encoding and callback': (_req, res) => res.end('text', 'utf8', () => seen.push('called back')),
      'callback alone': (_req, res) => res.end(() => seen.push('called back'))
    }
    for (const [name, handler] of Object.entries(handlers)) {
      for (const method of ['GET', 'HEAD']) {
        seen.length = 0
        await same(
          (app) => {
            app.use((_req, res, next) => {
              for (const method of ['write', 'end']) {
                const node = res[method]
                res[method] = function (chunk, ...args) {
                  if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) seen.push(method + ' ' + chunk)
                  return node.call(this, chunk, ...args)
                }
              }
              next()
            }, handler)
          },
          { method }
        )
        const once = seen.slice(0, seen.length / 3)
        assert.deepStrictEqual(seen, [...once, ...once, ...once], method + ' ' + name)
        // res.send() gives res.end() no body for a HEAD
        assert.ok(once.length > 0 || method === 'HEAD', name)
      }
    }
  })

  it('ignores a second res.end() over HTTP/2, as Node.js does, when res.write() is replaced', async function () {
    let called = 0
    const app = express().use((_req, res) => {
      const { write } = res
      res.write = function (this: any, ...args: any[]) {
        called++
        return write.apply(this, args as any)
      } as any
      res.end('text')
      res.end('again')
    })
    const server = http2.createServer(app)
    try {
      assert.strictEqual((await overHttp2(await listen(server), {})).body, 'text')
      assert.strictEqual(called, 0)
    } finally {
      await close(server)
    }
  })

  // as browsers send one: multer finds no body in an HTTP/2 request without a length
  it('multer reads a form', async function () {
    const body = [
      '--b',
      'Content-Disposition: form-data; name="file"; filename="a.txt"',
      'Content-Type: text/plain',
      '',
      'hello',
      '--b--',
      ''
    ].join('\r\n')
    const answer = await same(
      (app) => app.post('/', multer().single('file'), (req, res) => res.json([req.file.originalname, req.file.size])),
      {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=b', 'content-length': String(body.length) },
        body
      }
    )
    assert.strictEqual(answer.body, '["a.txt",5]')
  })

  it('http-proxy-middleware passes on a request and the answer to it', async function () {
    const target = http.createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      res.setHeader('Keep-Alive', 'timeout=5')
      res.end([req.method, req.headers.host, body, Object.keys(req.headers).some((name) => name[0] === ':')].join())
    })
    const port = await listen(target)
    try {
      const answer = await same((app) => app.use(createProxyMiddleware({ target: 'http://127.0.0.1:' + port })), {
        method: 'POST',
        headers: { host: 'api.test' },
        body: 'text'
      })
      assert.strictEqual(answer.body, 'POST,api.test,text,false')
    } finally {
      target.closeAllConnections()
      await close(target)
    }
  })
})
