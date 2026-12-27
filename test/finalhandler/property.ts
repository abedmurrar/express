// The fork must behave exactly as finalhandler 2.1.1 does. `reference` is
// the npm package itself, installed as finalhandler-2.1.1.
//
// Each case is run twice on a real HTTP server, once with each module, with
// the error, the options, NODE_ENV and the request built afresh from the
// same spec, and observed; the two observations must be equal:
//
//   * the raw bytes the client receives (status line, every header in
//     order, the body), with only the Date header's value blanked, and
//     whether the server closed the connection;
//   * every call the handler makes on the response (setHeader, removeHeader,
//     write, end, writeHead) and every write to statusCode and
//     statusMessage, in order, with their arguments;
//   * the onerror calls (whether `err`, `req` and `res` are the ones given).
//
// The specs cover: errors that are Errors, plain and null-prototype objects,
// strings and other values, with `status` and `statusCode` of every kind,
// `headers` of every kind, `stack` and `toString` of every kind; falsy
// errors (the 404 path); options and NODE_ENV; methods (HEAD included);
// request bodies sent and unread, or read before the handler is called;
// `req.url` and `req.originalUrl` rewritten (missing, query only, absolute,
// with characters to encode); the response's statusCode, statusMessage and
// headers set before; and the response already started (headers sent).
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/finalhandler's test/property.js, run with Vitest on
// lib/finalhandler.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import net from 'node:net'
import fc from 'fast-check'
import fork from '../../lib/finalhandler'
import reference from 'finalhandler-2.1.1'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY, timeout } from '../property/support'

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

// --- specs -------------------------------------------------------------------

// the edges of 2.1.1's 400 to 599 range come up as often as the rest
const statusValue = fc.oneof(
  fc.constantFrom(399, 400, 599, 600),
  fc.constantFrom(undefined, null, 0, 200, 302, 404, 418, 429, 499, 500, 503, 509, 601),
  fc.constantFrom(400.5, -1, Number.NaN, Number.POSITIVE_INFINITY, '404', 'oh no', true, {})
)

const headersValue = fc.oneof(
  fc.constant(undefined),
  fc.constantFrom(null, 'foobar', 0, true),
  fc.dictionary(
    fc.constantFrom('X-Custom', 'Retry-After', 'Content-Type', 'Content-Length', 'Content-Encoding', 'Vary'),
    fc.oneof(fc.constantFrom('5', 'a, b', 'text/plain'), fc.array(fc.constantFrom('x', 'y'), { minLength: 1 }))
  )
)

const messageValue = fc.constantFrom(
  'boom!',
  '',
  'two\nlines',
  '<script>&"\'</script>',
  '  indented  twice',
  'caf\u00e9 \u2603'
)

const errorSpec = fc.oneof(
  // falsy: the 404 path
  fc.record({ kind: fc.constantFrom('none') }),
  fc.record({ kind: fc.constantFrom('falsy'), value: fc.constantFrom(undefined, null, false, 0, '') }),
  fc.record({ kind: fc.constantFrom('string'), value: messageValue.filter((s) => s !== '') }),
  fc.record({ kind: fc.constantFrom('number'), value: fc.constantFrom(1, 404, -5) }),
  fc.record(
    {
      kind: fc.constantFrom('error', 'object', 'null-proto'),
      message: messageValue,
      status: statusValue,
      statusCode: statusValue,
      headers: headersValue,
      stack: fc.constantFrom('keep', undefined, '', 'custom\n  stack', 42, null),
      toString: fc.constantFrom('keep', 'string', 'empty', 'number', 'not-a-function')
    },
    { requiredKeys: ['kind', 'message'] }
  )
)

const optionsSpec = fc.oneof(
  fc.constantFrom(undefined, null, false, 'x'),
  fc.record(
    {
      env: fc.constantFrom(undefined, '', 'production', 'development', 'test', 1),
      onerror: fc.constantFrom(true, false, 'not-a-function')
    },
    { requiredKeys: [] }
  )
)

