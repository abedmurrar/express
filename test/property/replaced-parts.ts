// Differential fuzzing against Express 5.3.0 with middleware that replaces or
// changes parts of `req` and `res`, as compression, sessions, loggers and method
// overrides do: a `res.end` or `res.setHeader` of its own, other headers on the
// request, a `Content-Type` set in advance. Express calls those parts, so each
// change that makes it call fewer of them could change an answer. Every case is
// one to three of these, in an app, a router or an app below it, before one way of
// answering, on both copies. Status, headers and body must be the same.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import path from 'node:path'
import { Readable } from 'node:stream'
import fc from 'fast-check'
import baseline from 'express-baseline'
import ours from '../..'
import { close, onSixX, request, serve } from '../differential/support'
import { FUZZ, timeout } from './support'

const FIXTURES = path.join(__dirname, '..', 'fixtures')

type Parts = Record<string, (req, res, next) => void>

/** Puts `change(own, args)` in place of `target[name]`. */
function replace(target, name: string, change: (this: any, own, args: any[]) => unknown) {
  const own = target[name]
  target[name] = function (...args) {
    return change.call(this, own, args)
  }
}

/** Middleware that sets parts of `req` or `res`, and goes on. */
const set = (change: (req, res) => void) => (req, res, next) => {
  change(req, res)
  next()
}

