// Differential fuzzing against Express 5.3.0: random route tables (string
// paths with parameters, optional parts and splats, some RegExps, routers
// mounted in routers, short and long tables), random request paths and query strings, random Host and
// X-Forwarded-* headers, and random settings including "trust proxy". Each
// case builds the same app on Express 5.3.0 (`express-baseline`) and on this
// repository, sends the same requests to both, and requires the same setup
// errors and the same responses: status, headers (minus Date) and body.

import assert from 'node:assert'
import fc from 'fast-check'
import baseline from 'express-baseline'
import ours from '../..'
import http from 'node:http'
import { onSixX, request, close } from '../differential/support'
import { FUZZ, URL_CHARS, queryString, qsChanged, timeout } from './support'

// Route tables

const literal = fc.constantFrom('a', 'b', 'A', 'users', 'x-y', 'a.b', '1', 'api', 'v1')
const param = fc.constantFrom(':id', ':name', ':a', ':id.:ext', 'file-:n')
const routeSegment = fc.oneof(
  { weight: 4, arbitrary: literal },
  { weight: 3, arbitrary: param },
  { weight: 1, arbitrary: fc.constantFrom('*rest', '*splat') },
  // reserved characters, which path-to-regexp rejects (or escapes)
  { weight: 1, arbitrary: fc.constantFrom('(x)', 'a?', 'a+', '[b]', ':', '*', '\\(x\\)', '!', '{a', ':9') }
)
const routeSuffix = fc.constantFrom('', '', '', '{/:opt}', '{/b}', '{.:ext}', '{/*rest}', '/')
// A path made only of slashes ("//", from no segments and a "/" suffix) is
// left out: Express 5.3.0 loosens it to "", which matches every request, and
// the fork keeps it on purpose (#4557, test/router/fork-slash-mounts.js).
const routeString = fc
  .oneof(
    {
      weight: 9,
      arbitrary: fc.tuple(fc.array(routeSegment, { maxLength: 3 }), routeSuffix).map((t) => '/' + t[0].join('/') + t[1])
    },
    { weight: 1, arbitrary: fc.constantFrom('', '*splat', '/{*splat}', '//a', '/a//b') }
  )
  .filter((p) => !/^\/\/+$/.test(p))
const routeRegExp = fc.constantFrom(
  /^\/a\/(\d+)$/,
  /^\/([^/]+)\/b/i,
  /a/,
  /^\/(?<word>[a-z]+)(?:\/|$)/,
  /\/users\/?$/,
  /^\/$/,
  /^\/(.*)$/
)
const routePath = fc.oneof(
  { weight: 8, arbitrary: routeString },
  { weight: 1, arbitrary: routeRegExp },
  { weight: 1, arbitrary: fc.array(fc.oneof(routeString, routeRegExp), { minLength: 1, maxLength: 2 }) }
)
const mountPath = fc.oneof(
  fc.constantFrom('/', '/a', '/api', '/A', '/users/:id', '/a/', '/:x'),
  routeString.filter((p) => !p.includes('*'))
)
const handler = fc.constantFrom('echo', 'echo', 'echo', 'next', 'route')
const method = fc.constantFrom('get', 'get', 'post', 'all', 'put', 'delete', 'options')

const route = fc.record({ kind: fc.constant('route'), method: method, path: routePath, handler: handler })
const use = fc.record({
  kind: fc.constant('use'),
  path: fc.option(mountPath, { nil: undefined }),
  handler: fc.constantFrom('echo', 'next')
})

// Some lists have 8 entries or more, where the router starts to skip the ones
// that can't match (MIN_INDEXED in src/router/lib/path-index.ts)
function list(one: fc.Arbitrary<any>) {
  return fc.oneof(
    { weight: 3, arbitrary: fc.array(one, { minLength: 1, maxLength: 6 }) },
    { weight: 1, arbitrary: fc.array(one, { minLength: 8, maxLength: 16, size: 'max' }) }
  )
}

// A strict router's "" route answers its mount path on the fork, on purpose
// (#3798, test/router/fork-edge-cases.ts), so those routes are for "/" here.
function withoutEmpty(path) {
  return Array.isArray(path) ? path.map(withoutEmpty) : path === '' ? '/' : path
}

