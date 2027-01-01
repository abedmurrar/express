// Differential fuzzing against Express 5.3.0 with popular middleware from npm. The suites
// of these packages (test/ecosystem/) run each one alone; here one to five of them, with
// random options and in any order, stand before one way of answering, in an app, a router
// or an app below it. Each app gets a few requests that keep their cookies. Status,
// headers, body and what a logger saw must be the same. So must they over HTTP/2.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import http2 from 'node:http2'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import fc from 'fast-check'
import baseline from 'express-baseline'
import bodyParser from 'body-parser'
import compression from 'compression'
import cookieParser from 'cookie-parser'
import cookieSession from 'cookie-session'
import cors from 'cors'
import { rateLimit } from 'express-rate-limit'
import session from 'express-session'
import helmet from 'helmet'
import hpp from 'hpp'
import methodOverride from 'method-override'
import morgan from 'morgan'
import multer from 'multer'
import onHeaders from 'on-headers'
import passport from 'passport'
import vhost from 'vhost'
import ours from '../..'
import { close, normaliseBody, request, serve } from '../differential/support'
import { FUZZ, timeout } from './support'
import type { AddressInfo } from 'node:net'

const FIXTURES = path.join(__dirname, '..', 'fixtures')
const LONG = 'some text that compresses well. '.repeat(80)

/** What an app's middleware needs: its Express, its log, and a counter for session ids. */
interface Context {
  express
  log: string[]
  ids: number
}
type Handler = (req, res, next) => unknown

/** Logs the lines that a middleware writes. */
const lines = ({ log }: Context) => ({ write: (text: string) => void log.push(text.trim()) })
const sessions = (own: Context, options = {}) =>
  session({ secret: 's', resave: false, saveUninitialized: false, genid: () => `id${++own.ids}`, ...options })

/** A passport of its own for each app, with a strategy for each of its results. */
function authentication() {
  const own = new passport.Passport()
  own.serializeUser((user: any, done) => done(null, user.id))
  own.deserializeUser((id, done) => done(null, { id }))
  own.use({
    name: 'token',
    authenticate(this: any, req) {
      const token = req.get('x-token')
      if (token === 'good') this.success({ id: 7 })
      else if (token === 'bad') this.fail('Token', 401)
      else if (token) this.error(new Error(token))
      else this.pass()
    }
  } as any)
  return own
}

const middleware: Record<string, (own: Context) => Handler | Handler[]> = {
  compression: () => compression({ threshold: 0 }),
  'compression of long answers': () => compression(),
  session: (own) => sessions(own),
  'session, each time': (own) => sessions(own, { resave: true, saveUninitialized: true, rolling: true }),
  'cookie-session': () => cookieSession({ name: 'cs', keys: ['k'] }),
  helmet: () => helmet(),
  cors: () => cors(),
  'cors with credentials': () => cors({ origin: true, credentials: true }),
  'cors with a list': () => cors({ origin: ['http://a.test'], exposedHeaders: ['X-A'], optionsSuccessStatus: 200 }),
  'cors goes on': () => cors({ preflightContinue: true }),
  morgan: (own) => morgan(':method :url :status :res[content-length]', { stream: lines(own) }),
  'morgan at once': (own) => morgan(':method :url :referrer', { immediate: true, stream: lines(own) }),
  'cookie-parser': () => cookieParser('secret'),
  'method-override': () => methodOverride(),
  'method-override in the query': () => methodOverride('_method', { methods: ['POST', 'GET'] }),
  multer: () => multer({ limits: { fileSize: 1000 } }).any(),
  'multer, too large': () => multer({ limits: { fileSize: 5 } }).any(),
  'express-rate-limit': () =>
    rateLimit({ windowMs: 60000, limit: 1, legacyHeaders: false, validate: false, keyGenerator: () => 'one' }),
  hpp: ({ express }) => [express.urlencoded({ extended: true }), hpp()],
  passport: () => {
    const own = authentication()
    return [own.initialize(), own.authenticate('token', { session: false })]
  },
  'passport in a session': (context) => {
    const own = authentication()
    const login: Handler = (req, _res, next) => (req.query.login ? req.login({ id: 3 }, next) : next())
    return [sessions(context), own.initialize(), own.session(), login]
  },
  vhost: ({ log }) =>
    vhost('*.test', (req: any, _res, next: any) => {
      log.push(`vhost ${req.vhost[0]}`)
      next()
    }),
  'body-parser': () => [bodyParser.json({ type: () => true, limit: 20 })],
  'express.json': ({ express }) => express.json(),
  'express.urlencoded': ({ express }) => express.urlencoded({ extended: true }),
  'express.text': ({ express }) => express.text({ type: '*/*' }),
  'express.static': ({ express }) =>
    express.static(FIXTURES, { maxAge: 1000, setHeaders: (res) => res.set('X-S', '1') }),
  'express.static ends': ({ express }) => express.static(FIXTURES, { fallthrough: false }),
  'on-headers': ({ log }) =>
    function (_req, res, next) {
      onHeaders(res, function (this: any) {
        log.push(`${this.statusCode} ${res.getHeaderNames().filter((name) => name !== 'etag')}`)
        this.setHeader('X-Late', '1')
      })
      next()
    },
  // as connect-history-api-fallback does. Not at the mount path itself, where 5.3.0 loses
  // the slash: /in becomes /inname.txt
  'another URL': () => (req, _res, next) => next(void (/^\/[^?]/.test(req.url) && (req.url = '/name.txt'))),
  later: () => (_req, _res, next) => void setImmediate(next),
  async: () => async (_req, _res, next) => (await null, next())
}

