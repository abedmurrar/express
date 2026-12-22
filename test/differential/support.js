'use strict'

// Shared helpers for the differential checks (test/differential,
// test/ecosystem and test/property/differential-fuzz.js): start the same app on two Express copies, send the same
// requests to both, and collect comparable responses.

const http = require('node:http')
const { Buffer } = require('node:buffer')
const qs = require('qs')
const proxyaddr = require('proxy-addr')
const { etag: etag2 } = require('etag-2.0.0')
const baseline = require('express-baseline')

// The 6.x line changes some of Express 5.3.0's behaviour on purpose
// (MIGRATING-6.md). An app made from the baseline gets each of those changes
// the way an app on 5.3.0 would get it, so everything else still compares
// byte for byte. Each line names its MIGRATING-6.md section.
function asOnSixX(app) {
  // "X-Powered-By is no longer sent"
  app.disable('x-powered-by')

  forwardedGettersOnSixX(app.request)

  // "ETags use etag 2.0.0's format": res.send's tags come from etag 2.0.0
  // itself, and the file tags that send sets are rewritten from 1.8.1's
  // format, which holds the same size and time
  etagsOnSixX(app)

  // "Repeated query keys stay arrays": the extended parser passes qs
  // arrayLimit 1000 where 5.3.0 passed nothing (qs's default is 20).
  // "trust proxy no longer takes a hop count": app.set stores the value,
  // then throws, and the trust function stays as it was. Written out here,
  // not taken from src.
  const set = app.set
  app.set = function (setting, val) {
    if (arguments.length === 2 && setting === 'trust proxy' && typeof val === 'number') {
      this.settings[setting] = val
      const err = new TypeError(
        "app.set('trust proxy', " + val + '): a hop count is not supported; list the proxy addresses or subnets instead'
      )
      err.code = 'EXPRESS_ERR_TRUST_PROXY_HOP_COUNT'
      throw err
    }
    const result = set.apply(this, arguments)
    if (arguments.length === 2 && setting === 'query parser' && val === 'extended') {
      set.call(this, 'query parser fn', parseExtendedOnSixX)
    }
    if (arguments.length === 2 && setting === 'etag') {
      setETagOnSixX(this, set)
    }
    return result
  }
}

// "X-Forwarded-Proto and X-Forwarded-Host come from the trusted hop": 5.3.0's
// req.protocol and req.host, with the value of a comma-separated header taken
// as many from the right as there are trusted proxies (counted as req.ip
// counts them), or the first when there are fewer values.
function forwardedOnSixX(req, trust, header) {
  const values = header.split(',')
  const proxies = Math.max(1, proxyaddr.all(req, trust).length - 1)
  return values[Math.max(0, values.length - proxies)].trim()
}

function etagOnSixX(weak) {
  return function generateETag(body, encoding) {
    return etag2(Buffer.isBuffer(body) ? body : Buffer.from(body, encoding), { weak: weak })
  }
}

// the "etag" setting's compiled function, as 5.3.0's compileETag maps the
// value, with etag 2.0.0's tags; a function or false is left as it is
function setETagOnSixX(app, set) {
  const val = app.settings.etag
  if (val === true || val === 'weak') set.call(app, 'etag fn', etagOnSixX(true))
  else if (val === 'strong') set.call(app, 'etag fn', etagOnSixX(false))
}

// 1.8.1's tag for file stats: the size and the time in hex, with "-"
const STAT_TAG_1_8_1 = /^(W\/)?"([0-9a-f]+)-([0-9a-f]+)"$/

function etagsOnSixX(app) {
  setETagOnSixX(app, app.set)
  const setHeader = app.response.setHeader
  app.response.setHeader = function (name, value) {
    const m = typeof value === 'string' && name.toLowerCase() === 'etag' && STAT_TAG_1_8_1.exec(value)
    if (m) {
      value = (m[1] || '') + '"' + parseInt(m[2], 16).toString(32) + '~' + parseInt(m[3], 16).toString(32) + '"'
    }
    return setHeader.call(this, name, value)
  }
}

function forwardedGettersOnSixX(request) {
  Object.defineProperty(request, 'protocol', {
    configurable: true,
    enumerable: true,
    get: function protocol() {
      const proto = this.socket.encrypted ? 'https' : 'http'
      const trust = this.app.get('trust proxy fn')
      if (!trust(this.socket.remoteAddress, 0)) return proto
      const header = this.get('X-Forwarded-Proto') || proto
      return header.indexOf(',') !== -1 ? forwardedOnSixX(this, trust, header) : header.trim()
    }
  })
  Object.defineProperty(request, 'host', {
    configurable: true,
    enumerable: true,
    get: function host() {
      const trust = this.app.get('trust proxy fn')
      let val = this.get('X-Forwarded-Host')
      if (!val || !trust(this.socket.remoteAddress, 0)) {
        val = this.get('Host')
      } else if (val.indexOf(',') !== -1) {
        val = forwardedOnSixX(this, trust, val)
      }
      return val || undefined
    }
  })
}

function parseExtendedOnSixX(str) {
  return qs.parse(str, { allowPrototypes: true, arrayLimit: 1000 })
}

// The baseline module as 6.x behaves: every app it makes, sub-apps a
// scenario makes included, gets asOnSixX(). Its other exports are the
// baseline's own.
const baselineOnSixX = Object.assign(function createApplication() {
  const app = baseline()
  asOnSixX(app)
  return app
}, baseline)

// The Express module a harness uses on either side: ours as it is, the
// baseline as 6.x behaves.
function onSixX(express) {
  return express === baseline ? baselineOnSixX : express
}

// Whether 6.x's default error log prints `err`, for a harness that compares
// what the baseline logs: "The default error log skips 4xx errors". 5.3.0
// logs every error outside the test env; 6.x leaves out one whose own status
// is 4xx, read as finalhandler reads it (`status`, then `statusCode`, each
// only as a number from 400 to 599). Written out here, not taken from src, so
// the check doesn't share the code it checks.
function loggedOnSixX(err) {
  if (err === null || (typeof err !== 'object' && typeof err !== 'function')) return true
  const valid = (code) => typeof code === 'number' && code >= 400 && code < 600
  const code = valid(err.status) ? err.status : valid(err.statusCode) ? err.statusCode : 500
  return code >= 500
}

// Headers whose value depends on the moment, not on Express.
const VOLATILE = new Set(['date'])

// `listen` true starts the app with app.listen() instead of
// http.createServer(app); the fork skips the prototype swap there.
function serve(express, setup, listen) {
  const ex = onSixX(express)
  const app = ex()
  setup(app, ex)
  return new Promise(function (resolve) {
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
function request(server, req, normalise) {
  return new Promise(function (resolve) {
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
    r.on('error', function (err) {
      resolve({ error: err.code || err.message })
    })
    if (body) r.write(body)
    r.end()
  })
}

function close(server) {
  return new Promise(function (resolve) {
    server.close(resolve)
  })
}

// Run a list of requests against one server in order. A request may be a
// function of the previous response (to carry a cookie forward).
async function sequence(server, steps, normalise) {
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

module.exports = {
  onSixX: onSixX,
  loggedOnSixX: loggedOnSixX,
  serve: serve,
  request: request,
  close: close,
  sequence: sequence,
  normaliseBody: normaliseBody,
  useFixedClock: useFixedClock
}
