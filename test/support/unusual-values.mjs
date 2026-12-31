// Calls each request, response and app method, body parser and static option of
// one Express with unusual values, over a real server, and sends what came of
// each call to the parent: the response, and the errors logged or not caught.
// A child process, since some of the calls end an app that catches nothing.
// Run by test/differential/unusual-values.ts: node unusual-values.mjs <Express>

import { Buffer } from 'node:buffer'
import http from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url))

// for the times in cookies
Date.now = () => 1e12
process.noDeprecation = true
process.env.NO_DEPRECATION = 'express'

const express = createRequire(import.meta.url)(process.argv[2])

const VALUES = {
  undefined: () => undefined,
  null: () => null,
  empty: () => '',
  space: () => ' ',
  text: () => 'text',
  html: () => 'html',
  '.html': () => '.html',
  'text/html': () => 'text/html',
  'a/b;charset=x': () => 'a/b; charset=x',
  'utf-8': () => 'utf-8',
  gzip: () => 'gzip',
  en: () => 'en',
  '*': () => '*',
  '/p': () => '/p',
  'http://h/ü?q=1': () => 'http://h/ü?q=1',
  'x@y,z': () => 'x@y,z',
  'x y"%': () => 'x y"%',
  é: () => 'é',
  '☃': () => '☃',
  'a\\nb': () => 'a\nb',
  0: () => 0,
  1: () => 1,
  '-1': () => -1,
  1.5: () => 1.5,
  NaN: () => NaN,
  Infinity: () => Infinity,
  200: () => 200,
  204: () => 204,
  304: () => 304,
  404: () => 404,
  999: () => 999,
  1000: () => 1000,
  "'200'": () => '200',
  true: () => true,
  false: () => false,
  '{}': () => ({}),
  '{a:1}': () => ({ a: 1 }),
  '{a:undefined}': () => ({ a: undefined }),
  '[]': () => [],
  "['a','b']": () => ['a', 'b'],
  "['html','json']": () => ['html', 'json'],
  '[1]': () => [1],
  '[null]': () => [null],
  "String('html')": () => new String('html'),
  "String('text/html')": () => new String('text/html'),
  'Number(5)': () => new Number(5),
  Date: () => new Date(0),
  InvalidDate: () => new Date(NaN),
  Symbol: () => Symbol('s'),
  '10n': () => 10n,
  function: () =>
    function f(...args) {
      // as a middleware or a callback: go on, so that the request is answered
      if (typeof args.at(-1) === 'function') args.at(-1)()
      return 'r'
    },
  Buffer: () => Buffer.from('buf'),
  Uint8Array: () => new Uint8Array([65, 66]),
  Map: () => new Map([['k', 'v']]),
  nullproto: () => Object.assign(Object.create(null), { k: 'v' }),
  URL: () => new URL('http://u/v'),
  Error: () => new Error('e'),
  RegExp: () => /re/,
  Promise: () => Promise.resolve('p')
}

const show = (v, d = 0) => {
  if (typeof v === 'string') return JSON.stringify(v)
  if (typeof v === 'function') return '[fn]'
  if (typeof v === 'symbol' || typeof v === 'bigint') return String(v)
  if (v === null || typeof v !== 'object') return Object.is(v, -0) ? '-0' : String(v)
  if (v instanceof Error) return `${v.name}: ${v.message} [${v.code || ''} ${v.status || ''}]`
  if (d > 3) return '…'
  if (Array.isArray(v)) {
    const extra = Object.keys(v)
      .filter((k) => !/^\d+$/.test(k))
      .map((k) => k + ':' + show(v[k], d + 1))
    return '[' + Array.from(v, (x) => show(x, d + 1)).join() + (extra.length ? ' ' + extra : '') + ']'
  }
  const p = Object.getPrototypeOf(v)
  return (
    (p === null ? 'null-proto' : p === Object.prototype ? '' : p.constructor.name) +
    '{' +
    Object.keys(v)
      .slice(0, 8)
      .map((k) => k + ':' + show(v[k], d + 1))
      .join() +
    '}'
  )
}

const end = (r) => {
  if (!r.headersSent) r.end('|end')
}

// One app for all: name -> (req, res, value, next)
const RESPONSES = {}
for (const m of ['send', 'json', 'jsonp', 'sendStatus', 'redirect', 'sendFile', 'download', 'render'])
  RESPONSES['res.' + m] = (q, r, v) => {
    r[m](v)
  }