function routerWith(one: fc.Arbitrary<any>) {
  return fc
    .record({
      kind: fc.constant('router'),
      path: mountPath,
      options: fc.record({ mergeParams: fc.boolean(), caseSensitive: fc.boolean(), strict: fc.boolean() }),
      entries: list(one)
    })
    .map(function (r) {
      if (!r.options.strict) return r
      const entries = r.entries.map((e) => (e.kind === 'route' ? { ...e, path: withoutEmpty(e.path) } : e))
      return { ...r, entries: entries }
    })
}

const innerRouter = routerWith(fc.oneof({ weight: 5, arbitrary: route }, { weight: 1, arbitrary: use }))
const router = routerWith(
  fc.oneof({ weight: 5, arbitrary: route }, { weight: 1, arbitrary: use }, { weight: 1, arbitrary: innerRouter })
)
const entry = fc.oneof({ weight: 5, arbitrary: route }, { weight: 2, arbitrary: use }, { weight: 2, arbitrary: router })

const trustProxy = fc.constantFrom(
  undefined,
  false,
  true,
  0,
  1,
  2,
  3,
  // what 1 and 2 did in Express 5; 6.x throws for a number (#6541)
  function trustOneHop(addr, i) {
    return i < 1
  },
  function trustTwoHops(addr, i) {
    return i < 2
  },
  'loopback',
  '127.0.0.1',
  '10.0.0.0/8',
  'loopback, 10.0.0.1',
  ['loopback', 'uniquelocal'],
  'not-an-ip',
  'hops'
)
const settings = fc.record({
  trustProxy: trustProxy,
  caseSensitive: fc.boolean(),
  strict: fc.boolean(),
  queryParser: fc.constantFrom(undefined, 'simple', 'extended', false),
  subdomainOffset: fc.constantFrom(undefined, 0, 1, 2, 3)
})

// Requests

const requestSegment = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('a', 'b', 'A', 'users', 'x-y', 'a.b', '1', '42', 'api', 'v1', 'file-7') },
  {
    weight: 3,
    arbitrary: fc.constantFrom('%41', '%2F', '%2f', '%zz', '%', '..', '.', '', '%E2%82%AC', '%C3%A9', '%00', 'a%20b')
  },
  { weight: 1, arbitrary: fc.string({ unit: fc.constantFrom.apply(fc, URL_CHARS), maxLength: 6 }) }
)
const requestPath = fc.oneof(
  {
    weight: 9,
    arbitrary: fc
      .tuple(fc.array(requestSegment, { maxLength: 4 }), fc.boolean())
      .map((t) => '/' + t[0].join('/') + (t[1] ? '/' : ''))
  },
  { weight: 1, arbitrary: fc.constantFrom('http://example.com/a/b', 'http://example.com', '//a/b', '/a?#x', '*') }
)

// A query string that qs 6.17.2 parses differently from the baseline's qs
// 6.17.1 is left out (see qsChanged in ./support); test/qs and
// test/property/query.ts compare those with qs 6.17.2.
const query = queryString.filter(function (q) {
  return !qsChanged(q)
})

const fragment = fc.string({ unit: fc.constantFrom.apply(fc, URL_CHARS), maxLength: 6 }).map((f) => '#' + f)
const target = fc
  .tuple(requestPath, fc.option(query, { nil: undefined, freq: 2 }), fc.option(fragment, { nil: undefined, freq: 8 }))
  .map((t) => t[0] + (t[1] === undefined ? '' : '?' + t[1]) + (t[2] === undefined ? '' : t[2]))

