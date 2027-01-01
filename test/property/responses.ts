// Differential fuzzing against Express 5.3.0 of the response methods: up to three
// calls such as res.set(), res.type(), res.append() or res.cookie() with usual and
// odd values, then one that answers, under random settings. Each method is easy to
// test alone; what one leaves behind for the next is not. The answers must be the
// same, with their headers in the same order, and so must what each call returned or
// threw.
//
// Left out is what the fork answers differently on purpose (docs/fork/differences.md):
// unknown content types, empty header values with res.append(), res.links() with
// nothing to add, a redirect with a bad status, ArrayBuffers and DataViews, a JSONP
// callback name with no allowed character, Transfer-Encoding, and a 204 or 205 for a
// client that has the ETag of the body that is dropped.
//
// The same apps then run over HTTP/2, against the fork itself over HTTP/1.1.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http2 from 'node:http2'
import type { AddressInfo } from 'node:net'
import fc from 'fast-check'
import baseline from 'express-baseline'
import mime from 'mime-types-3.0.2'
import ours from '../..'
import { close, normaliseBody, onSixX, request, serve, useFixedClock } from '../differential/support'
import { FUZZ, timeout } from './support'

// by name, for a counterexample that can be read, and made anew for each copy
const bodies: Record<string, () => unknown> = {
  text: () => 'hello',
  html: () => '<p>ü</p>',
  empty: () => '',
  separators: () => '\u2028 é 😀',
  lone: () => 'a\ud800b',
  long: () => 'x'.repeat(3000),
  undefined: () => undefined,
  null: () => null,
  seven: () => 7,
  zero: () => 0,
  nan: () => NaN,
  true: () => true,
  false: () => false,
  bigint: () => 5n,
  symbol: () => Symbol('s'),
  function: () => () => {},
  object: () => ({ a: 1, b: '<é>', c: undefined }),
  bare: () => Object.assign(Object.create(null), { z: 1 }),
  nested: () => ({ d: new Date(0), n: { m: [{}] } }),
  array: () => [1, 'two', null, undefined],
  buffer: () => Buffer.from('buf'),
  buffers: () => [Buffer.from('q')],
  bytes: () => new Uint8Array([104, 105]),
  date: () => new Date(0),
  boxed: () => Object('boxed'),
  map: () => new Map([[1, 2]]),
  json: () => ({ toJSON: () => 'json' }),
  'no json': () => ({ toJSON: () => undefined }),
  'throws in toJSON': () => ({
    toJSON() {
      throw new Error('toJSON')
    }
  }),
  cycle() {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    return cycle
  }
}
const body = fc.oneof(
  fc.constantFrom('text', 'html', 'object', 'array', 'buffer'),
  fc.constantFrom(...Object.keys(bodies))
)

const known = [
  ...['json', 'html', 'text', '.png', 'txt', 'js', 'wasm', 'text/plain', 'text/plain; charset=latin1', 'TEXT/CSV'],
  ...['text/html;charset=utf-8', 'text/html; charset="utf-8"', 'application/x-own; v="1"', 'image/svg+xml']
]
// 6.x sets a Content-Type as given: those that Express 5 leaves alone too
const complete = known.filter((type) => mime.contentType(type) === type)
const types = [
  ...known,
  ...['application/vnd.a+json', 'text/x; a="b;c"', 'json; charset=x', 'text/*', 'form', 'bogus', '']
]
const urls = [
  ...['/a', '../up', 'back', '', '?q', '//host/p', '/%zz', '/a%20b"<>', '/x&y', "/it's", '/😀', '/a\u2028'],
  ...['http://x.test/ü?q=a b', 'http://user:p@h/', 'javascript:alert(1)']
]
const statuses = [200, 201, 202, 299, 304, 400, 404, 500, 599]
const badStatuses = [99, 1000, 200.5, '200', null, undefined, NaN]

