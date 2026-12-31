// Shared helpers for the differential checks (test/differential,
// test/ecosystem and test/property/differential-fuzz.js): start the same app on two Express copies, send the same
// requests to both, and collect comparable responses.

import http from 'node:http'
import { Buffer } from 'node:buffer'

// Headers whose value depends on the moment, not on Express.
const VOLATILE = new Set(['date'])

// `listen` true starts the app with app.listen() instead of
// http.createServer(app); the fork skips the prototype swap there.
function serve(express, setup, listen?) {
  const app = express()
  setup(app, express)
  return new Promise<any>(function (resolve) {
    const server = (listen ? app : http.createServer(app)).listen(0, '127.0.0.1', function () {
      resolve(server)
    })
  })
}

// Development error pages print a stack trace with file paths and line
// numbers, which always differ between the two copies. Keep only the first
// line (the message).
function normaliseBody(text) {
  return text.replace(/<pre>([^\n<]*)[\s\S]*?<\/pre>/g, '<pre>$1</pre>')
}

// Send one request. `normalise(name, value)` may rewrite a header value that
// legitimately differs between runs (a random session id, a timestamp).
function request(server, req, normalise?) {
  return new Promise<any>(function (resolve) {
    const headers = Object.assign({ host: 'localhost', connection: 'close' }, req.headers)
    const body = req.body === undefined ? null : Buffer.from(req.body)
    if (body) headers['content-length'] = String(body.length)
    const r = http.request(
      { port: server.address().port, host: '127.0.0.1', method: req.method, path: req.path, headers: headers },
      function (res) {
        const chunks = []
        res.on('data', function (c) {
          chunks.push(c)
        })
        // An answer shorter than its Content-Length ends with an error. What came of
        // the body then depends on the moment, so it isn't part of the result.
        res.on('error', function (err: NodeJS.ErrnoException) {
          resolve({ status: res.statusCode, headers: Object.keys(res.headers), error: err.code })
        })
        res.on('end', function () {
          let pairs = []
          for (let i = 0; i < res.rawHeaders.length; i += 2) {
            const name = res.rawHeaders[i].toLowerCase()
            if (VOLATILE.has(name)) continue
            const value = normalise ? normalise(name, res.rawHeaders[i + 1]) : res.rawHeaders[i + 1]
            pairs.push(name + ': ' + value)
          }
          const raw = Buffer.concat(chunks).toString('latin1')
          const text = normaliseBody(raw)
          // A HEAD error page has no body to normalise, but its length still
          // counts the stack trace.
          const headErrorPage =
            req.method === 'HEAD' &&
            res.statusCode >= 400 &&
            res.headers['content-security-policy'] === "default-src 'none'"
          if (text !== raw || headErrorPage) {
            // the length header counts the stripped stack trace
            pairs = pairs.map(function (h) {
              return h.startsWith('content-length: ') ? 'content-length: <normalised>' : h
            })
          }
          resolve({ status: res.statusCode, headers: pairs, body: text, rawHeaders: res.headers })
        })
      }
    )
    r.on('error', function (err: NodeJS.ErrnoException) {
      // After thousands of connections, Windows may have no port or buffer left for
      // the next one until it lets go of old ones: nothing was sent, so ask again
      if (err.syscall === 'connect' && (err.code === 'ENOBUFS' || err.code === 'EADDRINUSE')) {
        setTimeout(() => resolve(request(server, req, normalise)), 100)
        return
      }
      resolve({ error: err.code || err.message })
    })
    if (body) r.write(body)
    r.end()
  })
}

function close(server) {
  return new Promise<any>(function (resolve) {
    server.close(resolve)
  })
}

// Run a list of requests against one server in order. A request may be a
// function of the previous response (to carry a cookie forward).
async function sequence(server, steps, normalise?) {
  const results = []
  let previous
  for (const step of steps) {
    const req = typeof step === 'function' ? step(previous) : step
    previous = await request(server, req, normalise)
    results.push(previous)
  }
  return results.map(function (r) {
    const copy = Object.assign({}, r)
    delete copy.rawHeaders
    return copy
  })
}

// Both implementations must see the same clock: res.cookie's `maxAge` sets
// Expires from Date.now(), and two requests a few milliseconds apart can fall
// on either side of a second. Call in a describe block; every test in it runs
// with Date.now() fixed.
const FIXED_NOW = Date.UTC(2026, 0, 1, 12, 0, 0)

function useFixedClock() {
  const realNow = Date.now
  beforeEach(function () {
    Date.now = function now() {
      return FIXED_NOW
    }
  })
  afterEach(function () {
    Date.now = realNow
  })
}

export { serve, request, close, sequence, normaliseBody, useFixedClock }