// (An empty Host is left out: Node's client replaces it with the server's
// address, which differs between the two servers. So are the inputs whose
// answers the fork changed on purpose: a Host with userinfo or a non-numeric
// port (upstream PR #7317), an IPv6 host with dots (#7532), a host ending in
// the root dot (upstream PR #7331) and an uppercase X-Forwarded-Proto
// (upstream PR #7330). The `allowed` scenarios in
// test/differential/scenarios.js show those differences, and
// test/fork-request-getters.js covers them.)
const host = fc.oneof(
  fc.constantFrom(
    'localhost',
    'example.com',
    'EXAMPLE.com:8080',
    'a.b.example.com',
    'x.y.z.example.co.uk',
    '127.0.0.1',
    '127.0.0.1:3000',
    '[::1]',
    '[::1]:3000',
    '[::ffff:7f00:1]:80',
    'example.com:',
    'a..b',
    '.example.com'
  ),
  fc
    .tuple(fc.array(fc.stringMatching(/^[a-z0-9-]{1,5}$/), { minLength: 1, maxLength: 4 }), fc.option(fc.nat(65535)))
    .map((t) => t[0].join('.') + (t[1] === null ? '' : ':' + t[1]))
)
const ip = fc.oneof(
  fc.ipV4(),
  fc.ipV6(),
  fc.constantFrom('127.0.0.1', '10.0.0.1', '::1', 'fd00::1', 'unknown', '', ' 10.0.0.2 ', '1.2.3.4:80')
)
const forwardedFor = fc.array(ip, { minLength: 1, maxLength: 4 }).map((l) => l.join(', '))
const forwardedProto = fc.constantFrom('https', 'http', 'https, http', 'http,https', 'ftp', '', ' https ')
const forwardedHost = fc.oneof(
  host,
  fc.tuple(host, fc.constantFrom(',', ', ', ' , ', '  ,'), host).map((t) => t.join(''))
)
const opt = (a) => fc.option(a, { nil: undefined })
const headers = fc
  .record({
    host: host,
    'x-forwarded-for': opt(forwardedFor),
    'x-forwarded-proto': opt(forwardedProto),
    'x-forwarded-host': opt(forwardedHost)
  })
  .map((h) => Object.fromEntries(Object.entries(h).filter((e) => e[1] !== undefined)))
const httpRequest = fc.record({
  method: fc.constantFrom('GET', 'GET', 'GET', 'POST', 'HEAD', 'OPTIONS', 'PUT', 'DELETE', 'PATCH'),
  path: target,
  headers: headers
})

// Two requests in three are aimed at a route in the table: its path with each
// parameter, optional part and splat filled in, so most of them match.
const VALUES = ['1', 'x', 'A', 'a.b', '%41', '%2F', 'file-2', '%E2%82%AC', '..', '%zz']
const REGEXP_HITS = ['/a/12', '/x/b', '/users', '/', '/abc/', '/A/7', '/users/']

function concretize(p, picks) {
  let k = 0
  function pick(n) {
    return picks.length === 0 ? 0 : picks[k++ % picks.length] % n
  }
  if (p === undefined) return ''
  if (p instanceof RegExp) return REGEXP_HITS[pick(REGEXP_HITS.length)]
  if (Array.isArray(p)) return concretize(p[pick(p.length)], picks.slice(1))
  return p
    .replace(/\{([^}]*)\}/g, (m, inner) => (pick(2) ? inner : ''))
    .replace(/:([A-Za-z_$][\w$]*)/g, () => VALUES[pick(VALUES.length)])
    .replace(/\*([A-Za-z_$][\w$]*)/g, () => ['z', 'p/q', 'a/b/c'][pick(3)])
    .replace(/\\(.)/g, '$1')
}

function join(mount, rest) {
  return mount.replace(/\/$/, '') + rest
}

// The path and method of one entry, or of one inside it if it is a router.
function aim(entries, at, picks) {
  const e = entries[at % entries.length]
  const path = concretize(e.path, picks)
  if (e.kind === 'route') return { path: path, method: e.method }
  if (e.kind === 'use') return { path: join(path, picks[0] % 2 ? '/x' : ''), method: undefined }
  const inside = aim(e.entries, Math.floor(at / entries.length), picks.slice(1))
  return { path: join(path, inside.path), method: inside.method }
}

function aimedAt(entries) {
  return fc
    .record({
      at: fc.nat(),
      picks: fc.array(fc.nat(), { minLength: 1, maxLength: 8 }),
      upper: fc.constantFrom(false, false, false, true),
      slash: fc.constantFrom(false, false, true),
      query: fc.option(query, { nil: undefined, freq: 2 }),
      method: fc.constantFrom('GET', 'GET', 'HEAD', 'POST', 'OPTIONS', 'PUT'),
      headers: headers
    })
    .map(function (o) {
      const aimed = aim(entries, o.at, o.picks)
      let p = aimed.path
      if (!p.startsWith('/')) p = '/' + p
      if (o.upper) p = p.toUpperCase()
      if (o.slash) p += '/'
      // usually the route's own method
      const m = aimed.method === undefined || aimed.method === 'all' || o.picks[0] % 4 === 0 ? o.method : aimed.method
      return { method: m.toUpperCase(), path: o.query === undefined ? p : p + '?' + o.query, headers: o.headers }
    })
}

