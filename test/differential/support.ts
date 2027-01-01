// Shared helpers for the differential checks (test/differential,
// test/ecosystem and test/property/differential-fuzz.js): start the same app on two Express copies, send the same
// requests to both, and collect comparable responses.

import http from 'node:http'
import { Buffer } from 'node:buffer'
import qs from 'qs'
import proxyaddr from 'proxy-addr'
import { stringifySetCookie } from 'cookie-2.0.2'
import { sign } from 'cookie-signature-1.2.2'
import baseline from 'express-baseline'

// "Routes match with path-to-regexp 9": the baseline's router gets 9.0.1
import '../support/upstream-path-to-regexp'

// The 6.x line changes some of Express 5.3.0's behaviour on purpose
// (MIGRATING-6.md). An app made from the baseline gets each of those changes
// the way an app on 5.3.0 would get it, so everything else still compares
// byte for byte. Each line names its MIGRATING-6.md section.
function asOnSixX(app) {
  // "X-Powered-By is no longer sent"
  app.disable('x-powered-by')

  forwardedGettersOnSixX(app.request)

  keptQueryOnSixX(app.request)

  // "Cookies are written as cookie 2.0.2 writes them"
  app.response.cookie = cookieOnSixX

  // "ETags only where a 304 can follow"
  app.response.send = sendOnSixX

  app.response.redirect = redirectOnSixX

  // a sub-app has those of the app around it, which can have replaced them
  app.on('mount', function () {
    for (const [name, own] of Object.entries({ cookie: cookieOnSixX, send: sendOnSixX, redirect: redirectOnSixX })) {
      if (Object.hasOwn(app.response, name) && app.response[name] === own) delete app.response[name]
    }
  })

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

// 5.3.0's res.cookie, with cookie 2.0.2's serializer (taking 0.7.2's
// arguments) and a null maxAge left out, as 6.x does
function cookieOnSixX(name, value, options) {
  const opts = { ...options }
  const secret = this.req.secret
  const signed = opts.signed
  if (signed && !secret) {
    throw new Error('cookieParser("secret") required for signed cookies')
  }
  let val = typeof value === 'object' ? 'j:' + JSON.stringify(value) : String(value)
  if (signed) {
    val = 's:' + sign(val, secret)
  }
  if (opts.maxAge != null) {
    const maxAge = opts.maxAge - 0
    if (!isNaN(maxAge)) {
      opts.expires = new Date(Date.now() + maxAge)
      opts.maxAge = Math.floor(maxAge / 1000)
    }
  } else {
    delete opts.maxAge
  }
  if (opts.path == null) {
    opts.path = '/'
  }
  this.append('Set-Cookie', stringifySetCookie({ ...opts, name: name, value: String(val) }, { encode: opts.encode }))
  return this
}

// 5.3.0's res.send, without an ETag for an answer that can't become a 304
// (test/fork-res-send-etag-304.ts takes from 5.3.0 which those are). An ETag
// function that makes none, in place of the setting turned off: "A replaced
// res.end always gets a Buffer", and 5.3.0 gives it one only for a body it hashes
const noETag = () => undefined

function sendOnSixX() {
  const settings = this.app.settings
  const status = this.statusCode
  if (
    typeof this.app.get('etag fn') === 'function' &&
    ['GET', 'HEAD', 'QUERY'].includes(this.req.method) &&
    ((status >= 200 && status < 300) || status === 304)
  ) {
    return baseline.response.send.apply(this, arguments)
  }
  // a sub-app reads the setting from its parent's settings
  const own = Object.getOwnPropertyDescriptor(settings, 'etag fn')
  settings['etag fn'] = noETag
  try {
    return baseline.response.send.apply(this, arguments)
  } finally {
    if (own) Object.defineProperty(settings, 'etag fn', own)
    else delete settings['etag fn']
  }
}

// "res.redirect throws on a bad url or status"
function redirectOnSixX(...args) {
  const [status, url] = args.length === 2 ? args : [302, args[0]]
  if (!url) throw new TypeError('url argument is required to res.redirect')
  if (typeof url !== 'string') throw new TypeError('res.redirect: url must be a string')
  if (typeof status !== 'number') throw new TypeError('res.redirect: status must be a number')
  return baseline.response.redirect.apply(this, args)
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

// "req.query is kept for the request", until the query string or the parser changes
function keptQueryOnSixX(request) {
  const { get } = Object.getOwnPropertyDescriptor(baseline.request, 'query')!
  const kept = new WeakMap()
  Object.defineProperty(request, 'query', {
    configurable: true,
    enumerable: true,
    get: function query() {
      const parser = this.app.get('query parser fn')
      const from = this.url.indexOf('?')
      const text = from === -1 ? '' : this.url.slice(from)
      const last = kept.get(this)
      if (last && last.parser === parser && last.text === text) return last.value
      const value = get!.call(this)
      kept.set(this, { parser, text, value })
      return value
    }
  })
}

function parseExtendedOnSixX(str) {
  return qs.parse(str, { allowPrototypes: true, arrayLimit: 1000 })
}

// The baseline module as 6.x behaves: every app it makes, sub-apps a
// scenario makes included, gets asOnSixX(). Its other exports are the
// baseline's own.
const baselineOnSixX = Object.assign(
  function createApplication() {
    const app = baseline()
    asOnSixX(app)
    return app
  },
  baseline,
  { json: jsonOnSixX }
)

// "JSON bodies with __proto__ or constructor.prototype get a 400": 5.3.0's
// express.json with a reviver that throws, at the same keys, the SyntaxError
// secure-json-parse throws, which body-parser turns into the same 400
// (entity.parse.failed). A reviver of the app's own runs first.
function jsonOnSixX(options) {
  const reviver = options && options.reviver
  return baseline.json({
    ...options,
    reviver: function (key, value) {
      const v = typeof reviver === 'function' ? reviver.call(this, key, value) : value
      if (
        key === '__proto__' ||
        (key === 'constructor' && v !== null && typeof v === 'object' && Object.hasOwn(v, 'prototype'))
      ) {
        throw new SyntaxError('Object contains forbidden prototype property')
      }
      return v
    }
  })
}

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
function serve(express, setup, listen?) {
  const ex = onSixX(express)
  const app = ex()
  setup(app, ex)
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

export { onSixX, loggedOnSixX, serve, request, close, sequence, normaliseBody, useFixedClock }