const seen = (req) => {
  const { url, baseUrl, method, body, query, cookies, signedCookies, user, ip, hostname, secure } = req
  const files = req.files?.map((file) => [file.originalname, file.size])
  return { url, baseUrl, method, body, query, cookies, signedCookies, files, user, ip, hostname, secure }
}

const answers: Record<string, Handler> = {
  send: (_req, res) => res.send('short'),
  'send long': (_req, res) => res.send(LONG),
  'send a Buffer': (_req, res) => res.type('txt').send(Buffer.from(LONG)),
  'what req has': (req, res) => res.json(seen(req)),
  'count in the session': (req, res) => {
    if (req.session) req.session.views = (req.session.views ?? 0) + 1
    res.json({ views: req.session?.views })
  },
  'end the session': (req, res, next) => {
    if (req.session?.destroy) return req.session.destroy(() => res.send('bye'))
    if (!req.session) return next()
    req.session = null
    res.send('bye')
  },
  jsonp: (_req, res) => res.jsonp({ a: LONG }),
  end: (_req, res) => res.end(LONG),
  'end, no body': (_req, res) => res.end(),
  write: (_req, res) => {
    res.write('one ')
    res.write(LONG)
    res.end('end')
  },
  writeHead: (_req, res) => res.writeHead(201, 'Fine', { 'Content-Type': 'text/plain', 'X-W': '1' }).end(LONG),
  sendFile: (_req, res) => res.sendFile('name.txt', { root: FIXTURES }),
  'sendFile, not there': (_req, res) => res.sendFile('nope', { root: FIXTURES }),
  download: (_req, res) => res.download(path.join(FIXTURES, 'name.txt'), 'n.txt'),
  pipe: (_req, res) => void fs.createReadStream(path.join(FIXTURES, 'name.txt')).pipe(res.type('txt')),
  redirect: (_req, res) => res.redirect('/é'),
  'sendStatus 204': (_req, res) => res.sendStatus(204),
  'sendStatus 503': (_req, res) => res.sendStatus(503),
  cookies: (req, res) =>
    res.cookie('a', { b: 1 }).cookie('s', 'v', { signed: !!req.secret }).clearCookie('z').send('c'),
  'no transform': (_req, res) => res.vary('Accept').set('Cache-Control', 'no-transform').send(LONG),
  'encoded already': (_req, res) => res.set('Content-Encoding', 'gzip').send(gzipSync('ready')),
  format: (_req, res) => res.format({ text: () => res.send('t'), json: () => res.json({ j: 1 }) }),
  next: (_req, _res, next) => next(),
  error: (_req, _res, next) => next(Object.assign(new Error('teapot'), { status: 418, headers: { 'X-E': '1' } })),
  'an error after an encoding': (_req, res, next) => next(res.set('Content-Encoding', 'gzip') && new Error('late')),
  throw: () => assert.fail('thrown'),
  reject: async () => assert.fail('rejected'),
  'half an answer': (_req, res, next) => {
    res.write(LONG)
    next(new Error('half'))
  },
  'later, from a promise': async (_req, res) => {
    await null
    res.status(202).json({ late: true })
  }
}

