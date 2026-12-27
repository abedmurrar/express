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

import http from 'node:http'
import { Buffer } from 'node:buffer'
import fc from 'fast-check'
import type { AddressInfo } from 'node:net'

const DEFAULT_SEED = 20261121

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

// Whether qs 6.17.2 parses `str` differently from qs 6.17.1, the version the
// Express 5.3.0 baseline pins: a "&"-separated part with "%5B" or "%5D" after
// its first "=" now splits at that "=" ("a=%5D=" is { a: ']=' }, where 6.17.1
// gave { 'a=]': '' }; qs's "split on the first `=` when encoded brackets come
// after it"). Some such parts parse the same in both; comparisons with the
// baseline skip them all, and the comparisons with qs 6.17.2 still cover them.
function qsSplitChanged(str: string): boolean {
  return str.split('&').some(function (part) {
    const eq = part.indexOf('=')
    return eq !== -1 && /%5[bd]/i.test(part.slice(eq + 1))
  })
}

export { check, timeout, listen, PROPERTY, FUZZ, URL_CHARS, QUERY_CHARS, queryString, qsSplitChanged }