const requestSpec = fc.record({
  method: fc.constantFrom('GET', 'HEAD', 'POST', 'DELETE', 'PROPFIND'),
  path: fc.constantFrom('/', '/foo', '/foo/bar', "/<la'me>", '/a%20b', '/foo?bar=1', '/caf%C3%A9', '//x'),
  version: fc.constantFrom('1.1', '1.0'),
  body: fc.constantFrom('none', 'unread', 'read'),
  url: fc.constantFrom('keep', 'keep', 'keep', 'undefined', 'query-only', 'absolute', 'spaces', 'number'),
  originalUrl: fc.constantFrom(undefined, undefined, '/orig/path?q', '/orig<x>')
})

const responseSpec = fc.record(
  {
    statusCode: fc.constantFrom(200, 301, 399, 400, 404, 503, 599, 600, 700, 'oh no', undefined),
    statusMessage: fc.constantFrom('An Error Occurred'),
    headers: fc.subarray(
      [
        ['Server', 'foobar'],
        ['Content-Type', 'image/png'],
        ['Content-Length', '50'],
        ['Content-Encoding', 'gzip'],
        ['Content-Language', 'jp'],
        ['Content-Range', 'bytes 0-2/10'],
        ['X-Before', 'yes']
      ],
      { minLength: 0 }
    ),
    started: fc.boolean()
  },
  { requiredKeys: ['headers', 'started'] }
)

const caseSpec = fc.record({
  error: errorSpec,
  options: optionsSpec,
  nodeEnv: fc.constantFrom(undefined, 'production', 'development'),
  request: requestSpec,
  response: responseSpec
})

// --- building values from specs ----------------------------------------------

function buildError(spec) {
  switch (spec.kind) {
    case 'none':
      return { call: 'none' }
    case 'falsy':
    case 'string':
    case 'number':
      return { call: 'value', value: spec.value }
  }
  let err
  if (spec.kind === 'error') {
    err = new Error(spec.message)
  } else if (spec.kind === 'object') {
    err = { message: spec.message }
  } else {
    err = Object.create(null)
    err.message = spec.message
  }
  if ('status' in spec) err.status = spec.status
  if ('statusCode' in spec) err.statusCode = spec.statusCode
  if ('headers' in spec) err.headers = spec.headers
  if (spec.stack !== 'keep') err.stack = spec.stack
  switch (spec.toString) {
    case 'string':
      err.toString = () => 'toString: ' + spec.message
      break
    case 'empty':
      err.toString = () => ''
      break
    case 'number':
      err.toString = () => 7
      break
    case 'not-a-function':
      err.toString = 'nope'
      break
  }
  return { call: 'value', value: err }
}

function buildOptions(spec, log) {
  if (spec === null || typeof spec !== 'object') return spec
  const options: Record<string, any> = {}
  if ('env' in spec) options.env = spec.env
  if (spec.onerror === true) {
    options.onerror = function onerror(err, req, res) {
      log.push(['onerror', arguments.length, err === log.err, req === log.req, res === log.res])
    }
  } else if (spec.onerror === 'not-a-function') {
    options.onerror = 'not-a-function'
  }
  return options
}

const URLS = {
  undefined: undefined,
  'query-only': '?a=1',
  absolute: 'http://example.com/p/q?x=1',
  spaces: '/a b/<c>',
  number: 42
}

// Log every call on the response and every write to statusCode and
// statusMessage, on the instance, so the server still works.
function instrument(res, log) {
  for (const name of ['setHeader', 'removeHeader', 'write', 'end', 'writeHead']) {
    const original = res[name]
    res[name] = function (...args) {
      log.push([name, ...args.map(show)])
      return original.apply(this, args)
    }
  }
  for (const name of ['statusCode', 'statusMessage']) {
    let value = res[name]
    Object.defineProperty(res, name, {
      configurable: true,
      enumerable: true,
      get: () => value,
      set: (v) => {
        log.push(['set ' + name, show(v)])
        value = v
      }
    })
  }
}

function show(value) {
  if (typeof value === 'function') return 'function'
  if (Buffer.isBuffer(value)) return 'buffer:' + value.toString('latin1')
  return typeof value + ':' + JSON.stringify(value)
}

// --- running a case ----------------------------------------------------------

let current = null