// express-session calls a method of its own session on that of cookie-session, which ends
// the process on both
const areSessions = (names: string[]) =>
  names.includes('cookie-session') && names.some((name) => / session|^session/.test(name))

const app = fc
  .record({
    stack: fc.array(
      fc.record({
        name: fc.constantFrom(...Object.keys(middleware)),
        where: fc.constantFrom('app', 'app', 'router', 'sub'),
        at: fc.constantFrom('/', '/', '/', '/in')
      }),
      { minLength: 1, maxLength: 5 }
    ),
    answer: fc.constantFrom(...Object.keys(answers)),
    where: fc.constantFrom('app', 'app', 'router', 'sub'),
    trusts: fc.boolean(),
    handles: fc.boolean()
  })
  .filter(({ stack }) => !areSessions(stack.map(({ name }) => name)))

const UPLOAD =
  '--B\r\nContent-Disposition: form-data; name="f"; filename="n.txt"\r\n\r\nfile text\r\n' +
  '--B\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--B--\r\n'

const sent = fc.record({
  method: fc.constantFrom('GET', 'GET', 'GET', 'HEAD', 'POST', 'POST', 'OPTIONS', 'DELETE'),
  path: fc.constantFrom('/', '/in', '/in/x', '/name.txt', '/users', '/?a=1&a=2', '/?login=1', '/?_method=PUT', '/%zz'),
  headers: fc.record(
    {
      host: fc.constantFrom('a.test', 'localhost:80'),
      'accept-encoding': fc.constantFrom('gzip', 'br', 'deflate, gzip;q=0.5', 'identity', '*'),
      accept: fc.constantFrom('text/html', 'application/json', 'image/png'),
      origin: fc.constantFrom('http://a.test', 'http://b.test'),
      'access-control-request-method': fc.constant('PUT'),
      range: fc.constantFrom('bytes=0-3', 'bytes=99999-'),
      'if-none-match': fc.constantFrom('*', '"x"'),
      'x-http-method-override': fc.constantFrom('DELETE', 'NOPE'),
      'x-token': fc.constantFrom('good', 'bad', 'an error'),
      'x-forwarded-for': fc.constant('1.2.3.4, 5.6.7.8')
    },
    { requiredKeys: [] }
  ),
  body: fc.constantFrom(
    ['application/json', '{"a":[1,{"b":2}]}'],
    ['application/json', '{"a"'],
    ['application/x-www-form-urlencoded', 'a=1&a=2&b[c]=3'],
    ['text/plain', 'plain'],
    ['multipart/form-data; boundary=B', UPLOAD],
    ['multipart/form-data; boundary=B', '--B\r\nbroken']
  )
})

function setup(c, context: Context) {
  return function (app, express) {
    context.express = express
    app.set('env', 'test').set('trust proxy', c.trusts)
    const places = { app, router: express.Router(), sub: express().set('env', 'test') }
    for (const { name, where, at } of c.stack) places[where].use(at, ...[middleware[name]?.(context)].flat())
    places[c.where].use(answers[c.answer])
    app.use(places.router)
    app.use('/in', places.sub)
    if (c.handles) {
      app.use((err, _req, res, next) => (res.headersSent ? next(err) : res.status(err.status ?? 500).json(err.message)))
    }
  }
}

const overHttp1 = { serve, request, close }