for (const m of [
  'status',
  'type',
  'contentType',
  'location',
  'vary',
  'links',
  'attachment',
  'set',
  'header',
  'clearCookie'
])
  RESPONSES[`res.${m}()`] = (q, r, v) => {
    r[m](v)
    r.end()
  }
RESPONSES['res.type then send'] = (q, r, v) => {
  r.type(v)
  r.send('body')
}
RESPONSES["res.set('X-A', v)"] = (q, r, v) => {
  r.set('X-A', v)
  r.end()
}
RESPONSES["res.set('Content-Type', v).send"] = (q, r, v) => {
  r.set('Content-Type', v)
  r.send('body')
}
RESPONSES["res.set({'X-A': v})"] = (q, r, v) => {
  r.set({ 'X-A': v })
  r.end()
}
RESPONSES["res.append('X-A', v)"] = (q, r, v) => {
  r.set('X-A', 'first')
  r.append('X-A', v)
  r.end()
}
RESPONSES["res.append(v, 'x')"] = (q, r, v) => {
  r.append(v, 'x')
  r.end()
}
RESPONSES['res.get'] = (q, r, v) => {
  r.set('Html', 'yes')
  r.end(show(r.get(v)))
}
RESPONSES["res.cookie('n', v)"] = (q, r, v) => {
  r.cookie('n', v)
  r.end()
}
RESPONSES["res.cookie(v, 'x')"] = (q, r, v) => {
  r.cookie(v, 'x')
  r.end()
}
RESPONSES["res.cookie('n','x',v)"] = (q, r, v) => {
  r.cookie('n', 'x', v)
  r.end()
}
for (const o of [
  'maxAge',
  'expires',
  'domain',
  'path',
  'sameSite',
  'priority',
  'httpOnly',
  'secure',
  'partitioned',
  'encode',
  'signed'
])
  RESPONSES[`res.cookie {${o}}`] = (q, r, v) => {
    r.cookie('n', 'x', { [o]: v })
    r.end()
  }
RESPONSES['res.clearCookie {path}'] = (q, r, v) => {
  r.clearCookie('n', { path: v })
  r.end()
}
RESPONSES['res.redirect(v, url)'] = (q, r, v) => r.redirect(v, '/to')
RESPONSES['res.redirect(301, v)'] = (q, r, v) => r.redirect(301, v)
RESPONSES['res.status(v).json'] = (q, r, v) => r.status(v).json({ a: 1 })
RESPONSES['res.status(v).send'] = (q, r, v) => r.status(v).send('body')
RESPONSES['res.format key'] = (q, r, v) =>
  r.format({ [typeof v === 'symbol' ? 'sym' : String(v)]: () => r.send('m'), default: () => r.send('d') })
RESPONSES['res.format value'] = (q, r, v) => {
  r.format({ html: v })
  end(r)
}
RESPONSES['res.format()'] = (q, r, v) => {
  r.format(v)
  end(r)
}
RESPONSES['res.links {next}'] = (q, r, v) => {
  r.links({ next: v })
  r.end()
}
RESPONSES['res.sendFile {root}'] = (q, r, v) => r.sendFile('name.txt', { root: v })
for (const o of ['maxAge', 'dotfiles', 'headers', 'etag', 'lastModified', 'cacheControl', 'immutable', 'acceptRanges'])
  RESPONSES[`res.sendFile {${o}}`] = (q, r, v) => r.sendFile('name.txt', { root: FIXTURES, [o]: v })
RESPONSES['res.download name'] = (q, r, v) => r.download(path.join(FIXTURES, 'name.txt'), v)
RESPONSES['next(v)'] = (q, r, v, n) => n(v)
RESPONSES['throw v'] = (q, r, v) => {
  throw v
}
RESPONSES['return rejected v'] = (q, r, v) => Promise.reject(v)
RESPONSES['next({status: v})'] = (q, r, v, n) => n(Object.assign(new Error('m'), { status: v }))
RESPONSES['next({statusCode: v})'] = (q, r, v, n) => n(Object.assign(new Error('m'), { statusCode: v }))
RESPONSES['next({headers: v})'] = (q, r, v, n) => n(Object.assign(new Error('m'), { status: 400, headers: v }))
RESPONSES["next({headers: {'X-A': v}})"] = (q, r, v, n) =>
  n(Object.assign(new Error('m'), { status: 400, headers: { 'X-A': v } }))
