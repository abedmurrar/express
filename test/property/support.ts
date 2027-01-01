// Shared helpers for the property tests (test/property/) and the differential
// fuzzer. Every property runs with a fixed seed, so CI is deterministic.
//
//   PROPERTY_RUNS  runs per property (default 300)
//   PROPERTY_SEED  seed for the properties (default below)
//   FUZZ_RUNS      random apps tried by the differential fuzzer (default 300)
//   FUZZ_SEED      seed for the fuzzer
//
// A longer run, for example nightly: PROPERTY_RUNS=10000 FUZZ_RUNS=10000
// FUZZ_SEED=$RANDOM npm test. A failure prints the seed and path that
// reproduce it.

import assert from 'node:assert'
import http from 'node:http'
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import fc from 'fast-check'
import qs from 'qs'
import type { AddressInfo } from 'node:net'

const DEFAULT_SEED = 20261121

// A failure says what differed, not only which input it was
fc.configureGlobal({ includeErrorInReport: true })

function envInt(name, fallback, min) {
  const value = process.env[name]
  if (value === undefined || value === '') return fallback
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < min) {
    throw new TypeError(name + ' must be an integer of at least ' + min + ', got ' + JSON.stringify(value))
  }
  return n
}

const PROPERTY = { numRuns: envInt('PROPERTY_RUNS', 300, 1), seed: envInt('PROPERTY_SEED', DEFAULT_SEED, -(2 ** 31)) }
const FUZZ = { numRuns: envInt('FUZZ_RUNS', 300, 1), seed: envInt('FUZZ_SEED', DEFAULT_SEED, -(2 ** 31)) }

// Run an (async) property with the shared settings.
function check(property, options?) {
  return fc.assert(property, Object.assign({}, PROPERTY, options))
}

// A mocha timeout that grows with the number of runs.
function timeout(runs, perRunMs?) {
  return 5000 + runs * (perRunMs || 2)
}

// Start `app` on a free port. The client keeps one connection alive, so a
// property can send thousands of requests cheaply. Responses resolve as
// { status, headers, body } with `body` a Buffer.
function listen(app) {
  return new Promise<any>(function (resolve) {
    const server = http.createServer(app)
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
    server.listen(0, '127.0.0.1', function () {
      const port = (server.address() as AddressInfo).port
      resolve({
        request: function (opts) {
          return send(agent, port, opts)
        },
        close: function () {
          agent.destroy()
          server.closeAllConnections()
          return new Promise<any>(function (done) {
            server.close(done)
          })
        }
      })
    })
  })
}

function send(agent, port, opts) {
  return new Promise<any>(function (resolve, reject) {
    const req = http.request(
      {
        agent: agent,
        host: '127.0.0.1',
        port: port,
        method: opts.method || 'GET',
        path: opts.path || '/',
        headers: opts.headers || {}
      },
      function (res) {
        const chunks = []
        res.on('data', function (c) {
          chunks.push(c)
        })
        res.on('end', function () {
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })
        })
      }
    )
    req.on('error', reject)
    req.end(opts.body)
  })
}

// Every printable ASCII character, which is what a request target can carry
// unencoded through Node's HTTP client and parser.
const URL_CHARS = []
for (let c = 0x21; c <= 0x7e; c++) URL_CHARS.push(String.fromCharCode(c))

// Query strings: half built from qs-style keys (brackets, indexes,
// prototype names, percent-escapes), half any printable characters.
const queryPiece = fc.constantFrom(
  'a',
  'b',
  'Z',
  '0',
  '7',
  '-',
  '_',
  '.',
  '~',
  '+',
  ',',
  ':',
  '/',
  '?',
  '%20',
  '%25',
  '%26',
  '%3D',
  '%5B',
  '%5D',
  '%2E',
  '%E2%82%AC',
  '%C3',
  '%',
  '%zz',
  '__proto__',
  'constructor',
  'toString',
  'hasOwnProperty'
)
const queryWord = fc.array(queryPiece, { maxLength: 4 }).map(function (parts) {
  return parts.join('')
})
const queryBracket = fc.oneof(
  fc.constantFrom('[]', '[0]', '[1]', '[21]', '[__proto__]', '[constructor]', '[', ']', '.x'),
  queryWord.map(function (w) {
    return '[' + w + ']'
  })
)
const queryKey = fc.tuple(queryWord, fc.array(queryBracket, { maxLength: 3 })).map(function (t) {
  return t[0] + t[1].join('')
})
const queryPair = fc.oneof(
  queryKey,
  fc.tuple(queryKey, queryWord).map(function (t) {
    return t[0] + '=' + t[1]
  }),
  fc.tuple(queryKey, queryWord, queryWord).map(function (t) {
    return t[0] + '=' + t[1] + '=' + t[2]
  })
)
const structuredQuery = fc.array(queryPair, { maxLength: 8 }).map(function (pairs) {
  return pairs.join('&')
})
// "#" starts the fragment, which is not part of the query (see the fragment
// property in query.js).
const QUERY_CHARS = URL_CHARS.filter(function (ch) {
  return ch !== '#'
})
const rawQuery = fc.string({ unit: fc.constantFrom.apply(fc, QUERY_CHARS), maxLength: 40 })
const queryString = fc.oneof(structuredQuery, rawQuery)

// Whether qs 6.17.2, whose results the fork gives, parses `str` differently from
// qs 6.17.1, the version the Express 5.3.0 baseline pins. A part with an encoded
// bracket after its first "=" splits at that "=" in 6.17.2 ("a=%5D=" is
// { a: ']=' }, not { 'a=]': '' }), and an empty value is kept when a key is
// there twice, once in brackets ("[a]&a" is { a: ['', ''] }, not { a: '' }).
// Comparisons with the baseline skip these; those with qs 6.17.2 cover them.
const qs1 = createRequire(require.resolve('express-baseline/package.json'))('qs')

function qsChanged(str: string): boolean {
  const options = { allowPrototypes: true }
  return !isDeepStrictEqual(qs1.parse(str, options), qs.parse(str, options))
}

/**
 * Add a line to what a test has seen, up to a number that only a request that never ends comes to.
 * A planted mistake can make one, and its lines fill the memory, or the message of the failed
 * comparison does.
 */
function addLine(lines: unknown[], line: unknown): void {
  assert.ok(lines.length < 1000, 'the request runs in circles')
  lines.push(line)
}

export { addLine, check, timeout, listen, PROPERTY, FUZZ, URL_CHARS, QUERY_CHARS, queryString, qsChanged }
