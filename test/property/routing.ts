// Properties of route matching: parameters decode back to what the client
// encoded, a table of literal routes behaves like a simple model, and the
// router's fast paths (the method check and the literal-prefix check before
// a path regex) change nothing: random routers run the same handlers, in the
// same order, as upstream's router, which has neither.

import assert from 'node:assert'
import fc from 'fast-check'
import express from '../../'
import { check, timeout, listen, PROPERTY } from './support'
import * as trace from '../router/support/trace'

// Any non-empty string of whole code points (encodeURIComponent rejects lone
// surrogates, which a client could not send as UTF-8 anyway).
const value = fc.string({ unit: 'binary', minLength: 1, maxLength: 12 })
const enc = encodeURIComponent

// Start an app with one route and record what the handler sees.
async function recorder(build) {
  const app = express()
  const state: Record<string, any> = { seen: null }
  build(app, function (req, res) {
    state.seen = { params: { ...req.params }, baseUrl: req.baseUrl, url: req.url, path: req.path }
    res.end()
  })
  state.client = await listen(app)
  state.get = async function (path) {
    state.seen = null
    const res = await state.client.request({ path: path })
    return { status: res.status, seen: state.seen }
  }
  return state
}

describe('property: route matching', function () {
  this.timeout(timeout(PROPERTY.numRuns, 5))

  it('named parameters decode back to the encoded values', async function () {
    const state = await recorder(function (app, handler) {
      app.get('/:first/:second', handler)
    })
    try {
      await check(
        fc.asyncProperty(value, value, async function (a, b) {
          const r = await state.get('/' + enc(a) + '/' + enc(b))
          assert.strictEqual(r.status, 200)
          assert.deepStrictEqual(r.seen.params, { first: a, second: b })
        })
      )
    } finally {
      await state.client.close()
    }
  })

  it('a splat decodes to the list of encoded segments', async function () {
    const state = await recorder(function (app, handler) {
      app.get('/files/*rest', handler)
    })
    try {
      await check(
        fc.asyncProperty(fc.array(value, { minLength: 1, maxLength: 5 }), async function (segments) {
          const r = await state.get('/files/' + segments.map(enc).join('/'))
          assert.strictEqual(r.status, 200)
          assert.deepStrictEqual(r.seen.params, { rest: segments })
        })
      )
    } finally {
      await state.client.close()
    }
  })

  it('an optional segment is undefined when absent and decoded when present', async function () {
    const state = await recorder(function (app, handler) {
      app.get('/opt{/:b}', handler)
    })
    try {
      await check(
        fc.asyncProperty(fc.option(value, { nil: undefined }), async function (b) {
          const r = await state.get(b === undefined ? '/opt' : '/opt/' + enc(b))
          assert.strictEqual(r.status, 200)
          assert.strictEqual(r.seen.params.b, b)
        })
      )
    } finally {
      await state.client.close()
    }
  })

  it('a mounted router sees baseUrl + url === originalUrl', async function () {
    const segment = fc.stringMatching(/^[a-cA-C0-9._-]{1,4}$/)
    const mount = fc.array(segment, { minLength: 1, maxLength: 3 })
    const rest = fc.array(value, { minLength: 1, maxLength: 3 })
    const query = fc.option(fc.stringMatching(/^[a-z=&]{0,8}$/), { nil: undefined })
    await check(
      fc.asyncProperty(mount, rest, query, fc.boolean(), async function (m, r, q, upper) {
        const app = express()
        const router = express.Router()
        let seen
        router.use(function (req, res) {
          seen = { baseUrl: req.baseUrl, url: req.url, originalUrl: req.originalUrl }
          res.end()
        })
        const mountPath = '/' + m.join('/')
        app.use(mountPath, router)
        const client = await listen(app)
        try {
          // routing ignores case by default, and baseUrl keeps the request's own case
          const sentMount = upper ? mountPath.toUpperCase() : mountPath
          const url = sentMount + '/' + r.map(enc).join('/') + (q === undefined ? '' : '?' + q)
          const res = await client.request({ path: url })
          assert.strictEqual(res.status, 200)
          assert.strictEqual(seen.originalUrl, url)
          assert.strictEqual(seen.baseUrl, sentMount)
          assert.strictEqual(seen.baseUrl + seen.url, url)
        } finally {
          await client.close()
        }
      })
    )
  })

  describe('a table of literal routes', function () {
    // Segments use only characters that path-to-regexp treats literally.
    const segment = fc.stringMatching(/^[abAB0._-]{1,3}$/)
    const routePath = fc.array(segment, { minLength: 1, maxLength: 3 }).map(function (s) {
      return '/' + s.join('/')
    })

    // Derive a request from a route (or not): change the case, add a
    // trailing slash, percent-encode a character, or add a query string.
    function requestFor(routes) {
      const base = fc.oneof(fc.constantFrom.apply(fc, routes), routePath)
      return fc
        .record({
          base: base,
          caseFlip: fc.boolean(),
          slash: fc.boolean(),
          encodeAt: fc.option(fc.nat(), { nil: undefined }),
          query: fc.option(fc.constantFrom('', 'x=1', 'a/b', '/a'), { nil: undefined })
        })
        .map(function (o) {
          let p = o.caseFlip ? flipCase(o.base) : o.base
          if (o.encodeAt !== undefined) {
            const i = 1 + (o.encodeAt % (p.length - 1))
            if (p[i] !== '/') p = p.slice(0, i) + '%' + p.charCodeAt(i).toString(16).toUpperCase() + p.slice(i + 1)
          }
          if (o.slash) p += '/'
          return { path: p, url: o.query === undefined ? p : p + '?' + o.query }
        })
    }

    function flipCase(s) {
      return s.replace(/[a-zA-Z]/g, function (ch) {
        return ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()
      })
    }

    // The model: the first route whose path equals the raw request path wins.
    // Case is ignored unless "case sensitive routing" is on, and one trailing
    // slash is allowed unless "strict routing" is on. Percent-escapes are not
    // decoded for matching.
    function model(routes, path, caseSensitive, strict) {
      const candidates = [path]
      if (!strict && path.length > 1 && path.endsWith('/')) candidates.push(path.slice(0, -1))
      for (let i = 0; i < routes.length; i++) {
        for (const c of candidates) {
          if (caseSensitive ? c === routes[i] : c.toLowerCase() === routes[i].toLowerCase()) return i
        }
      }
      return -1
    }

    const table = fc.array(routePath, { minLength: 1, maxLength: 6 }).chain(function (routes) {
      return fc.record({
        routes: fc.constant(routes),
        caseSensitive: fc.boolean(),
        strict: fc.boolean(),
        requests: fc.array(requestFor(routes), { minLength: 1, maxLength: 4 })
      })
    })

    it('the first matching route answers, as the model says', async function () {
      await check(
        fc.asyncProperty(table, async function (t) {
          const app = express()
          app.set('case sensitive routing', t.caseSensitive)
          app.set('strict routing', t.strict)
          t.routes.forEach(function (p, i) {
            app.get(p, function (req, res) {
              res.send(String(i))
            })
          })
          const client = await listen(app)
          try {
            for (const r of t.requests) {
              const res = await client.request({ path: r.url })
              const expected = model(t.routes, r.path, t.caseSensitive, t.strict)
              if (expected === -1) {
                assert.strictEqual(res.status, 404, r.url)
              } else {
                assert.strictEqual(res.status, 200, r.url)
                assert.strictEqual(res.body.toString(), String(expected), r.url)
              }
            }
          } finally {
            await client.close()
          }
        })
      )
    })
  })

  describe('the fast paths change nothing', function () {
    // Pieces of route paths: literals in both cases, percent-escapes, a dot,
    // non-ASCII letters (the Kelvin sign folds to "k" only with the `u` flag),
    // parameters, wildcards and optional groups.
    const word = fc.constantFrom(
      'a',
      'A',
      'b',
      'users',
      'Users',
      'api',
      '%2F',
      '%41',
      'x.y',
      'caf\u00e9',
      'k',
      '\u212a',
      '-'
    )
    const piece = fc.oneof(
      { weight: 4, arbitrary: word.map((w) => ({ text: '/' + w })) },
      { weight: 2, arbitrary: fc.constant({ param: '/' }) },
      { weight: 1, arbitrary: fc.constant({ wildcard: '/' }) },
      { weight: 1, arbitrary: word.map((w) => ({ group: '/' + w })) },
      { weight: 1, arbitrary: fc.constant({ groupParam: true }) },
      { weight: 1, arbitrary: word.map((w) => ({ text: '/\\:' + w })) }
    )
    const stringPath = fc
      .record({ pieces: fc.array(piece, { minLength: 1, maxLength: 3 }), slash: fc.boolean() })
      .map(function (r) {
        let out = ''
        r.pieces.forEach(function (p: any, i) {
          if (p.text) out += p.text
          else if (p.param) out += '/:p' + i
          else if (p.wildcard) out += '/*w' + i
          else if (p.group) out += '{' + p.group + '}'
          else out += '{/:o' + i + '}'
        })
        return r.slash ? out + '/' : out
      })
    const routePath = fc.oneof(
      { weight: 8, arbitrary: stringPath },
      { weight: 1, arbitrary: fc.constantFrom(/^\/a/i, /^\/users\/(\d+)$/, /\/(?<name>[^/]+)$/) },
      { weight: 1, arbitrary: fc.tuple(stringPath, stringPath).map((t) => [t[0], t[1]]) }
    )
    const usePath = fc.option(
      fc.oneof({ weight: 6, arbitrary: routePath }, { weight: 1, arbitrary: fc.constantFrom('/', '') }),
      {
        nil: undefined
      }
    )
    const action = fc.constantFrom('next', 'next', 'next', 'next', 'route', 'router', 'fail', 'throw', 'post')
    const routeMethods = fc.subarray(['get', 'post', 'put', 'delete', 'head', 'options', 'all'], {
      minLength: 1,
      maxLength: 3
    })

    function stackOf(depth) {
      const entry: { weight: number; arbitrary: fc.Arbitrary<unknown> }[] = [
        { weight: 3, arbitrary: fc.record({ use: usePath, action: action }) },
        { weight: 6, arbitrary: fc.record({ route: routePath, methods: routeMethods, action: action }) },
        { weight: 1, arbitrary: fc.record({ error: usePath }) },
        { weight: 1, arbitrary: fc.record({ param: fc.constantFrom('p0', 'p1', 'o2', 'w1') }) }
      ]
      if (depth > 0) {
        entry.push({ weight: 2, arbitrary: fc.record({ use: usePath, router: setupOf(depth - 1) }) })
      }
      return fc.array(fc.oneof.apply(fc, entry), { minLength: 1, maxLength: 6 })
    }

    function setupOf(depth) {
      return fc.record({
        options: fc.record({ caseSensitive: fc.boolean(), strict: fc.boolean(), mergeParams: fc.boolean() }),
        stack: stackOf(depth)
      })
    }

    // Give every entry an id, so the logs say which handler ran. In a strict router below
    // another one no route matches '', which the fork answers on purpose for the mount path
    // (docs/fork/differences.md): a path that starts with an optional group gets it for good.
    const required = (path) => (typeof path === 'string' ? path.replace(/^\{(.*?)\}/, '$1') : path)

    function numbered(setup) {
      let n = 0
      ;(function walk(s, inner) {
        s.stack.forEach(function (e) {
          e.id = 'h' + n++
          if (inner && s.options.strict && e.route) {
            e.route = Array.isArray(e.route) ? e.route.map(required) : required(e.route)
          }
          if (e.router) walk(e.router, true)
        })
      })(setup, false)
      return setup
    }

    // Requests: segments that hit the literals above in other cases and
    // spellings, escapes good and bad, and trailing or doubled slashes.
    const segment = fc.constantFrom(
      'a',
      'A',
      'b',
      'users',
      'USERS',
      'Users',
      'api',
      'apix',
      'API',
      '%2F',
      '%2f',
      '%41',
      '%E0',
      '1',
      'x.y',
      'xzy',
      'caf\u00e9',
      'CAF\u00c9',
      'k',
      'K',
      '\u212a',
      '\u017f',
      ':a',
      ''
    )
    const requestPath = fc
      .record({
        segments: fc.array(segment, { minLength: 1, maxLength: 4 }),
        slash: fc.boolean(),
        query: fc.boolean()
      })
      .map(function (r) {
        return '/' + r.segments.join('/') + (r.slash ? '/' : '') + (r.query ? '?q=1' : '')
      })
    const method = fc.constantFrom(
      'GET',
      'POST',
      'PUT',
      'DELETE',
      'PATCH',
      'HEAD',
      'OPTIONS',
      'get',
      'head',
      'options',
      undefined
    )
    const request = fc.record({ method: method, url: requestPath })

    it('random routers run the same handlers in the same order as upstream', async function () {
      await check(
        fc.asyncProperty(
          setupOf(2).map(numbered),
          fc.array(request, { minLength: 1, maxLength: 5 }),
          async function (setup, requests) {
            for (const r of requests) {
              const logs = await trace.both(setup, r.method, r.url)
              assert.deepStrictEqual(logs.fork, logs.upstream, String(r.method) + ' ' + r.url)
            }
          }
        )
      )
    })

    it("a layer matches exactly when upstream's does, with the same params", function () {
      const anyPath = fc.oneof(
        requestPath,
        fc.string({ unit: 'binary', maxLength: 12 }).map((s) => '/' + s)
      )
      const options = fc.record({ sensitive: fc.boolean(), strict: fc.boolean(), end: fc.boolean() })
      // path-to-regexp 9's params are instances of a class whose prototype
      // is an empty object with no prototype, and each copy has its own
      // class: compare what kind of prototype the params have, and their keys
      function kind(params) {
        if (params === undefined) return undefined
        const proto = Object.getPrototypeOf(params)
        if (proto === Object.prototype) return 'object'
        if (proto === null) return 'null prototype'
        return Object.getPrototypeOf(proto) === null && Reflect.ownKeys(proto).length === 0 ? 'null object' : 'other'
      }
      function result(Layer, path, opts, request) {
        const layer = Layer(path, opts, function () {})
        try {
          const match = layer.match(request)
          const params = layer.params && { kind: kind(layer.params), own: { ...layer.params } }
          return { match, params, path: layer.path }
        } catch (err) {
          return { error: err.message }
        }
      }
      check(
        fc.property(
          stringPath,
          options,
          fc.array(anyPath, { minLength: 1, maxLength: 8 }),
          function (path, opts, paths) {
            for (const p of paths) {
              assert.deepStrictEqual(
                result(trace.ForkLayer, path, opts, p),
                result(trace.UpstreamLayer, path, opts, p),
                p
              )
            }
          }
        )
      )
    })
  })
})