for (const m of ['get', 'header', 'accepts', 'acceptsCharsets', 'acceptsEncodings', 'acceptsLanguages', 'is', 'range'])
  RESPONSES[`req.${m}`] = (q, r, v) => r.end(show(q[m](v)))

// A new app for each: name -> (app, value)
const APPS = {}
for (const s of [
  'etag',
  'query parser',
  'trust proxy',
  'env',
  'json spaces',
  'json replacer',
  'json escape',
  'subdomain offset',
  'jsonp callback name',
  'case sensitive routing',
  'strict routing',
  'x-powered-by',
  'any other'
])
  APPS[`app.set('${s}', v)`] = (a, v) => {
    a.set(s, v)
    a.get('/', (q, r) =>
      r.json({ html: '<&>', get: show(a.get(s)), q: show(q.query), sub: q.subdomains, ip: q.ip, proto: q.protocol })
    )
  }
APPS['app.use(v)'] = (a, v) => {
  a.use(v)
  a.use((q, r) => r.end('after'))
}
APPS['app.use(v, fn)'] = (a, v) => {
  a.use(v, (q, r) => r.end('hit ' + q.baseUrl))
}
APPS['app.get(v, fn)'] = (a, v) => {
  a.get(v, (q, r) => r.end('hit'))
}
APPS["app.get('/', v)"] = (a, v) => {
  a.get('/', v)
  a.use((q, r) => r.end('after'))
}
APPS['app.route(v)'] = (a, v) => {
  a.route(v).get((q, r) => r.end('hit'))
}
APPS['app.param(v, fn)'] = (a, v) => {
  a.param(v, (q, r, n) => n())
  a.get('/', (q, r) => r.end('ok'))
}
APPS["app.param('id', v)"] = (a, v) => {
  a.param('id', v)
  a.get('/', (q, r) => r.end('ok'))
}
APPS['app.engine(v, fn)'] = (a, v) => {
  a.engine(v, () => {})
  a.get('/', (q, r) => r.end(show(Object.keys(a.engines))))
}
APPS["app.engine('x', v)"] = (a, v) => {
  a.engine('x', v)
  a.get('/', (q, r) => r.end('ok'))
}
for (const o of ['caseSensitive', 'mergeParams', 'strict'])
  APPS[`Router({${o}: v})`] = (a, v) => {
    const r = express.Router({ [o]: v })
    r.get('/P', (q, s) => s.end('hit'))
    a.use(r)
    a.use((q, s) => s.end('after'))
  }
APPS['Router(v)'] = (a, v) => {
  a.use(express.Router(v))
  a.use((q, r) => r.end('after'))
}
for (const [m, os] of Object.entries({
  json: ['limit', 'strict', 'type', 'inflate', 'verify', 'reviver'],
  urlencoded: [
    'limit',
    'extended',
    'type',
    'parameterLimit',
    'depth',
    'charsetSentinel',
    'defaultCharset',
    'interpretNumericEntities'
  ],
  text: ['limit', 'type', 'defaultCharset'],
  raw: ['limit', 'type']
})) {
  APPS[`express.${m}(v)`] = (a, v) => {
    a.use(express[m](v))
    a.post('/', (q, r) => r.end(show(q.body)))
  }
  for (const o of os)
    APPS[`express.${m}({${o}: v})`] = (a, v) => {
      a.use(express[m]({ [o]: v }))
      a.post('/', (q, r) => r.end(show(q.body)))
    }
}
APPS['express.static(v)'] = (a, v) => {
  a.use(express.static(v))
  a.use((q, r) => r.end('after'))
}
for (const o of [
  'dotfiles',
  'etag',
  'extensions',
  'fallthrough',
  'immutable',
  'index',
  'lastModified',
  'maxAge',
  'redirect',
  'setHeaders',
  'acceptRanges',
  'cacheControl'
])
  APPS[`express.static({${o}: v})`] = (a, v) => {
    a.use(express.static(FIXTURES, { [o]: v }))
    a.use((q, r) => r.end('after'))
  }

// --- running them ------------------------------------------------------------

