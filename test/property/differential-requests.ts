// Differential fuzzing against Express 5.3.0, for what a client sends to a
// fixed app: request bodies (JSON, forms, text and raw; compressed, cut short,
// in several charsets) and Accept*, Range and conditional headers, many of them
// damaged. differential-fuzz.ts does the same for routes, paths and proxies.
//
// Left out are the inputs this fork answers differently on purpose (see
// docs/fork/differences.md): charsets TextDecoder hasn't got, forms that qs
// 6.17.2 reads differently from the baseline's qs 6.17.1 (test/property/qs.ts
// has those), a tab in If-None-Match, JSONP callbacks with no allowed character and
// the parameters of a res.format key. The codes of errors aren't compared.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import path from 'node:path'
import zlib from 'node:zlib'
import fc from 'fast-check'
import baseline from 'express-baseline'
import ours from '../..'
import { onSixX } from '../differential/support'
import { FUZZ, check, listen, timeout } from './support'

const FIXTURES = path.join(__dirname, '..', 'fixtures')
const NUM_RUNS = FUZZ.numRuns * 10

function listOf(item, maxLength) {
  return fc
    .tuple(fc.array(item, { minLength: 1, maxLength }), fc.constantFrom(',', ', ', ' , ', ',,'))
    .map(([items, separator]) => items.join(separator))
}

// The value as it is, or with a few characters replaced by another
function damaged(value: fc.Arbitrary<string>): fc.Arbitrary<string> {
  const damage = fc.constantFrom(' ', ';', ',', '=', '"', '\\', '/', '*', '-', '0', 'q', 'é', '%', '')
  return fc.oneof(
    { weight: 3, arbitrary: value },
    {
      weight: 1,
      arbitrary: fc
        .tuple(value, fc.nat(40), fc.nat(2), damage)
        .map(([v, at, length, by]) => v.slice(0, at) + by + v.slice(at + length))
    }
  )
}

// Bodies

const json = fc.oneof(
  { weight: 3, arbitrary: fc.json({ maxDepth: 3 }) },
  { weight: 1, arbitrary: damaged(fc.json({ maxDepth: 2 })) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      '',
      ' ',
      '\ufeff{}',
      '\n\t[1]',
      '"é☃"',
      '"\\ud800"',
      '{"__proto__":{"a":1}}',
      '[1] ]',
      '-0'
    )
  }
)
const form = fc
  .array(
    fc.tuple(
      fc.constantFrom('a', 'b', 'c[d]', 'e[]', 'f[g][h][i]', '%64', 'é', 'toString', '__proto__', 'utf8', '%E9', '%'),
      fc.constantFrom('1', 'x+y', '%20', '%E2%82%AC', '%zz', '&#9786;', 'é', '1,2')
    ),
    { maxLength: 7 }
  )
  .map((pairs) => pairs.map((pair) => pair.join('=')).join('&'))
const text = fc.constantFrom('', 'hello', 'é☃', '\ufeffx', 'a\0b', 'x'.repeat(400))

function typed(content: fc.Arbitrary<string>, ...types: string[]) {
  return fc.tuple(content, damaged(fc.constantFrom(...types)))
}

const COMPRESS = { gzip: zlib.gzipSync, GZIP: zlib.gzipSync, deflate: zlib.deflateSync, br: zlib.brotliCompressSync }
const FORM = 'application/x-www-form-urlencoded'

const bodyRequest = fc
  .record({
    method: fc.constantFrom('POST', 'POST', 'PUT', 'DELETE', 'GET'),
    path: fc.constantFrom('/json', '/any-json', '/form', '/simple-form', '/text', '/raw', '/all'),
    content: fc.oneof(
      typed(json, 'application/json', 'APPLICATION/JSON', 'application/vnd.api+json', 'text/json', FORM),
      typed(form, FORM, 'Application/X-WWW-Form-Urlencoded', 'application/json'),
      typed(text, 'text/plain', 'text/html', 'application/octet-stream', 'text', 'multipart/form-data; boundary=x')
    ),
    charset: fc.constantFrom(
      ...['', '', '', '; charset=utf-8', ';charset=UTF-8', '; charset="utf-8"', '; charset=iso-8859-1'],
      ...['; charset=utf-16le', '; charset=x', '; charset=', '; a=b', '; charset=utf-8; charset=x']
    ),
    encoding: fc.constantFrom(undefined, undefined, undefined, 'gzip', 'GZIP', 'deflate', 'br', 'identity', 'x', ''),
    cut: fc.constantFrom(undefined, undefined, undefined, 0, 3, 12),
    chunked: fc.boolean()
  })
  .map(function ({ method, path, content: [body, type], charset, encoding, cut, chunked }) {
    let bytes = Buffer.from(body, charset.includes('16') ? 'utf16le' : charset.includes('8859') ? 'latin1' : 'utf8')
    if (Object.hasOwn(COMPRESS, String(encoding))) {
      bytes = COMPRESS[encoding](bytes)
      if (cut !== undefined) bytes = bytes.subarray(0, cut)
    }
    const headers: Record<string, unknown> = { 'content-type': type + charset }
    if (encoding !== undefined) headers['content-encoding'] = encoding
    if (chunked) headers['transfer-encoding'] = 'chunked'
    else headers['content-length'] = bytes.length
    return { method, path, headers, body: bytes }
  })

