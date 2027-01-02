// Not from upstream. Whether Express calls back, or next(), inside the call or on a
// later turn of the event loop is the same as on Express 5.3.0. Code after a call
// depends on it: in `next(); req.late = true`, the next handler sees `req.late` only
// when it comes later. A router left a turn too early from 5.5.15 to 5.5.23, and no
// comparison of answers, or of the order of handlers, showed it.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import baseline from 'express-baseline'
import express from '..'
import type { AddressInfo } from 'node:net'

const FIXTURES = path.join(__dirname, 'fixtures')
const NAME = path.join(FIXTURES, 'name.txt')

type Run = (express, req, res, callback: (err?: unknown) => void) => unknown
type Case = [name: string, run: Run, request?: string]

const post = (type: string, body: string, more = '') =>
  `POST / HTTP/1.1\r\nHost: h\r\nContent-Type: ${type}\r\nContent-Length: ${body.length}\r\n${more}\r\n${body}`
const get = (url: string, more = '', method = 'GET') => `${method} ${url} HTTP/1.1\r\nHost: h\r\n${more}\r\n`

const parsers = Object.entries({
  json: ['application/json', '{"a":1}'],
  urlencoded: ['application/x-www-form-urlencoded', 'a=1'],
  text: ['text/plain', 'text'],
  raw: ['application/octet-stream', 'bytes']
} as Record<string, [string, string]>).flatMap(function ([name, [type, body]]): Case[] {
  const parse =
    (options?: object): Run =>
    (express, req, res, next) =>
      express[name](options)(req, res, next)
  const fail = () => {
    throw new Error('no')
  }
  return [
    [`${name}() without a body`, parse()],
    [`${name}() for another type`, parse(), post('image/png', body)],
    [`${name}()`, parse(), post(type, body)],
    [`${name}() of an empty body`, parse(), post(type, '')],
    [`${name}() over the limit`, parse({ limit: 1 }), post(type, body)],
    [`${name}() with an unknown charset`, parse(), post(`${type}; charset=none`, body)],
    [`${name}() with an unknown encoding`, parse(), post(type, body, 'Content-Encoding: none\r\n')],
    [`${name}() with a verify() that throws`, parse({ verify: fail }), post(type, body)],
    [`${name}() twice`, (x, req, res, next) => parse()(x, req, res, () => parse()(x, req, res, next)), post(type, body)]
  ]
})

const file = (url: string, options?: object, method = 'GET'): Case => [
  `static() for ${method} ${url} with ${JSON.stringify(options)}`,
  (express, req, res, next) => express.static(FIXTURES, options)(req, res, next),
  get(url, '', method)
]
const files = [
  file('/none'),
  file('/none', { fallthrough: false }),
  file('/name.txt', {}, 'POST'),
  file('/.none'),
  file('/.none', { dotfiles: 'deny' }),
  file('/%zz'),
  file('/%zz', { fallthrough: false }),
  file('/%00', { fallthrough: false }),
  file('/%2e%2e/x', { fallthrough: false }),
  file('/blog', { redirect: false }),
  file('/blog/', { index: false }),
  file('/none', { extensions: ['html', 'txt'] })
]

const sends: Case[] = [
  ['sendFile()', (_x, _req, res, done) => res.sendFile(NAME, done)],
  ['sendFile() of nothing', (_x, _req, res, done) => res.sendFile(`${NAME}x`, done)],
  ['sendFile() of a folder', (_x, _req, res, done) => res.sendFile(FIXTURES, done)],
  ['sendFile() out of its root', (_x, _req, res, done) => res.sendFile('../x', { root: FIXTURES }, done)],
  ['sendFile() of a dotfile', (_x, _req, res, done) => res.sendFile('.x', { root: FIXTURES }, done)],
  ['sendFile() for a HEAD', (_x, _req, res, done) => res.sendFile(NAME, done), get('/', '', 'HEAD')],
  ['sendFile() of a range', (_x, _req, res, done) => res.sendFile(NAME, done), get('/', 'Range: bytes=0-1\r\n')],
  ['sendFile() of no range', (_x, _req, res, done) => res.sendFile(NAME, done), get('/', 'Range: bytes=99-\r\n')],
  ['sendFile() with a 304', (_x, _req, res, done) => res.sendFile(NAME, done), get('/', 'If-None-Match: *\r\n')],
  ['sendFile() with a 412', (_x, _req, res, done) => res.sendFile(NAME, done), get('/', 'If-Match: "x"\r\n')],
  ['sendFile() after an answer', (_x, _req, res, done) => res.send('x').sendFile(NAME, done)],
  ['download()', (_x, _req, res, done) => res.download(NAME, done)],
  [
    'format() of nothing',
    (_x, _req, res) => res.format({ 'image/png': assert.fail }),
    get('/', 'Accept: text/css\r\n')
  ],
  ['format()', (_x, _req, res, done) => res.format({ text: () => done() })]
]

const views: Case[] = [
  ['render()', (_x, _req, res, done) => res.render('name', done)],
  ['render() of nothing', (_x, _req, res, done) => res.render('none', done)],
  ['render() with an engine that throws', (_x, _req, res, done) => res.render('name', { fail: true }, done)],
  ['app.render()', (_x, req, _res, done) => req.app.render('name', done)]
]