const names = fc.constantFrom(
  ...['X-A', 'x-a', 'Content-Length', 'ETag', 'Cache-Control', 'Vary', 'Link', 'Set-Cookie', 'Last-Modified'],
  ...['Content-Encoding', 'Location', 'Allow']
)
const values = fc.constantFrom(
  ...['v', 'a, b', 7, 0, '"tag"', 'W/"t"', 'no-cache', 'Accept', '*', ['1', '2'], [1, 2], false, null, undefined],
  ...['bad\nvalue', 'ü', 'Tue, 14 Nov 2023 22:13:20 GMT']
)
const header = fc.oneof(
  { weight: 5, arbitrary: fc.tuple(names, values) },
  fc.tuple(fc.constantFrom('Content-Type', 'content-type'), fc.constantFrom(...complete))
)
const cookie = fc.tuple(
  fc.constantFrom('c', 'd', 'a b', ''),
  fc.constantFrom<unknown>('v', { a: 1 }, 'ü;', 5, null, undefined, 'j:x'),
  fc.constantFrom<unknown>(
    ...[undefined, {}, { maxAge: 1000 }, { maxAge: 'x' }, { maxAge: null }, { httpOnly: true, path: '/x' }],
    ...[{ signed: true }, { expires: new Date(0) }, { encode: String }, { sameSite: 'lax', secure: true }],
    ...[{ priority: 'high' }, { partitioned: true }, { domain: 'x y' }]
  )
)

/** A call of a response method: its name and arguments. */
const call = (name: string, ...args: fc.Arbitrary<unknown>[]) =>
  fc.tuple(...args).map((given): [string, ...unknown[]] => [name, ...given])
const of = <T>(...options: T[]) => fc.constantFrom<T[]>(...options)

const before = fc.oneof(
  call('status', of<unknown>(...statuses, ...statuses, ...badStatuses)),
  header.map((pair): [string, ...unknown[]] => ['set', ...pair]),
  header.map((pair): [string, ...unknown[]] => ['header', ...pair]),
  header.map((pair): [string, ...unknown[]] => ['append', ...pair]),
  call('set', fc.tuple(header, header).map(Object.fromEntries)),
  call('type', of(...types)),
  call('contentType', of(...types)),
  call('links', of<object>({ next: '/2' }, { next: '/2', last: 'http://x/9' }, { 'a b': 'c>' }, { alt: ['/a', '/b'] })),
  call('vary', of<unknown>('Accept', 'accept', ['A', 'B'], '*', 'X, Y', '', [], undefined, 'bad field')),
  call('attachment', of(undefined, 'a.txt', 'ü.pdf', 'a"b.html', 'dir/x.png', '', '😀.json', 'a;b')),
  call('location', of(...urls)),
  cookie.map((args): [string, ...unknown[]] => ['cookie', ...args]),
  call('clearCookie', of('c', 'd'), of(undefined, { path: '/x' }, { maxAge: 5 }, { httpOnly: true })),
  call('removeHeader', names),
  call('get', names),
  call('fresh'),
  call('stale')
)

const formats = of('text/plain', 'html', 'json', 'default', 'application/xml', 'image/*', 'text')
const answer = fc.oneof(
  { weight: 4, arbitrary: call('send', body) },
  { weight: 2, arbitrary: call('json', body) },
  { weight: 2, arbitrary: call('jsonp', body) },
  { weight: 2, arbitrary: call('redirect', of(...urls)) },
  { weight: 2, arbitrary: call('redirect', of(301, 302, 303, 304, 307, 308, 200), of(...urls)) },
  { weight: 2, arbitrary: call('format', fc.array(formats, { minLength: 1, maxLength: 3 })) },
  call('sendStatus', of<unknown>(204, 205, ...statuses, ...badStatuses)),
  call('send twice', body),
  call('write', of('text', 'buffer', 'object')),
  call('end', of('text', 'buffer', 'undefined')),
  call('next'),
  call('throw')
)

const settings = fc.uniqueArray(
  fc.oneof(
    fc.tuple(fc.constant('etag'), of<unknown>(true, false, 'weak', 'strong', 'function')),
    fc.tuple(fc.constant('json spaces'), of<unknown>(2, '\t', 0, 'xx', 20)),
    fc.tuple(fc.constant('json escape'), of<unknown>(true, false)),
    fc.tuple(fc.constant('json replacer'), of<unknown>(['a', 'd'], 'function')),
    fc.tuple(fc.constant('jsonp callback name'), of<unknown>('cb')),
    fc.tuple(fc.constant('x-powered-by'), of<unknown>(false)),
    fc.tuple(fc.constant('query parser'), of<unknown>('extended', false))
  ),
  { maxLength: 3, selector: ([name]) => name }
)

// res.location('') leaves an empty value for res.append() as well
const appends = (calls: [string, ...unknown[]][]) =>
  calls.some(([name, url]) => name === 'location' && url === '') &&
  calls.some(([name, header]) => name === 'append' && header === 'Location')