function parseBodies(app, express) {
  app.use('/json', express.json({ limit: 200 }))
  app.use('/any-json', express.json({ strict: false, type: '*/*' }))
  app.use('/form', express.urlencoded({ extended: true, limit: 200 }))
  app.use('/simple-form', express.urlencoded({ parameterLimit: 5 }))
  app.use('/text', express.text({ type: 'text/*' }))
  app.use('/raw', express.raw({ type: () => true, inflate: false }))
  app.use('/all', express.json(), express.urlencoded(), express.text(), express.raw())
  app.use((req, res) => {
    res.json({ none: req.body === undefined, body: req.body, is: [req.is('json'), req.is('text/*'), req.is(['*/*'])] })
  })
}

// Negotiation, ranges and conditions

// replaced by the ETag the path has
const ITS_ETAG = '<its etag>'

const quality = fc.constantFrom(
  '',
  '',
  ';q=0',
  ';q=0.5',
  ';q=1',
  '; q=.5',
  ';q=abc',
  ';q=2',
  ';Q=0.3',
  ';q=',
  ';a=1;q=0.4'
)
function accepted(...values) {
  return listOf(
    fc.tuple(fc.constantFrom(...values), quality).map((parts) => parts.join('')),
    4
  )
}

const etag = fc.constantFrom(ITS_ETAG, ITS_ETAG, `W/${ITS_ETAG}`, '*', '"x"', 'W/"x"', '"y"', 'x', '""')
const date = fc.constantFrom(
  ...['Mon, 01 Jan 2024 00:00:00 GMT', 'Fri, 01 Jan 2100 00:00:00 GMT', 'Thu, 01 Jan 1970 00:00:00 GMT'],
  ...['2100-01-01', 'x', '0', '']
)
const position = fc.constantFrom('', '0', '1', '3', '5', '8', '9', '99', '-1', '1e1', ' 2', '99999999999999999999', 'x')
// One range that the files have and one that they don't, each often enough for a 206 and a 416 in every run
const range = fc.oneof(
  fc
    .tuple(
      fc.constantFrom('bytes=', 'bytes=', 'bytes=', 'BYTES=', 'items=', 'bytes ', 'bytes'),
      listOf(
        fc.tuple(position, fc.constantFrom('-', '-', '-', '', '--'), position).map((parts) => parts.join('')),
        3
      )
    )
    .map((parts) => parts.join('')),
  fc.constantFrom('bytes=1-3', 'bytes=99-')
)

const PATHS = [
  ...['/file/nums.txt', '/file/name.txt', '/file/empty.txt', '/file/none', '/file/%2e%2e%2fx', '/download', '/etag'],
  ...['/static/nums.txt', '/static/todo', '/static/blog', '/static/%', '/static/..%2f', '/static/%00', '/static/a%5cb'],
  ...['/json', '/negotiate', '/negotiate', '/format', '/jsonp?callback=a.b[0]', '/jsonp?callback=a();']
]

const getRequest = fc
  .record({
    method: fc.constantFrom('GET', 'GET', 'GET', 'HEAD', 'OPTIONS', 'POST'),
    path: fc.constantFrom(...PATHS),
    headers: fc.record({
      accept: fc.oneof(
        damaged(
          accepted('text/html', 'application/json', 'text/*', '*/*', 'image/png', 'text/plain', 'text', 'a/b;c="d,e"')
        ),
        fc.constantFrom('image/png', 'image/*, text/html;q=0')
      ),
      'accept-encoding': damaged(accepted('gzip', 'br', 'identity', '*', 'GZIP')),
      'accept-language': damaged(accepted('en', 'en-US', 'fr', 'fr-CA', '*', 'EN', 'x-y-z')),
      'accept-charset': damaged(accepted('utf-8', 'UTF-8', 'iso-8859-1', '*', 'x')),
      range: fc.oneof(damaged(range), fc.constantFrom('bytes=0-3', 'bytes=2-', 'bytes=-3')),
      'if-none-match': damaged(listOf(etag, 3)),
      'if-match': damaged(listOf(etag, 2)),
      'if-modified-since': damaged(date),
      'if-unmodified-since': damaged(date),
      'if-range': damaged(fc.oneof(etag, date)),
      'cache-control': damaged(fc.constantFrom('no-cache', 'max-age=0', 'x, no-cache', 'no-cache=x', 'NO-CACHE'))
    })
  })
  // few headers at a time: with all of them, most answers would be a 412
  .chain((request) =>
    fc.subarray(Object.keys(request.headers), { maxLength: 4 }).map(function (names) {
      return { ...request, headers: Object.fromEntries(names.map((name) => [name, request.headers[name]])) }
    })
  )

