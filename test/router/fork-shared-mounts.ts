// Not from upstream. Routers mounted at the same path, as in `app.use('/api', users)`
// and `app.use('/api', posts)`, are indexed by the paths of their own layers
// (src/router/lib/path-index.ts), so a request doesn't go into those that have
// nothing for it. That may never be seen: a router skipped by mistake could have
// an auth check in it. So random trees of routers, changed before requests
// and in the middle of them, run next to the same trees made with the router of
// Express 5.3.0, and next to our own router when it may not look inside. Then each
// rule for when it may not has a test of its own.

import assert from 'node:assert'
import { parse } from 'node:url'
import { format } from 'node:util'
import fc from 'fast-check'
import baseline from 'express-baseline'
import express from '../..'
import Layer from '../../lib/router/lib/layer'
import { requestChannel } from '../../lib/router/lib/tracing'
import { check, timeout } from '../property/support'
import { freshExpress } from '../support/deprecations'

const util = require('node:util') // to replace its debuglog, below
const { PROPERTY_RUNS } = process.env
const RUNS = PROPERTY_RUNS ? Number(PROPERTY_RUNS) : 300

/** What `router` runs for a request, and how many mounted routers the request went into. */
function run(router, url, method = 'GET'): Promise<{ trace: string[]; entered: number }> {
  return new Promise(function (resolve) {
    const trace: string[] = []
    let entered = 0
    let originalUrl: unknown
    const req = { method, url, headers: {}, trace }
    // each router sets it once, as it starts
    Object.defineProperty(req, 'originalUrl', {
      get: () => originalUrl,
      set(value) {
        entered++
        originalUrl = value
      }
    })
    const res = {
      setHeader() {},
      end(body) {
        finish('answered ' + body)
      }
    }
    function finish(how) {
      resolve({ trace: trace.concat(how), entered: entered - 1 })
    }
    try {
      router(req, res, (err) => finish(err ? 'error ' + (err.status || '') + err.message : 'done'))
    } catch (err) {
      finish('threw ' + (err as Error).message)
    }
  })
}

const trace = async (router, url, method?) => (await run(router, url, method)).trace
const entered = async (router, url, method?) => (await run(router, url, method)).entered

function record(name, argument?) {
  return function (req, res, next) {
    req.trace.push([name, req.method, req.baseUrl, req.url, req.originalUrl, JSON.stringify(req.params)].join(' '))
    next(argument)
  }
}

/** Read every stack in the tree of `router`: from then on each layer is tried. */
function touch(router) {
  for (const layer of router.stack) if (layer.handle.stack) touch(layer.handle)
  return router
}

/** Routers `a`, `b` and `c` at `path`, each with a route for its own name. */
function siblings(Router: any = express.Router, path: any = '/api') {
  const router = Router()
  const inner = ['a', 'b', 'c'].map((name) => {
    const mounted = Router()
    mounted.get('/' + name, record(name))
    mounted.get('/' + name + '/:id', record(name + ' id'))
    router.use(path, mounted)
    return mounted
  })
  return { router, inner }
}