function handle(req, res) {
  const { spec, finalhandler, log } = current
  // A connection destroyed while done() runs (finalhandler does it when the
  // headers are already sent) is compared by the call alone. What the client
  // then sees depends on timing: on a reset (Windows sends one when the server
  // has not read the whole request) it can lose bytes it was sent before, and
  // may or may not get ECONNRESET. Everything written before is in the log.
  // The server's own destroy after a `Connection: close` response comes later
  // and is not recorded.
  const observed = current
  let calling = false
  const destroy = req.socket.destroy
  req.socket.destroy = function (...args) {
    if (calling && !observed.destroyed) {
      log.push(['socket destroy', ...args.map(show)])
      observed.destroyed = true
    }
    return destroy.apply(this, args)
  }
  const run = () => {
    const err = buildError(spec.error)
    log.err = err.value
    log.req = req
    log.res = res
    const options = buildOptions(spec.options, log)

    const r = spec.response
    if ('statusCode' in r) res.statusCode = r.statusCode
    if ('statusMessage' in r) res.statusMessage = r.statusMessage
    for (const [name, value] of r.headers) res.setHeader(name, value)
    if (r.started) {
      res.statusCode = 200
      res.write('started')
    }

    const u = spec.request.url
    if (u !== 'keep') req.url = URLS[u]
    if (spec.request.originalUrl !== undefined) req.originalUrl = spec.request.originalUrl

    const saved = process.env.NODE_ENV
    if (spec.nodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = spec.nodeEnv
    let done
    try {
      done = finalhandler(req, res, options)
    } finally {
      if (saved === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = saved
    }

    instrument(res, log)
    log.push(['returned', typeof done, done.name, done.length])
    calling = true
    try {
      const result = err.call === 'none' ? done() : done(err.value)
      log.push(['result', show(result)])
    } catch (e) {
      // the same error from both, or a difference
      log.push(['threw', e.name, e.code, e.message])
      res.destroy()
    } finally {
      calling = false
    }

    if (r.started) {
      // as an app would after calling next(): end what it started
      setImmediate(() => {
        if (!res.writableEnded && !res.destroyed) res.end('ended')
      })
    }
  }

  if (spec.request.body === 'read') {
    req.once('end', run)
    req.resume()
  } else {
    run()
  }
}

let server
let port

before(async () => {
  server = http.createServer((req, res) => handle(req, res))
  await new Promise<any>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = server.address().port
})

after(() => {
  server.closeAllConnections()
  server.close()
})

function rawRequest(spec) {
  const r = spec.request
  const body = r.body === 'none' ? '' : '.'.repeat(5000)
  const head =
    r.method +
    ' ' +
    r.path +
    ' HTTP/' +
    r.version +
    '\r\nHost: localhost\r\nConnection: close\r\n' +
    (body ? 'Content-Type: text/plain\r\nContent-Length: ' + body.length + '\r\n' : '') +
    '\r\n'
  return head + body
}

// Ours takes these off the page, where 2.1.1 threw or sent what no client
// reads (test.ts). No case here sets them, so only the calls differ.
const OURS_ONLY = new Set(['removeHeader | string:"Trailer"', 'removeHeader | string:"Transfer-Encoding"'])

async function observe(spec, finalhandler) {
  const log = []
  current = { spec, finalhandler, log, destroyed: false }
  const observed = current
  let received = await new Promise<any>((resolve) => {
    const chunks = []
    const socket = net.connect(port, '127.0.0.1', () => socket.end(rawRequest(spec)))
    socket.on('data', (chunk) => chunks.push(chunk))
    // a connection the server destroys can reset: that is observed too
    socket.on('error', (e) => chunks.push(Buffer.from('\n[client error ' + e.code + ']')))
    socket.on('close', () => resolve(Buffer.concat(chunks).toString('latin1')))
  })
  // the onerror callback runs on setImmediate
  await new Promise<any>((resolve) => setImmediate(resolve))
  await new Promise<any>((resolve) => setImmediate(resolve))
  if (observed.destroyed) received = '[destroyed]'
  current = null
  return {
    received: received.replace(/^Date: .*$/m, 'Date: -'),
    log: log.map((entry) => entry.join(' | ')).filter((entry) => !OURS_ONLY.has(entry))
  }
}

// The 6.x line writes the page while done() runs when the whole request has
// arrived (our finalhandler fork's 3.x), where 2.1.1 writes it in the
// request's 'end' event: the same calls in the same order, but before done()
// returns, so before the 'result' entry. That entry is compared apart from its
// place; test/finalhandler/early-write.ts checks when the page is written.
function placeOfResultApart(observed) {
  const i = observed.log.findIndex((entry) => entry.startsWith('result |'))
  return {
    ...observed,
    log: observed.log.filter((_, j) => j !== i),
    result: observed.log[i]
  }
}

// For an error status with no name, such as 499 or 400.5, 2.1.1's page said
// "undefined" where it had no message, and the fork's says the status
// (upstream's unreleased fix, upstream PR 170). The 6.x line names a status
// from http.STATUS_CODES, as its finalhandler does. Gives 2.1.1's observation with
// that change: the page's text and its Content-Length, in the calls and in
// what was received (a HEAD response has the length without the page).
// finalhandler 2.1.1's page with "undefined" as its message
const PAGE_UNDEFINED =
  '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>undefined</pre>\n</body>\n</html>\n'

function withStatusAsMessage(theirs) {
  const head = theirs.log.find((entry) => entry.startsWith('writeHead | number:'))
  if (!head) return theirs
  const status = head.slice('writeHead | number:'.length)
  if (http.STATUS_CODES[status]) return theirs
  const page = theirs.log.find((entry) => entry.startsWith('end | ') && entry.includes('<pre>undefined</pre>'))
  // a HEAD response's end() gets no page, so tell it by the page's length
  const sent = theirs.log.find((entry) => entry.startsWith('setHeader | string:"Content-Length" | number:'))
  const headPage = !page && sent && Number(sent.split('number:')[1]) === Buffer.byteLength(PAGE_UNDEFINED)
  if (!page && !headPage) return theirs
  const change = status.length - 'undefined'.length
  const pre = (text) => text.replace('<pre>undefined</pre>', '<pre>' + status + '</pre>')
  const log = theirs.log.map((entry) => {
    const length = /^(setHeader \| string:"Content-Length" \| number:)(\d+)$/.exec(entry)
    if (length) return length[1] + (Number(length[2]) + change)
    return entry === page ? pre(entry) : entry
  })
  const received = pre(
    theirs.received.replace(/^Content-Length: (\d+)$/m, (_line, n) => 'Content-Length: ' + (Number(n) + change))
  )
  return { ...theirs, log, received }
}

// --- the properties ----------------------------------------------------------

describe('finalhandler(req, res, options)(err)', () => {
  it('gives 2.1.1 responses, calls and onerror calls', async function () {
    this.timeout(timeout(RUNS))
    await fc.assert(
      fc.asyncProperty(caseSpec, async (spec) => {
        const ours = await observe(spec, fork)
        const theirs = await observe(spec, reference)
        assert.deepStrictEqual(placeOfResultApart(ours), placeOfResultApart(withStatusAsMessage(theirs)))
      }),
      { numRuns: RUNS, seed: SEED }
    )
  })
})

describe('module', () => {
  it('has 2.1.1 shape', () => {
    assert.strictEqual(typeof fork, 'function')
    assert.strictEqual(fork.name, reference.name)
    assert.strictEqual(fork.length, reference.length)
    assert.deepStrictEqual(Object.getOwnPropertyNames(fork), Object.getOwnPropertyNames(reference))
    const ours = fork({}, {})
    const theirs = reference({}, {})
    assert.strictEqual(ours.name, theirs.name)
    assert.strictEqual(ours.length, theirs.length)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 2.1.1', () => {
    const ours = require.resolve('../../lib/finalhandler')
    const theirs = require.resolve('finalhandler-2.1.1')
    const script = [
      "import { createRequire } from 'node:module'",
      "import { pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b), same: a.default === require(ours) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script, ours, theirs], { encoding: 'utf8' })
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.ok(!out.ours.includes('__esModule'))
    assert.strictEqual(out.same, true)
  })
})