function answerRequests(app, express) {
  app.get('/file/:name', (req, res, next) =>
    res.sendFile(req.params.name, { root: FIXTURES }, (err) => err && next(err))
  )
  app.get('/download', (req, res) => res.download(path.join(FIXTURES, 'nums.txt'), 'é "x".txt'))
  app.use('/static', express.static(FIXTURES, { extensions: ['html', 'txt'], dotfiles: 'deny' }))
  app.get('/etag', (req, res) => {
    res.set({ ETag: '"x"', 'Last-Modified': 'Mon, 01 Jan 2024 00:00:00 GMT' }).send('body')
  })
  app.get('/json', (req, res) => res.json({ a: 1 }))
  app.get('/jsonp', (req, res) => res.jsonp({ a: '<\u2028>' }))
  app.get('/format', (req, res) => {
    res.format({ html: () => res.send('<p>'), json: () => res.send({ a: 1 }), 'text/plain': () => res.send('t') })
  })
  app.get('/negotiate', (req, res) => {
    res.json({
      types: [req.accepts(), req.accepts('html', 'json', 'text/plain'), req.accepts(['image/*', 'application/json'])],
      encodings: [req.acceptsEncodings(), req.acceptsEncodings('gzip', 'br', 'identity')],
      charsets: [req.acceptsCharsets(), req.acceptsCharsets('utf-8', 'iso-8859-1')],
      languages: [req.acceptsLanguages(), req.acceptsLanguages('en', 'fr-CA', 'fr')],
      ranges: [req.range(10), req.range(100, { combine: true })],
      fresh: req.fresh
    })
  })
}

function reportErrors(app) {
  app.use((err, req, res, next) => {
    const { message, type, status, expose, charset, encoding, limit, length, headers } = err
    const said = message.replaceAll(FIXTURES, '')
    res.status(status || 500).json({ said, type, status, expose, charset, encoding, limit, length, headers })
  })
}

describe('differential fuzz: random bodies and headers get the answers of Express 5.3.0', function () {
  this.timeout(timeout(NUM_RUNS, 10))

  function start(express, setup) {
    const app = express()
    setup(app, express)
    reportErrors(app)
    return listen(app)
  }

  async function compare(setup, requests, tagged: string[] = []) {
    const [theirs, mine] = await Promise.all([start(onSixX(baseline), setup), start(ours, setup)])
    try {
      const tags = {}
      for (const path of tagged) tags[path] = (await theirs.request({ path })).headers.etag
      const statuses = new Set<number>()
      await check(
        fc.asyncProperty(requests, async function (request: any) {
          const headers = Object.entries(request.headers).map(([name, value]) => [
            name,
            String(value).replaceAll(ITS_ETAG, tags[request.path] ?? '"none"')
          ])
          const sent = { ...request, headers: Object.fromEntries(headers) }
          const [expected, actual] = await Promise.all([theirs.request(sent), mine.request(sent)])
          for (const response of [expected, actual]) {
            delete response.headers.date
            response.body = response.body.toString('latin1')
          }
          assert.deepStrictEqual(actual, expected)
          statuses.add(expected.status)
        }),
        { ...FUZZ, numRuns: NUM_RUNS }
      )
      return [...statuses].sort()
    } finally {
      await Promise.all([theirs.close(), mine.close()])
    }
  }

  it('bodies, for ' + NUM_RUNS + ' random requests', async function () {
    const statuses = await compare(parseBodies, bodyRequest)
    // the requests reach what they are for
    assert.deepStrictEqual(statuses, [200, 400, 413, 415])
  })

  it('Accept*, Range and conditional headers, for ' + NUM_RUNS + ' random requests', async function () {
    const statuses = await compare(answerRequests, getRequest, PATHS)
    for (const status of [200, 206, 301, 304, 403, 404, 406, 412, 416]) {
      assert.ok(statuses.includes(status), status + ' is not among ' + statuses)
    }
  })
})