describe('routers mounted at the same path', function () {
  describe('run the same handlers', function () {
    this.timeout(timeout(RUNS, 60))

    const mountPath = fc.oneof(
      { weight: 12, arbitrary: fc.constantFrom('/a', '/a', '/') },
      {
        weight: 1,
        arbitrary: fc.constantFrom('/A', '/a/', '/a/b', '/:p', '/é', '/a{/b}', '//', ['/'], ['/a', '/b'], /^\/a/)
      }
    )
    const routePath = fc.oneof(
      { weight: 16, arbitrary: fc.constantFrom('/', '/a', '/b', '/c', '/a/:id', '/b/:id') },
      {
        weight: 1,
        arbitrary: fc.constantFrom('', '/:id', '/A/b', '/a/', '/*rest', '/a{/b}', '/é', '/%61', 'c', ['/a', '/c'], /b$/)
      }
    )
    const argument = fc.oneof(
      { weight: 12, arbitrary: fc.constant(undefined) },
      { weight: 1, arbitrary: fc.constantFrom('route', 'router', 'error') }
    )
    const url = fc
      .tuple(
        fc.oneof(
          { weight: 20, arbitrary: fc.constant('') },
          { weight: 1, arbitrary: fc.constantFrom('http://h', ' ', '/') }
        ),
        fc.array(
          fc.oneof(
            { weight: 16, arbitrary: fc.constantFrom('a', 'a', 'b', 'c') },
            { weight: 1, arbitrary: fc.constantFrom('A', '', 'é', '%61', '%zz', 'u@h', 'x y') }
          ),
          { minLength: 1, maxLength: 4 }
        ),
        fc.oneof(
          { weight: 12, arbitrary: fc.constant('') },
          { weight: 1, arbitrary: fc.constantFrom('/', '?q=/a', '\t') }
        )
      )
      .map(([start, parts, end]) => start + '/' + parts.join('/') + end)

    const route = fc.record({
      kind: fc.constant('route'),
      path: routePath,
      method: fc.constantFrom('get', 'get', 'get', 'post', 'all'),
      argument
    })
    const other = fc.oneof(
      fc.record({ kind: fc.constant('use'), path: mountPath, argument }),
      fc.record({ kind: fc.constant('rewrite'), path: mountPath, url }),
      fc.record({ kind: fc.constant('param'), name: fc.constantFrom('p', 'id') }),
      fc.record({ kind: fc.constant('catch'), path: mountPath })
    )
    const options = fc.record({
      caseSensitive: fc.boolean(),
      mergeParams: fc.boolean(),
      strict: fc.oneof({ weight: 40, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) })
    })
    const { router: tree } = fc.letrec((tie) => ({
      mount: fc.record({ kind: fc.constant('mount'), path: mountPath, router: tie('router') }),
      router: fc.record({
        options,
        layers: fc.array(
          fc.oneof(
            { depthSize: 'small', withCrossShrink: true },
            { weight: 12, arbitrary: route },
            { weight: 1, arbitrary: other },
            { weight: 12, arbitrary: tie('mount') }
          ),
          { minLength: 1, maxLength: 6 }
        )
      })
    }))

    function add(Router, router, layer, name, routers) {
      if (layer.kind === 'route') router[layer.method](layer.path, record(name, failure(layer.argument)))
      else if (layer.kind === 'use') router.use(layer.path, record(name, failure(layer.argument)))
      else if (layer.kind === 'mount') router.use(layer.path, build(Router, layer.router, name, routers))
      else if (layer.kind === 'param') {
        router.param(layer.name, function (req, res, next, value) {
          req.trace.push(name + ' param ' + value)
          next()
        })
      } else if (layer.kind === 'rewrite') {
        router.use(layer.path, function (req, res, next) {
          // once, or routers could send it round
          if (!req.rewritten) req.url = layer.url
          req.rewritten = true
          next()
        })
      } else {
        router.use(layer.path, function (err, req, res, next) {
          req.trace.push(name + ' caught ' + err.message)
          next()
        })
      }
    }

    function failure(argument) {
      return argument === 'error' ? new Error('failed') : argument
    }

    function build(Router, { options, layers }, name, routers) {
      const router = Router(options)
      routers.push(router)
      layers.forEach((layer, i) => add(Router, router, layer, name + '.' + i, routers))
      return router
    }

    /**
     * Whether a tree has something that ours answers in another way than 5.3.0: a strict router
     * below a mount path with no slash after it (#3798), a URL rewritten there (#4059), or a
     * path "//", which matched every path there.
     */
    const fixed = (layer) =>
      layer.kind === 'rewrite' || layer.path === '//' || (layer.kind === 'mount' && fixedTree(layer.router))
    const fixedTree = ({ options, layers }) => options.strict || layers.some(fixed)

    const request = fc.tuple(url, fc.constantFrom('GET', 'GET', 'GET', 'HEAD', 'POST', 'OPTIONS'))
    const step = fc.record({
      // the router that gets another layer first, or while the request is in its handler
      at: fc.nat({ max: 20 }),
      layer: fc.option(fc.oneof(route, other), { freq: 3 }),
      during: fc.boolean(),
      requests: fc.array(request, { minLength: 1, maxLength: 4 })
    })

    it('for random routers, changed before and during requests', async function () {
      let fewer = 0
      let requests = 0
      let compared = 0

      await check(
        fc.asyncProperty(tree, fc.array(step, { minLength: 1, maxLength: 3 }), async function (spec: any, steps) {
          const subjects = [express.Router, express.Router, baseline.Router].map(function (Router: any, i) {
            const routers: any[] = []
            const outer = Router()
            const subject = { Router, outer, routers, pending: undefined as any, tried: i === 1 }
            outer.use(function change(req, res, next) {
              if (subject.pending) subject.pending()
              subject.pending = undefined
              next()
            })
            outer.use(build(Router, spec, 'r', routers))
            return subject
          })
          let different = fixedTree(spec)

          for (const [n, { at, layer, during, requests: urls }] of steps.entries()) {
            for (const subject of subjects) {
              const { Router, routers, outer, tried } = subject
              const change = () => {
                if (layer) add(Router, routers[at % routers.length], layer, 'added' + n, routers)
              }
              if (during) subject.pending = change
              else change()
              if (tried) touch(outer)
            }
            if (layer && fixed(layer)) different = true
            for (const [url, method] of urls) {
              const [ours, tried, theirs] = await Promise.all(subjects.map(({ outer }) => run(outer, url, method)))
              assert.deepStrictEqual(ours!.trace, tried!.trace)
              // #4059 takes whitespace, which no request has, for a rewritten URL too
              if (!different && !/\s/.test(url)) {
                assert.deepStrictEqual(ours!.trace, theirs!.trace)
                compared++
              }
              requests++
              if (ours!.entered < tried!.entered) fewer++
            }
          }
        }),
        { numRuns: RUNS }
      )

      // or it compares nothing
      assert.ok(fewer > requests / 20, fewer + ' of ' + requests + ' requests went into fewer routers')
      assert.ok(compared > requests / 4, compared + ' of ' + requests + ' requests were compared with 5.3.0')
      if (process.env.SHOW) console.log({ requests, fewer, compared })
    })
  })

  describe('are only gone into when they have a layer for the path', function () {
    for (const path of ['/api', '/', '/api/v1', '/API/']) {
      it('at ' + path, async function () {
        const { router } = siblings(express.Router, path)
        const original = siblings(baseline.Router, path).router
        const base = path === '/' ? '' : path.replace(/\/$/, '')
        for (const [rest, count] of [
          ['/c', 1],
          ['/b/7?x=1', 1],
          ['/A', 1],
          ['/d', 0],
          ['/', 0]
        ] as const) {
          assert.strictEqual(await entered(router, base + rest), count, rest)
          assert.strictEqual(await entered(original, base + rest), 3, rest)
          assert.deepStrictEqual(await trace(router, base + rest), await trace(original, base + rest))
        }
      })
    }

    it('with an app around them', async function () {
      const app = express()
      const { inner } = siblings()
      for (const router of inner) app.use('/api', router)
      assert.strictEqual(await entered((app as any).router, '/api/c'), 1)
    })

    it('among other layers, and next to a router at a path of its own', async function () {
      const { router } = siblings()
      const own = express.Router()
      own.get('/x', record('own'))
      router.use(record('use'))
      router.use('/own', own)
      assert.strictEqual(await entered(router, '/api/a'), 1)
      // a router at a path that no other has is found by that path only
      assert.strictEqual(await entered(router, '/own/y'), 1)
    })

    it('for each method: the path decides', async function () {
      const { router } = siblings()
      assert.strictEqual(await entered(router, '/api/b', 'POST'), 1)
      assert.strictEqual(await entered(router, '/api/b', 'HEAD'), 1)
      assert.strictEqual(await entered(router, '/api/b', 'OPTIONS'), 1)
    })

    it('with letters outside ASCII, which are compared as the paths of the layers are', async function () {
      // without regard to case "ς" is "σ", but toLowerCase() leaves both as they are
      const paths = [
        ['/σ', '/c', '/ς/c'],
        ['/api', '/σ', '/api/ς']
      ] as const
      for (const [mount, path, url] of paths) {
        for (const outer of [true, false]) {
          for (const inner of [true, false]) {
            const ran = await Promise.all(
              [express.Router, baseline.Router].map((Router: any) => {
                const router = Router({ caseSensitive: outer })
                for (const name of ['a', 'b']) {
                  const mounted = Router({ caseSensitive: inner })
                  mounted.get(path, record(name))
                  router.use(mount, mounted)
                }
                return trace(router, url)
              })
            )
            assert.deepStrictEqual(ran[0], ran[1])
          }
        }
      }
    })

    it('with a nested router, which is found by its mount path', async function () {
      const { router, inner } = siblings()
      const nested = express.Router()
      nested.get('/x', record('nested'))
      inner[0].use('/nested', nested)
      assert.strictEqual(await entered(router, '/api/nested/x'), 2)
      assert.strictEqual(await entered(router, '/api/nested/y'), 2)
      assert.strictEqual(await entered(router, '/api/c'), 1)
    })
  })

  describe('are gone into', function () {
    /** `change` made to both routers: the same handlers run as on 5.3.0, and `url` goes into `count` routers. */
    async function all(change: (siblings) => unknown, url = '/api/c', path: any = '/api', count = 3) {
      const ours = siblings(express.Router, path)
      const theirs = siblings(baseline.Router, path)
      // the index is made before the change
      await run(ours.router, url)
      change(ours)
      change(theirs)
      const original = await trace(theirs.router, url)
      // the first request after a change may be the one that finds it
      assert.deepStrictEqual(await run(ours.router, url), { trace: original, entered: 3 })
      assert.deepStrictEqual(await run(ours.router, url), { trace: original, entered: count })
      return original
    }

    const guard = (own) =>
      function (this: unknown, req) {
        req.trace.push('guard')
        return own.apply(this, arguments)
      }

    it('when a tool wraps the handler of one', async function () {
      const ran = await all(({ router }) => (router.stack[0].handle = guard(router.stack[0].handle)))
      assert.strictEqual(ran[0], 'guard')
    })

    it('when a wrapper has everything that the router has', async function () {
      for (const url of ['/api/c', '/api/d']) {
        const ran = await Promise.all(
          [express.Router, baseline.Router].map(async function (Router: any) {
            const { router, inner } = siblings(Router)
            const wrapper = guard(inner[0])
            // as mimic-function does
            for (const key of Reflect.ownKeys(inner[0])) {
              const descriptor = Object.getOwnPropertyDescriptor(inner[0], key) as PropertyDescriptor
              if (key !== 'prototype' && key !== 'arguments' && key !== 'caller') {
                Object.defineProperty(wrapper, key, descriptor)
              }
            }
            Object.setPrototypeOf(wrapper, Object.getPrototypeOf(inner[0]))
            const outer = Router()
            outer.use('/api', wrapper)
            outer.use('/api', inner[1])
            outer.use('/api', router)
            return trace(outer, url)
          })
        )
        assert.strictEqual(ran[0]![0], 'guard')
        assert.deepStrictEqual(ran[0], ran[1])
      }
    })

    it('when a router has a `handle` of its own', async function () {
      // the other two are still as they were
      const ran = await all(({ inner }) => (inner[0].handle = guard(inner[0].handle)), '/api/c', '/api', 2)
      assert.strictEqual(ran[0], 'guard')
    })

    it('when their handler is wrapped in the middle of a request', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(async function (Router: any) {
          const outer = Router()
          let wrap = false
          outer.use(function (req, res, next) {
            if (wrap) outer.stack[1].handle = guard(outer.stack[1].handle)
            next()
          })
          for (const router of siblings(Router).inner) outer.use('/api', router)
          await run(outer, '/api/c')
          wrap = true
          return trace(outer, '/api/c')
        })
      )
      assert.strictEqual(ran[0]![0], 'guard')
      assert.deepStrictEqual(ran[0], ran[1])
    })

    it('once something has read their layers', async function () {
      await all(({ router }) => router.stack[0])
    })

    it('when a layer in one changed', async function () {
      function change({ inner }) {
        inner[0].stack[0].match = function () {
          this.params = {}
          this.path = '/c'
          return true
        }
      }
      assert.match((await all(change, '/api/c', '/api', 2))[0]!, /^a GET/)
    })

    it('when a router is given other layers', async function () {
      for (const other of [(stack) => stack, (stack) => [...stack]]) {
        const ran = await Promise.all(
          [express.Router, baseline.Router].map(async function (Router: any) {
            const { router, inner } = siblings(Router)
            const spare = Router()
            spare.get('/c', record('spare'))
            spare.get('/c/:id', record('spare id'))
            await run(router, '/api/c')
            inner[0].stack = other(spare.stack)
            return trace(router, '/api/c')
          })
        )
        assert.match(ran[0]![0]!, /^spare GET/)
        assert.deepStrictEqual(ran[0], ran[1])
      }
    })

    it('when they have middleware, for every path or the one asked for', async function () {
      const every = await all(({ inner }) => inner.forEach((router) => router.use(record('use'))))
      assert.strictEqual(every.length, 5)
      const { router, inner } = siblings()
      inner[0].use('/c', record('use'))
      assert.strictEqual(await entered(router, '/api/c'), 2)
      assert.strictEqual(await entered(router, '/api/b'), 1)
    })

    it('when they have an error handler', async function () {
      function change({ inner }) {
        inner[0].get('/fails', record('fails', new Error('failed')))
        for (const router of inner) {
          router.use(function (err, req, res, next) {
            req.trace.push('caught ' + err.message)
            next()
          })
        }
      }
      const ran = await all(change, '/api/fails')
      assert.deepStrictEqual(ran.slice(1), ['caught failed', 'done'])
    })

    it('when a RegExp is a path in one', async function () {
      const { router, inner } = siblings()
      inner[0].get(/c$/, record('RegExp'))
      assert.strictEqual(await entered(router, '/api/b'), 2)
      assert.match((await trace(router, '/api/c'))[0]!, /^RegExp/)
    })

    it('when the mount path has a parameter, for its callbacks', async function () {
      const ran = await all(
        ({ router }) => {
          router.param('name', function (req, res, next, value) {
            req.trace.push('param ' + value)
            next()
          })
        },
        '/api/c',
        '/:name'
      )
      assert.strictEqual(ran[0], 'param api')
    })

    it('when the mount path has an optional part: they are at two paths', async function () {
      for (const Router of [baseline.Router, express.Router] as any[]) {
        const { router } = siblings(Router, '/api{/v1}')
        for (const url of ['/api/c', '/api/v1/c', '/API/V1/C']) {
          const [first, last] = await trace(router, url)
          assert.match(first!, /^c GET/, url)
          assert.strictEqual(last, 'done')
        }
        assert.deepStrictEqual(await trace(router, '/api/v2/c'), ['done'])
      }
    })

    it('when they are empty, which takes a turn of the event loop', async function () {
      for (const Router of [express.Router, baseline.Router] as any[]) {
        const { router } = siblings(Router)
        router.use('/api', Router())
        router.get('/api/x', (req, res) => res.end('x'))
        let returned = false
        const answered = new Promise((resolve) => {
          router({ method: 'GET', url: '/api/x', headers: {} }, { end: () => resolve(returned) }, resolve)
        })
        returned = true
        assert.strictEqual(await answered, true)
      }
    })

    it('when a path is not all of the URL, or could have a host in it', async function () {
      for (const [url, path] of [
        ['http://host/api/c', '/api'],
        // the no-break space makes url.parse() read the rest, which takes "u@h" for a host
        ['/api//u@h/a?\u00a0', '/api'],
        ['/api//u@h/a\u00a0', '/api'],
        [' /api/a', '/api'],
        ['/api//c', '/api'],
        // what url.parse() gives, which the router takes too
        [parse('/c'), '/']
      ] as const) {
        const ours = siblings(express.Router, path).router
        const original = await trace(siblings(baseline.Router, path).router, url)
        assert.deepStrictEqual(await trace(ours, url), original)
        assert.deepStrictEqual(await trace(ours, url), original)
      }
    })

    it('when a request with a host in its URL is given one without', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map((Router: any) => {
          const outer = Router()
          outer.use(function (req, res, next) {
            req.url = '/api/c'
            next()
          })
          const { inner } = siblings(Router)
          inner[1].get('/', record('b root'))
          for (const router of inner) outer.use('/api', router)
          outer.use(record('after'))
          return trace(outer, 'http://host/')
        })
      )
      assert.match(ran[0]![0]!, /^b root GET/)
      assert.deepStrictEqual(ran[0], ran[1])
    })

    it('when url.parse() reads the URL in another way than it is written', async function () {
      // a backslash is a slash to it, so the router below gets "//c"
      const ran = await all(({ inner }) => inner[0].get('//c', record('a //c')), '/api\\c? x')
      assert.match(ran[0]!, /^a \/\/c GET/)
    })

    it('when whitespace after the path makes going in and out change the URL', async function () {
      const ran = await Promise.all(
        [false, true].map((tried) => {
          const { router } = siblings()
          router.use(record('after'))
          return trace(tried ? touch(router) : router, '/api\t')
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
    })

    it('when one is mounted at other paths too', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map((Router: any) => {
          const { inner } = siblings(Router)
          const outer = Router()
          outer.use(['/v1', '/api'], inner[0])
          outer.use('/v1', inner[1])
          outer.use('/v1', inner[2])
          return trace(outer, '/api/a')
        })
      )
      assert.match(ran[0]![0]!, /^a GET/)
      assert.deepStrictEqual(ran[0], ran[1])
    })

    it('for debug output', async function () {
      // Node reads NODE_DEBUG once, so a copy of Express gets a stand-in for debuglog
      const { debuglog } = util
      const lines: string[] = []
      const log = Object.assign((...line) => lines.push(format(...line)), { enabled: true })
      util.debuglog = (section) => (section === 'router' ? log : debuglog(section))
      let copy
      try {
        copy = freshExpress()
      } finally {
        util.debuglog = debuglog
      }
      const { router } = siblings(copy.Router)
      // enough for an index of its own
      for (let i = 0; i < 12; i++) router.get('/r' + i, record('r' + i))
      assert.strictEqual(await entered(router, '/api/c'), 3)
      assert.strictEqual(lines.filter((line) => line.includes('dispatching GET /c')).length, 3)
    })

    it('for a tool that wraps the methods of a layer', async function () {
      const own = Layer.prototype.handleRequest
      const { router } = siblings()
      let calls = 0
      assert.strictEqual(await entered(router, '/api/c'), 1)
      Layer.prototype.handleRequest = function () {
        calls++
        return own.apply(this, arguments as any)
      }
      try {
        assert.strictEqual(await entered(router, '/api/c'), 3)
      } finally {
        Layer.prototype.handleRequest = own
      }
      // three routers, the route's layer and its handler
      assert.strictEqual(calls, 5)
    })

    it('for a subscriber to the tracing channel', async function () {
      const { router } = siblings()
      const seen: string[] = []
      const start = ({ layer }) => seen.push(layer.name)
      requestChannel.start.subscribe(start)
      try {
        assert.strictEqual(await entered(router, '/api/c'), 3)
      } finally {
        requestChannel.start.unsubscribe(start)
      }
      assert.deepStrictEqual(seen, ['router', 'router', 'router', '<anonymous>'])
    })
  })

  describe('are looked at again', function () {
    it('when one follows other routing settings, as the router of an app that is mounted', async function () {
      const app = express()
      app.enable('strict routing')
      app.get('/users/', record('users'))
      const { router } = siblings()
      router.use('/api', app.router)
      assert.deepStrictEqual(await trace(router, '/api/users'), ['done'])
      app.disable('strict routing')
      express().use('/other', app)
      assert.match((await trace(router, '/api/users'))[0]!, /^users GET/)
    })

    it('when one gets a route after the first request', async function () {
      const { router, inner } = siblings()
      assert.strictEqual(await entered(router, '/api/x'), 0)
      inner[1].get('/x', record('x'))
      assert.match((await trace(router, '/api/x'))[0]!, /^x GET \/api \/x/)
      // and it's in the index then
      assert.strictEqual(await entered(router, '/api/x'), 1)
    })

    it('when one gets a route in the middle of a request', async function () {
      const outer = express.Router()
      const { inner } = siblings()
      let added = false
      outer.use(function (req: any, res, next) {
        if (!added) inner[1].get('/x', record('x'))
        added = true
        next()
      } as any)
      for (const router of inner) outer.use('/api', router)
      assert.match((await trace(outer, '/api/x'))[0]!, /^x GET/)
    })

    it('when the app put an array of its own in router.stack', async function () {
      for (const Router of [baseline.Router, express.Router] as any[]) {
        const { router } = siblings(Router)
        await trace(router, '/api/c')
        router.stack = []
        for (const name of ['d', 'e']) router.use('/api', Router().get('/' + name, record(name)))
        router.use('/api', record('last'))
        assert.deepStrictEqual(await trace(router, '/api/c'), ['last GET /api /c /api/c {}', 'done'])
        assert.deepStrictEqual(await trace(router, '/api/e'), [
          'e GET /api /e /api/e {}',
          'last GET /api /e /api/e {}',
          'done'
        ])
        assert.strictEqual(await entered(router, '/api/e'), 2)
      }
    })

    it('when a third router is mounted there', async function () {
      const { router } = siblings()
      assert.strictEqual(await entered(router, '/api/x'), 0)
      const third = express.Router()
      third.get('/x', record('x'))
      router.use('/api', third)
      assert.match((await trace(router, '/api/x'))[0]!, /^x GET/)
    })
  })
})