const finishes = Object.entries({
  send: (res) => res.send('x'),
  'send a Buffer': (res) => res.send(Buffer.from('x')),
  json: (res) => res.json({}),
  sendStatus: (res) => res.sendStatus(200),
  redirect: (res) => res.redirect('/x'),
  'send a 204': (res) => res.status(204).send(),
  end: (res) => res.end('x')
}).flatMap(([name, answer]): Case[] =>
  ['GET', 'HEAD'].map((method) => [
    `'finish' after ${name} for ${method}`,
    (_x, _req, res, done) => answer(res.on('finish', () => done())),
    get('/', '', method)
  ])
)

const on = (name: string, build: (router, express) => void, request?: string): Case[] =>
  ['Router', 'app'].map((kind) => [
    `${kind} ${name}`,
    function (express, req, res, done) {
      const target = kind === 'app' ? express() : express.Router()
      build(target, express)
      target(req, res, done)
    },
    request
  ])
const next = (_req, _res, next) => next()
const fail = () => {
  throw new Error('no')
}
const many = (length: number, add: () => void) => Array.from({ length }, add)
const routers = [
  on('without layers', () => {}),
  on('with a route for another path', (r) => r.get('/x', fail)),
  on('with a route for another method', (r) => r.post('/', fail)),
  on('with middleware', (r) => r.use(next)),
  on('with a route that goes on', (r) => r.get('/', next)),
  on('left from a route', (r) => r.get('/', (_req, _res, next) => next('route'))),
  on('left from middleware', (r) => r.use((_req, _res, next) => next('router'))),
  on('with middleware that throws', (r) => r.use(fail)),
  on('with a route that throws', (r) => r.get('/', fail)),
  on('with async middleware', (r) => r.use(async (_req, _res, next) => next())),
  on('with async middleware that throws', (r) => r.use(async () => fail())),
  on('with a parameter', (r) => (r.param('p', next), r.get('/:p', next)), get('/a')),
  on('with a parameter that is broken', (r) => r.get('/:p', fail), get('/%zz')),
  on('asked for OPTIONS', (r) => r.use(next), get('/', '', 'OPTIONS')),
  on('with an error handler only', (r) => r.use((err, _req, _res, next) => next(err))),
  on('with 101 middleware', (r) => many(101, () => r.use(next))),
  on('with 101 routes for the path', (r) => many(101, () => r.get('/', next))),
  on('with 12 routes for other paths', (r) =>
    ['a', 'b', 'c', 'd', 'e', 'f'].map((p) => r.get(`/${p}`, fail).post(`/${p}`, fail))
  ),
  on('with an empty router last', (r, x) => r.use(next).use(x.Router())),
  ...[1, 2, 4, 9].map((length) =>
    on(
      `with ${length} routers that have nothing`,
      (r, x) => many(length, () => r.use('/a', x.Router().get('/x', fail))),
      get('/a/b')
    )
  ),
  ...[2, 4, 9].map((length) =>
    on(
      `with ${length} routers that have middleware only`,
      (r, x) => many(length, () => r.use('/a', x.Router().use(next).get('/x', fail))),
      get('/a/b')
    )
  ),
  on('with apps that have nothing', (r, x) => many(3, () => r.use('/a', x().get('/x', fail))), get('/a/b'))
].flat()

/** When `run` calls back, and what it has done to the response when it returns. */
async function when(express, [, run, request = get('/')]: Case): Promise<string> {
  const app = express().set('env', 'test').set('views', FIXTURES).set('view engine', 'txt')
  app.engine('txt', function (_file, options, callback) {
    if (options.fail) throw new Error('engine')
    callback(null, 'a view')
  })
  let time = 'inside the call'
  let close!: () => void
  const seen = await new Promise<string>(function (resolve) {
    app.use(function (req, res) {
      let returned = ''
      const callback = (err?: unknown) => {
        const at = time
        setImmediate(() => resolve(`${at}, ${err ? 'with an error' : 'without one'}, ${returned}`))
      }
      req.next = callback
      run(express, req, res, callback)
      returned = `${res.headersSent} ${res.writableEnded} ${res.statusCode}`
      time = 'in the same turn'
      setImmediate(() => (time = 'later'))
    })
    const server = http.createServer(app).listen(0, '127.0.0.1', function () {
      const client = net.connect((server.address() as AddressInfo).port, '127.0.0.1', () => client.write(request))
      client.on('error', () => {}).resume()
      close = () => {
        client.destroy()
        server.closeAllConnections()
        server.close()
      }
    })
  })
  close()
  return seen
}

describe('the turn of the event loop that Express calls back in', function () {
  for (const [group, cases] of Object.entries({ parsers, files, sends, views, finishes, routers })) {
    it(`is the one of Express 5.3.0: ${group}`, async function () {
      for (const one of cases) {
        // a file that is read at once can come before or after the end of the turn
        for (let tries = 1; ; tries++) {
          // 6.x looks views up asynchronously (MIGRATING-6.md, "Views are looked up asynchronously")
          const expected = (await when(baseline, one)).replace(/^[^,]+/, (turn) => (group === 'views' ? 'later' : turn))
          const actual = await when(express, one)
          if (actual !== expected && tries < 10) continue
          assert.strictEqual(actual, expected, one[0])
          break
        }
      }
    })
  }
})