const parts: Parts = {
  // methods of Node's response
  'res.end later': set((req, res) =>
    replace(res, 'end', function (own, args) {
      setImmediate(() => own.apply(this, args))
      return this
    })
  ),
  'res.end sets a header': set((req, res) =>
    replace(res, 'end', function (own, args) {
      if (!this.headersSent) this.setHeader('X-Time', '1')
      return own.apply(this, args)
    })
  ),
  'res.end changes the body': set((req, res) =>
    replace(res, 'end', function (own, [body, ...rest]) {
      // on 6.x res.send() always gives it a Buffer (MIGRATING-6.md)
      const changed = typeof body === 'string' || Buffer.isBuffer(body) ? String(body).toUpperCase() : body
      return own.call(this, changed, ...rest)
    })
  ),
  'res.write changes the body': set((req, res) =>
    replace(res, 'write', function (own, [chunk, ...rest]) {
      return own.call(this, String(chunk).toUpperCase(), ...rest)
    })
  ),
  'res.writeHead sets headers': set((req, res) =>
    replace(res, 'writeHead', function (own, args) {
      this.setHeader('X-Status', String(args[0]))
      this.setHeader('X-Type', String(this.getHeader('Content-Type')))
      this.setHeader('X-Length', String(this.getHeader('Content-Length')))
      return own.apply(this, args)
    })
  ),
  'res.writeHead changes the status': set((req, res) =>
    replace(res, 'writeHead', function (own, [status, ...rest]) {
      return own.call(this, status === 200 ? 203 : status, ...rest)
    })
  ),
  'res.setHeader changes values': set((req, res) =>
    replace(res, 'setHeader', function (own, [name, value]) {
      return own.call(this, name, /^content-type$/i.test(name) ? String(value).replace('utf-8', 'UTF-8') : value)
    })
  ),
  'res.setHeader counts': set((req, res) => {
    let calls = 0
    replace(res, 'setHeader', function (own, [name, value]) {
      own.call(this, name, value)
      return own.call(this, 'X-Calls', String(++calls))
    })
  }),
  'res.setHeader drops some': set((req, res) =>
    replace(res, 'setHeader', function (own, [name, value]) {
      return /^(etag|content-length)$/i.test(name) ? this : own.call(this, name, value)
    })
  ),
  'res.getHeader hides one': set((req, res) =>
    replace(res, 'getHeader', function (own, [name]) {
      return /^content-type$/i.test(name) ? undefined : own.call(this, name)
    })
  ),
  'res.statusCode is an accessor': set((req, res) => {
    let status = 200
    Object.defineProperty(res, 'statusCode', {
      configurable: true,
      get: () => status,
      set(value) {
        status = value
      }
    })
  }),
  'headers and body change as they are sent': set(function (req, res) {
    // as compression does
    const { end, write, writeHead } = res
    let sent = false
    res.writeHead = function (...args) {
      if (!sent) {
        sent = true
        res.removeHeader('Content-Length')
        res.setHeader('Content-Encoding', 'x-upper')
      }
      return writeHead.apply(this, args)
    }
    res.write = function (chunk, encoding) {
      if (!res.headersSent) res.writeHead(res.statusCode)
      return write.call(res, String(chunk).toUpperCase(), encoding)
    }
    res.end = function (chunk, encoding) {
      if (!res.headersSent) res.writeHead(res.statusCode)
      return chunk ? end.call(res, String(chunk).toUpperCase(), encoding) : end.call(res)
    }
  }),

  // methods of Express's
  'res.get gives a type': set((req, res) => (res.get = (name) => (/type/i.test(name) ? 'text/plain' : undefined))),
  'res.get gives nothing': set((req, res) => {
    res.setHeader('ETag', '"x"')
    res.get = () => undefined
  }),
  'res.header': set((req, res) => (res.header = () => res)),
  'res.set': set((req, res) =>
    replace(res, 'set', function (own, args) {
      return own.apply(this, args).appendHeader('X-Set', String(args[0]).toLowerCase())
    })
  ),
  'res.status': set((req, res) =>
    replace(res, 'status', function (own, args) {
      return own.apply(this, args).set('X-Code', String(args[0]))
    })
  ),
  'res.send changes the body': set((req, res) =>
    replace(res, 'send', function (own, [body]) {
      return own.call(this, typeof body === 'string' ? body + '!' : body)
    })
  ),
  'res.send once, with a type': set((req, res) => {
    const { send } = res
    res.send = function (body) {
      res.send = send
      if (!res.headersSent) res.setHeader('Content-Type', 'application/problem+json')
      return res.send(body)
    }
  }),
  'res.json wraps': set((req, res) =>
    replace(res, 'json', function (own, [body]) {
      return own.call(this, { data: body })
    })
  ),
  'req.get': set((req) => (req.get = req.header = () => undefined)),
  'req.fresh': set((req) => Object.defineProperty(req, 'fresh', { value: true, configurable: true })),
  'req.query': set((req) => Object.defineProperty(req, 'query', { value: { callback: 'cb' }, configurable: true })),
  'another prototype for res': set(function (req, res) {
    const own = Object.getPrototypeOf(res)
    const proto = Object.create(own)
    proto.send = function (body) {
      return own.send.call(this, body === undefined ? 'nothing' : body)
    }
    Object.setPrototypeOf(res, proto)
  }),
  'another prototype for req': set(function (req) {
    const proto = Object.create(Object.getPrototypeOf(req))
    Object.defineProperty(proto, 'fresh', { get: () => false })
    Object.setPrototypeOf(req, proto)
  }),

  // values
  'res.statusMessage': set((req, res) => (res.statusMessage = 'Fine')),
  'res.statusCode as text': set((req, res) => (res.statusCode = '201')),
  'res.locals is null': set((req, res) => (res.locals = null)),
  'headers copied': set((req) => (req.headers = { ...req.headers })),
  'headers without a prototype': set((req) => (req.headers = Object.assign(Object.create(null), req.headers))),
  'no conditions': set(function (req) {
    delete req.headers['if-none-match']
  }),
  'Accept changed': set((req) => (req.headers.accept = 'text/plain')),
  'method GET to HEAD': set((req) => {
    if (req.method === 'GET') req.method = 'HEAD'
  }),
  'method POST to GET': set((req) => {
    if (req.method === 'POST') req.method = 'GET'
  }),
  'method in lower case': set((req) => (req.method = req.method.toLowerCase())),
  'req.body set': set((req) => (req.body = { preset: true })),
  'body read by another': set(function (req) {
    req._body = true
    req.body = { read: true }
  }),

  // what is set or sent before the answer
  'Content-Type': set((req, res) => res.setHeader('content-type', 'text/html;charset=latin1; x=1')),
  'Content-Type in a list': set((req, res) => res.setHeader('Content-Type', ['text/html'])),
  'Content-Length': set((req, res) => res.setHeader('Content-Length', '3')),
  'Content-Encoding': set((req, res) => res.setHeader('Content-Encoding', 'identity')),
  ETag: set((req, res) => res.setHeader('ETag', '"x"')),
  'an empty ETag': set((req, res) => res.setHeader('ETag', '')),
  setHeaders: set((req, res) => res.setHeaders(new Headers({ 'x-a': '1', 'content-type': 'text/plain' }))),
  appendHeader: set((req, res) => {
    res.appendHeader('Vary', 'Origin')
    res.appendHeader('Set-Cookie', 'a=1')
    res.appendHeader('Set-Cookie', 'b=2')
  }),
  flushHeaders: set((req, res) => res.flushHeaders()),
  sendDate: set((req, res) => (res.sendDate = false)),
  cork: (req, res, next) => {
    res.cork()
    next()
    process.nextTick(() => res.uncork())
  }
}