/** What these do, over HTTP/2. */
const overHttp2 = {
  async serve(express, setUp) {
    const app = express()
    setUp(app, express)
    const server = http2.createServer(app.serverOptions(), app)
    await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve))
    const client = http2.connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    return { server, client }
  },
  async request({ client }, { method, path, headers: { host, ...headers }, body }: any) {
    const names = { ':method': method, ':path': path, ':authority': host ?? 'localhost', ...headers }
    // as Node does over HTTP/1.1: body-parser and multer from npm see no body without it
    if (body !== undefined) names['content-length'] = Buffer.byteLength(body)
    const stream = client.request(names, { endStream: body === undefined })
    if (body !== undefined) stream.end(body)
    const answer = new Promise<any>((resolve) => stream.on('response', resolve))
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(chunk)
    const { ':status': status, date, ...rest } = await answer
    const pairs = Object.entries(rest).flatMap(([name, value]) => [value].flat().map((one) => `${name}: ${one}`))
    return { status, headers: pairs, body: normaliseBody(Buffer.concat(chunks).toString('latin1')), rawHeaders: rest }
  },
  async close({ server, client }) {
    client.close()
    await close(server)
  }
}

/** The answers and the log of an app on `express`. */
async function run(express, c, requests, { serve, request, close } = overHttp1) {
  const context: Context = { express, log: [], ids: 0 }
  const server = await serve(express, setup(c, context))
  const jar: Record<string, string> = {}
  const responses = []
  // the seconds until express-rate-limit counts from zero again
  const steady = (name: string, value: string) => (name === 'ratelimit-reset' ? '' : value)
  try {
    for (const { method, path, headers, body } of requests) {
      const [type, text] = body
      const cookie = Object.entries(jar)
        .map((pair) => pair.join('='))
        .join('; ')
      const own = { ...headers, ...(cookie && { cookie }) }
      const withBody = { body: text, headers: { ...own, 'content-type': type } }
      const response = await request(
        server,
        { method, path, ...(method === 'POST' ? withBody : { headers: own }) },
        steady
      )
      for (const line of response.rawHeaders?.['set-cookie'] ?? []) {
        const [name, value] = line.split(';')[0].split('=')
        jar[name] = value
      }
      delete response.rawHeaders
      // the fork sends no ETag with these, which have no body
      if (/^(204|304)$/.test(response.status)) {
        response.headers = response.headers.filter((header) => !header.startsWith('etag: '))
      }
      responses.push(response)
    }
    return { responses, log: context.log }
  } finally {
    await close(server)
  }
}

describe('differential fuzz: popular middleware together', function () {
  this.timeout(timeout(FUZZ.numRuns, 30))

  // Error pages without a stack trace: compression would hide its paths from what compares
  const { stackTraceLimit } = Error
  beforeEach(function () {
    Error.stackTraceLimit = 0
  })
  afterEach(function () {
    Error.stackTraceLimit = stackTraceLimit
  })

  it('gives the same answers as on Express 5.3.0, for ' + FUZZ.numRuns + ' random apps', async function () {
    await fc.assert(
      fc.asyncProperty(app, fc.array(sent, { minLength: 1, maxLength: 4 }), async function (c, requests) {
        const [expected, actual] = await Promise.all([run(baseline, c, requests), run(ours, c, requests)])
        assert.deepStrictEqual(actual, expected)
      }),
      FUZZ
    )
  })

  // Without cookie-session, which can't set a cookie over HTTP/2 (MIGRATING-6.md), and an
  // answer that breaks off, which a client can have got in part
  it('gives the same answers over HTTP/2 as over HTTP/1.1, for ' + FUZZ.numRuns + ' more', async function () {
    const any = app.filter((c) => c.answer !== 'half an answer' && c.stack.every((e) => e.name !== 'cookie-session'))
    // not the headers of an HTTP/1 connection, nor whether Node adds a length
    const common = ({ responses, log }) => ({
      responses: responses.map(({ headers, ...rest }) => ({
        ...rest,
        headers: headers.filter((header) => !/^(connection|transfer-encoding|content-length): /.test(header)).sort()
      })),
      log
    })
    await fc.assert(
      fc.asyncProperty(any, fc.array(sent, { minLength: 1, maxLength: 4 }), async function (c, requests) {
        const [expected, actual] = await Promise.all([run(ours, c, requests), run(ours, c, requests, overHttp2)])
        assert.deepStrictEqual(common(actual), common(expected))
      }),
      { ...FUZZ, seed: FUZZ.seed + 1 }
    )
  })
})