const sent = fc.record({
  before: fc.array(before, { maxLength: 3 }).filter((calls) => !appends(calls)),
  answer,
  method: of('GET', 'GET', 'GET', 'GET', 'HEAD', 'POST'),
  query: of('', '', '?callback=f', '?callback=a.b[0]', '?cb=f&callback=g', '?callback=<x>&callback=y', '?callback='),
  secret: fc.boolean(),
  headers: fc.record(
    {
      accept: of('text/html', 'application/json', '*/*', 'text/*;q=0.5, application/json', 'image/png', 'bogus'),
      'if-none-match': of('*', '"tag"', 'W/"t"', 'W/"5-qvTGHdzF6KLavt4PO0gs2a6pQ00"', 'x'),
      'if-modified-since': of('Tue, 14 Nov 2023 22:13:20 GMT'),
      'cache-control': of('no-cache')
    },
    { requiredKeys: [] }
  )
})

const functions = {
  etag: (body: Buffer, encoding: string) => `"${body.length}${encoding}"`,
  'json replacer': (key: string, value: unknown) => (key === 'a' ? 'A' : value)
}

// Node.js words one of these after the argument's name, which differs, and the fork
// says which method was called after the headers were sent
const unworded = new Set(['ERR_INVALID_ARG_TYPE', 'ERR_HTTP_HEADERS_SENT', 'ERR_HTTP2_HEADERS_SENT'])

function told(value) {
  if (!(value instanceof Error)) return typeof value === 'object' ? 'object' : String(value)
  const { name, message, code, status } = value as Error & { code?: string; status?: number }
  return `${name} ${status} ${unworded.has(code) ? code : message}`
}