const answers: Parts = {
  'send text': (req, res) => res.send('hello'),
  'send HTML': (req, res) => res.send('<b>é</b>'),
  'send ""': (req, res) => res.send(''),
  'send nothing': (req, res) => res.send(),
  'send null': (req, res) => res.send(null),
  'send a Buffer': (req, res) => res.send(Buffer.from('bytes')),
  'send an object': (req, res) => res.send({ a: 1 }),
  'send 3 KB': (req, res) => res.send('x'.repeat(3000)),
  json: (req, res) => res.json({ a: 'é', b: [1] }),
  'json nothing': (req, res) => res.json(),
  jsonp: (req, res) => res.jsonp({ a: 1 }),
  'typed json': (req, res) => res.type('application/vnd.api+json').json({ a: 1 }),
  'typed text': (req, res) => res.set('Content-Type', 'text/plain; charset=iso-8859-1').send('é'),
  201: (req, res) => res.status(201).json({ id: 1 }),
  204: (req, res) => res.status(204).json({ id: 1 }),
  205: (req, res) => res.status(205).send('no'),
  304: (req, res) => res.status(304).send('no'),
  sendStatus: (req, res) => res.sendStatus(404),
  redirect: (req, res) => res.redirect('/é'),
  sendFile: (req, res) => res.sendFile('name.txt', { root: FIXTURES, maxAge: 1000, headers: { 'X-File': '1' } }),
  'sendFile, not there': (req, res) => res.sendFile('nope', { root: FIXTURES }),
  download: (req, res) => res.download(path.join(FIXTURES, 'name.txt'), 'n.txt'),
  end: (req, res) => res.end('raw'),
  'write, end': (req, res) => {
    res.write('a')
    res.end('b')
  },
  'writeHead, end': (req, res) => {
    res.writeHead(202, { 'X-Head': '1' })
    res.end('w')
  },
  pipe: (req, res) => Readable.from(['a', 'b']).pipe(res),
  format: (req, res) => res.format({ text: () => res.send('t'), json: () => res.json({ t: 1 }) }),
  cookie: (req, res) => res.cookie('c', { a: 1 }).clearCookie('d').vary('Accept').send('c'),
  'attachment, links': (req, res) => res.attachment('a.json').links({ next: '/2' }).send('{}'),
  'the request': (req, res) => res.json([req.body, req.fresh, req.accepts('json', 'html'), req.is('json'), req.query]),
  next: (req, res, next) => next(),
  error: (req, res, next) =>
    next(Object.assign(new Error('teapot'), { status: 418, expose: true, headers: { 'X-E': '1' } })),
  'later, from a promise': async (req, res) => {
    await null
    res.json({ late: true })
  }
}

const app = fc.record({
  parts: fc.array(fc.tuple(fc.constantFrom(...Object.keys(parts)), fc.constantFrom('app', 'app', 'router', 'sub')), {
    minLength: 1,
    maxLength: 3
  }),
  answer: fc.constantFrom(...Object.keys(answers)),
  where: fc.constantFrom('app', 'app', 'router', 'sub'),
  parse: fc.boolean(),
  listen: fc.boolean(),
  etag: fc.constantFrom(undefined, undefined, 'strong', false),
  spaces: fc.constantFrom(undefined, undefined, 2),
  prototype: fc.constantFrom(undefined, undefined, undefined, 'send', 'json', 'end')
})