const fuzzCase = fc.record({ settings: settings, entries: list(entry) }).chain(function (c) {
  return fc.record({
    settings: fc.constant(c.settings),
    entries: fc.constant(c.entries),
    requests: fc.array(fc.oneof({ weight: 1, arbitrary: httpRequest }, { weight: 2, arbitrary: aimedAt(c.entries) }), {
      minLength: 1,
      maxLength: 5
    })
  })
})

// Building the same app on both copies

function snapshot(tag) {
  return function (req, res) {
    res.json({
      tag: tag,
      url: req.url,
      originalUrl: req.originalUrl,
      baseUrl: req.baseUrl,
      path: req.path,
      params: req.params,
      query: req.query,
      route: req.route ? String(req.route.path) : null,
      host: req.host,
      hostname: req.hostname,
      protocol: req.protocol,
      secure: req.secure,
      ip: req.ip,
      ips: req.ips,
      subdomains: req.subdomains
    })
  }
}

function handlerFor(kind, tag) {
  if (kind === 'next') {
    return function (req, res, next) {
      next()
    }
  }
  if (kind === 'route') {
    return function (req, res, next) {
      next('route')
    }
  }
  return snapshot(tag)
}

// Each step that throws records its error, and the build carries on, so the
// routes that did register are still compared.
function attempt(errors, fn) {
  try {
    fn()
  } catch (err) {
    errors.push(err.name + ': ' + err.message)
  }
}

function addRoute(errors, target, r, tag) {
  attempt(errors, function () {
    target[r.method](r.path, handlerFor(r.handler, tag))
  })
}

function addEntries(errors, target, express, entries, prefix) {
  entries.forEach(function (e, i) {
    const tag = prefix + i
    if (e.kind === 'route') return addRoute(errors, target, e, tag)
    if (e.kind === 'use') {
      const fn = handlerFor(e.handler, 'use ' + tag)
      return attempt(errors, () => (e.path === undefined ? target.use(fn) : target.use(e.path, fn)))
    }
    const router = express.Router(e.options)
    addEntries(errors, router, express, e.entries, tag + '.')
    attempt(errors, () => target.use(e.path, router))
  })
}

function build(app, express, c) {
  const errors = []
  const s = c.settings
  if (s.trustProxy !== undefined) attempt(errors, () => app.set('trust proxy', s.trustProxy))
  app.set('case sensitive routing', s.caseSensitive)
  app.set('strict routing', s.strict)
  if (s.queryParser !== undefined) app.set('query parser', s.queryParser)
  if (s.subdomainOffset !== undefined) app.set('subdomain offset', s.subdomainOffset)

  addEntries(errors, app, express, c.entries, '')
  return errors
}

// The fork drops a "#" fragment from req.url before it routes
// (src/router/index.ts), so it must answer a target with a fragment exactly
// as Express 5.3.0 does when the fragment is dropped as the request arrives.
// (5.3.0 on its own routes some of them differently: url.parse reads
// "//user@host" before a fragment as a host.) Both servers still get the
// same bytes, so a target Node itself rejects is rejected by both.
function droppingFragments(app) {
  return function (req, res) {
    const hash = req.url.indexOf('#')
    if (hash !== -1) req.url = req.url.slice(0, hash)
    app(req, res)
  }
}

async function run(express, c, wrap?) {
  let errors
  const ex = onSixX(express)
  const app = ex()
  errors = build(app, ex, c)
  const server = await new Promise<any>(function (resolve) {
    const s = http.createServer(wrap ? wrap(app) : app).listen(0, '127.0.0.1', function () {
      resolve(s)
    })
  })
  try {
    const responses = []
    for (const r of c.requests) {
      const res = await request(server, r)
      delete res.rawHeaders
      responses.push(res)
    }
    return { errors: errors, responses: responses }
  } finally {
    await close(server)
  }
}

describe('differential fuzz: random apps and requests match Express 5.3.0', function () {
  this.timeout(timeout(FUZZ.numRuns, 25))

  it('the same setup errors and the same responses, for ' + FUZZ.numRuns + ' random apps', async function () {
    await fc.assert(
      fc.asyncProperty(fuzzCase, async function (c) {
        const expected = await run(baseline, c, droppingFragments)
        const actual = await run(ours, c)
        assert.deepStrictEqual(actual.errors, expected.errors)
        for (let i = 0; i < c.requests.length; i++) {
          assert.deepStrictEqual(actual.responses[i], expected.responses[i], JSON.stringify(c.requests[i]))
        }
      }),
      FUZZ
    )
  })
})