let handler
let errors = []
process.on('uncaughtException', (err) => errors.push('uncaught ' + show(err)))
process.on('unhandledRejection', (err) => errors.push('unhandled ' + show(err)))
console.error = (err) => errors.push('logged ' + show(err))

const server = http.createServer((req, res) => handler(req, res))

const HEADERS = {
  accept: 'text/html, application/json;q=0.5',
  'accept-encoding': 'gzip',
  'accept-language': 'en',
  host: 'a.b.example.com',
  'x-forwarded-for': '1.2.3.4',
  'x-forwarded-proto': 'https'
}
// what depends on the time or on the connection
const LEFT_OUT = new Set(['date', 'connection', 'keep-alive'])

function answer(request) {
  const { method = 'GET', url = '/', headers, body } = request
  return new Promise((resolve) => {
    const options = {
      // the address the server listens on, not "localhost", http.request's default:
      // thousands of connections, and Node would look each one up
      host: '127.0.0.1',
      port: server.address().port,
      agent: false,
      method,
      path: url,
      headers: { ...HEADERS, ...headers }
    }
    const req = http.request(options, (res) => {
      let text = ''
      res.setEncoding('latin1')
      res.on('data', (chunk) => (text += chunk))
      res.on('error', () => done('cut ' + text))
      res.on('end', () => {
        const fields = Object.entries(res.headers).filter(([name]) => !LEFT_OUT.has(name))
        done(`${res.statusCode} ${res.statusMessage} ${JSON.stringify(fields.sort())} ${text}`)
      })
    })
    req.on('error', (err) => {
      // Windows keeps a port for a while after its connection ends, and has 16,384 of
      // them. After thousands of connections, one may get a port that is still kept, or
      // find no port or buffer left: nothing was sent, so ask again
      if (err.syscall === 'connect' && (err.code === 'EADDRINUSE' || err.code === 'ENOBUFS')) {
        clearInterval(poll)
        setTimeout(() => resolve(answer(request)), 100)
      } else {
        done('socket ' + err.code)
      }
    })
    req.end(body)
    // nothing more comes after an error that nothing caught, but what was sent
    const started = performance.now()
    const poll = setInterval(() => {
      const waited = performance.now() - started
      if (waited > 5000 || (waited > 100 && errors.some((e) => e.startsWith('un')))) done('no answer')
    }, 50)
    function done(result) {
      clearInterval(poll)
      req.destroy()
      setImmediate(resolve, result)
    }
  })
}

const results = {}

async function record(name, request) {
  errors = []
  const response = await answer(request)
  results[name] = [response, ...errors].join(' || ')
}

const BODIES = {
  json: ['application/json', '{"a":[1]}'],
  urlencoded: ['application/x-www-form-urlencoded', 'a=1&a=2&b[c]=3'],
  text: ['text/plain', 'txt'],
  raw: ['application/octet-stream', 'raw']
}

function post([type, body]) {
  return { method: 'POST', headers: { 'content-type': type }, body }
}

function requestTo(name) {
  if (name === 'req.is') return post(['text/html', 'x'])
  if (name === 'req.range') return { headers: { range: 'bytes=0-4' } }
  if (name.startsWith('express.static')) return { url: '/name.txt' }
  const parser = /^express\.(\w+)/.exec(name)
  if (parser) return post(BODIES[parser[1]])
  if (name.startsWith('Router({')) return { url: '/p/' }
  return name in APPS ? { url: '/?a[b]=1&cb=f&callback=g' } : {}
}

server.listen(0, '127.0.0.1', async () => {
  const app = express()
  let current
  app.all('/', (req, res, next) => current(req, res, next))
  for (const [name, call] of Object.entries(RESPONSES)) {
    for (const [label, make] of Object.entries(VALUES)) {
      const value = make()
      handler = app
      current = (req, res, next) => call(req, res, value, next)
      await record(`${name} | ${label}`, requestTo(name))
    }
  }
  for (const [name, setup] of Object.entries(APPS)) {
    for (const [label, make] of Object.entries(VALUES)) {
      const own = express()
      try {
        setup(own, make())
      } catch (err) {
        results[`${name} | ${label}`] = 'throws ' + show(err)
        continue
      }
      handler = own
      await record(`${name} | ${label}`, requestTo(name))
    }
  }
  process.send(results, () => process.exit())
})