const sent = fc.record({
  method: fc.constantFrom('GET', 'GET', 'GET', 'HEAD', 'POST', 'OPTIONS', 'DELETE'),
  path: fc.constantFrom('/', '/', '/?callback=cb', '/?a=1&b[c]=2'),
  headers: fc.constantFrom(
    {},
    {},
    { accept: 'application/json' },
    { 'if-none-match': '*' },
    // of "hello"
    { 'if-none-match': 'W/"5-qvTGHdzF6KLavt4PO0gs2a6pQ00"' },
    { range: 'bytes=0-3' }
  ),
  body: fc.constantFrom('{"a":1}', '{"a":1}', '{bad')
})

function setup(c) {
  return function (app, express) {
    app.set('env', 'test')
    if (c.etag !== undefined) app.set('etag', c.etag)
    if (c.spaces !== undefined) app.set('json spaces', c.spaces)

    // an app's own response methods, for every request
    if (c.prototype === 'json') {
      app.response.json = function (body) {
        return this.type('json').send('own ' + JSON.stringify(body))
      }
    } else if (c.prototype) {
      const own = c.prototype === 'end' ? http.ServerResponse.prototype.end : app.response.send
      app.response[c.prototype] = function (...args) {
        if (!this.headersSent) this.setHeader('X-Own', c.prototype)
        return own.apply(this, args)
      }
    }

    // without X-Powered-By: 5.3.0 sets it after flushHeaders() too, which throws
    const sub = express().disable('x-powered-by')
    sub.set('env', 'test')
    const places = { app, router: express.Router(), sub }
    for (const [name, where] of c.parts) places[where].use(parts[name])
    if (c.parse) app.use(express.json())
    places[c.where].all('/', answers[c.answer])
    app.use(places.router)
    app.use(sub)
    // Neither copy answers when nothing matches after flushHeaders(): end those
    app.use((req, res, next) => (res.headersSent ? res.end() : next()))
  }
}

/**
 * The answers of an app on `express`. For a 204, 205 or 304 the fork sets fewer headers:
 * no ETag, and for a file no Content-Type that it would remove again.
 */
async function run(express, c, requests) {
  const server = await serve(express, setup(c), c.listen)
  try {
    const responses = []
    for (const { method, path, headers, body } of requests) {
      const json =
        method === 'POST' ? { body, headers: { ...headers, 'content-type': 'application/json' } } : { headers }
      const response = await request(server, { method, path, ...json })
      delete response.rawHeaders
      if (/^(204|205|304)$/.test(response.status)) {
        response.headers = response.headers.filter((header) => !/^(etag: |x-set: etag$|x-calls: )/.test(header))
      }
      responses.push(response)
    }
    return responses
  } finally {
    await close(server)
  }
}

// More than for the other fuzzers: some mistakes show only with two certain parts
const runs = { ...FUZZ, numRuns: FUZZ.numRuns * 2 }

describe('differential fuzz: replaced and changed parts of req and res', function () {
  this.timeout(timeout(runs.numRuns, 25))

  // Error pages without a stack trace: its paths differ between the copies, and the
  // parts that change a body would hide it from what compares the answers
  const { stackTraceLimit } = Error
  beforeEach(function () {
    Error.stackTraceLimit = 0
  })
  afterEach(function () {
    Error.stackTraceLimit = stackTraceLimit
  })

  it('give the same answers as on Express 5.3.0, for ' + runs.numRuns + ' random apps', async function () {
    await fc.assert(
      fc.asyncProperty(app, fc.array(sent, { minLength: 1, maxLength: 3 }), async function (c, requests) {
        const [expected, actual] = await Promise.all([run(onSixX(baseline), c, requests), run(ours, c, requests)])
        assert.deepStrictEqual(actual, expected)
      }),
      runs
    )
  })
})