/** An HTTP/2 server for `run()`, every second one with the app's own classes, and its client. */
let servers = 0
const overHttp2 = {
  async serve(express, setup) {
    const app = express()
    setup(app)
    const server = http2.createServer(servers++ % 2 === 0 ? app.serverOptions() : {}, app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return { server, client: http2.connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`) }
  },
  request: ({ client }, { method, path, headers }) =>
    new Promise<any>((resolve) => {
      const stream = client.request({ ':method': method, ':path': path, ':authority': 'localhost', ...headers })
      const answer = { status: 0, headers: [] as string[], body: '', rawHeaders: {} }
      const chunks: Buffer[] = []
      stream.on('response', (head, _flags, raw: string[]) => {
        answer.status = head[':status']
        for (let i = 0; i < raw.length; i += 2) {
          if (raw[i] !== ':status' && raw[i] !== 'date') answer.headers.push(`${raw[i]}: ${raw[i + 1]}`)
        }
      })
      stream.on('data', (chunk) => chunks.push(chunk))
      stream.on('error', (err) => resolve({ error: err.code }))
      stream.on('end', () => resolve({ ...answer, body: normaliseBody(Buffer.concat(chunks).toString('latin1')) }))
      stream.end()
    }),
  close({ server, client }) {
    client.close()
    return close(server)
  }
}

/**
 * A header outside ASCII, which Node writes as UTF-8 when a text body leaves with it. Express
 * 5.3.0 gives Node a text when the app has set an ETag, and 6.x always bytes.
 */
function asText(header: string): string {
  const utf8 = Buffer.from(header, 'latin1').toString()
  return utf8.includes('\ufffd') ? header : utf8
}

/**
 * What must be the same over both protocols. Not the headers of an HTTP/1 connection, on
 * how many lines a header is, or whether Node adds a length (HTTP/2 doesn't need one).
 */
function overAny({ error, status, headers = [], body, log }, hasLength: boolean) {
  const lines = new Map<string, string>()
  for (const line of headers) {
    const at = line.indexOf(': ')
    const name = line.slice(0, at)
    const value = asText(line.slice(at + 2))
    lines.set(name, lines.has(name) ? `${lines.get(name)}, ${value}` : value)
  }
  for (const name of ['connection', 'transfer-encoding']) lines.delete(name)
  if (lines.has('content-length')) {
    // with a stack in the page, the lengths differ
    if (!hasLength) lines.delete('content-length')
    else if (body.includes('<pre>') || status >= 400) lines.set('content-length', 'some')
  }
  // whether write() asks to wait depends on the stream below
  const said = log.map((line) => line.replace('ERR_HTTP2_', 'ERR_HTTP_').replace(/^write (true|false)/, 'write'))
  return { failed: error !== undefined, status, headers: [...lines], body, log: said }
}

describe('differential fuzzing of the response methods against Express 5.3.0', function () {
  useFixedClock()

  const runs = { seed: FUZZ.seed, numRuns: FUZZ.numRuns * 2 }
  this.timeout(timeout(runs.numRuns, 25))

  function setup(set, requests, log: string[]) {
    return function (app) {
      app.set('env', 'test')
      for (const [name, value] of set) app.set(name, value === 'function' ? functions[name] : value)

      app.all('/:n', function (req, res, next) {
        const { before, answer, secret } = requests[req.params.n]
        if (secret) req.secret = 'secret'

        function run(name: string, args: unknown[] = []) {
          try {
            const back = name === 'fresh' || name === 'stale' ? req[name] : res[name](...args)
            log.push(`${name} ${back === res ? 'res' : told(back)}`)
          } catch (err) {
            log.push(`${name} threw ${told(err)}`)
          }
        }

        for (const [name, ...args] of before) run(name, args)

        const [name, ...args] = answer
        if (name === 'next') return next()
        if (name === 'throw') throw Object.assign(new Error('thrown'), { status: 418, headers: { 'X-E': '1' } })
        if (name === 'send twice') {
          run('send', [bodies[args[0]]()])
          run('send', ['again'])
        } else if (name === 'format') {
          run(name, [Object.fromEntries(args[0].map((type) => [type, (_req, res) => res.send(`as ${type}`)]))])
        } else if (name === 'redirect' || name === 'sendStatus') {
          run(name, args)
        } else {
          run(name, [bodies[args[0]]()])
        }
        if (!res.writableEnded) res.end()
      })

      app.use(function (err, _req, _res, next) {
        log.push(`error ${told(err)}`)
        next(err)
      })
    }
  }

  async function run(express, set, requests, over: any = { serve, request, close }) {
    const log: string[] = []
    const server = await over.serve(express, setup(set, requests, log))
    const results = []
    for (const [n, { method, query, headers }] of requests.entries()) {
      const { rawHeaders, ...response } = await over.request(server, { method, path: `/${n}${query}`, headers })
      // the fork makes no ETag for an answer without a body
      if ([204, 205, 304].includes(response.status)) {
        response.headers = response.headers.filter((header) => !header.startsWith('etag: '))
      }
      results.push({ ...response, log: log.splice(0) })
    }
    await over.close(server)
    return results
  }

  it(`give the same answers as on Express 5.3.0, for ${runs.numRuns} random apps`, async function () {
    await fc.assert(
      fc.asyncProperty(settings, fc.array(sent, { minLength: 5, maxLength: 5 }), async function (set, requests) {
        const [expected, actual] = await Promise.all([run(onSixX(baseline), set, requests), run(ours, set, requests)])
        for (const answer of [...expected, ...actual]) answer.headers = answer.headers?.map(asText)
        assert.deepStrictEqual(actual, expected)
      }),
      runs
    )
  })

  // An HTTP/2 client drops the connection for a body after the app has said that there is none.
  // Only Node's own end() and write() send one then: res.send() sets the length itself
  const saysNone = (value: unknown) => JSON.stringify(value).includes('"Content-Length",0')
  type Call = [string, ...unknown[]]
  const isValid = ({ before, answer: [name] }: { before: Call[]; answer: Call }) =>
    !(
      (name === 'end' || name === 'write') &&
      before.some((call) => saysNone(typeof call[1] === 'object' && call[1] ? Object.entries(call[1]) : call))
    )

  it(`give the same answers over HTTP/2 as over HTTP/1.1, for ${FUZZ.numRuns} random apps`, async function () {
    const five = fc.array(sent.filter(isValid), { minLength: 5, maxLength: 5 })
    await fc.assert(
      fc.asyncProperty(settings, five, async function (set, requests) {
        const [expected, actual] = await Promise.all([run(ours, set, requests), run(ours, set, requests, overHttp2)])
        for (const [n, answer] of actual.entries()) {
          const hasLength = answer.headers?.some((line) => line.startsWith('content-length: ')) ?? false
          const over1 = overAny(expected[n], hasLength)
          const over2 = overAny(answer, hasLength)
          // a client of HTTP/1.1 refuses a length that isn't one; one of HTTP/2 may not
          if (over1.failed) assert.deepStrictEqual(over2.log, over1.log)
          else assert.deepStrictEqual(over2, over1)
        }
      }),
      { ...FUZZ, seed: FUZZ.seed + 1 }
    )
  })
})
