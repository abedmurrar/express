// Not from upstream. Routers mounted at the same path, as in `app.use('/api', users)`
// and `app.use('/api', posts)`, are indexed by the paths of their own layers
// (src/router/lib/path-index.ts), so a request doesn't go into those that have
// nothing for it. One that has only middleware for it, as an auth check of its own,
// has that run without going through its other layers. That may never be seen: a
// router skipped by mistake could have an auth check in it. So random trees of routers, changed before requests
// and in the middle of them, run next to the same trees made with the router of
// Express 5.3.0, and next to our own router when it may not look inside. Then each
// rule for when it may not has a test of its own.

import assert from 'node:assert'
import { parse } from 'node:url'
import { format } from 'node:util'
import fc from 'fast-check'
import baseline from 'express-baseline'
import request from 'supertest'
import express from '../..'
import { configureRouter } from '../../lib/router/lib/configure'
import Layer from '../../lib/router/lib/layer'
import { requestChannel } from '../../lib/router/lib/tracing'
import { addLine, check, timeout } from '../property/support'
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

/** How many calls are on the stack. */
function stackDepth(): number {
  const { stackTraceLimit } = Error
  Error.stackTraceLimit = Infinity
  const { stack } = new Error('for its stack')
  Error.stackTraceLimit = stackTraceLimit
  return (stack as string).split('\n').length
}

const trace = async (router, url, method?) => (await run(router, url, method)).trace
const entered = async (router, url, method?) => (await run(router, url, method)).entered

function record(name, argument?) {
  return function (req, res, next) {
    addLine(req.trace, [name, req.method, req.baseUrl, req.url, req.originalUrl, JSON.stringify(req.params)].join(' '))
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
    // middleware for every path, which each router can start with
    const guard = fc.oneof(
      { weight: 6, arbitrary: fc.constant(undefined) },
      { weight: 5, arbitrary: fc.constant('next') },
      { weight: 1, arbitrary: fc.constantFrom('later', 'catch', 'base', 'route', 'router', 'error') }
    )
    const options = fc.record({
      guard,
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
          addLine(req.trace, name + ' param ' + value)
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
          addLine(req.trace, name + ' caught ' + err.message)
          next()
        })
      }
    }

    function failure(argument) {
      return argument === 'error' ? new Error('failed') : argument
    }

    /** Middleware that does `kind` for every path. */
    function guardOf(kind, name) {
      const note = record(name + ' ' + kind, failure(kind === 'route' || kind === 'router' ? kind : undefined))
      if (kind === 'catch') return (err, req, res, next) => note(req, res, next)
      if (kind === 'later') return (req, res, next) => note(req, res, () => void setImmediate(next))
      if (kind === 'error') return record(name, new Error(name + ' failed'))
      if (kind === 'base') {
        return function (req, res, next) {
          req.baseUrl += '/base'
          note(req, res, next)
        }
      }
      return note
    }

    function build(Router, { options, layers }, name, routers) {
      const router = Router(options)
      routers.push(router)
      if (options.guard) router.use(guardOf(options.guard, name))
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
              // #4059 takes whitespace, which no request has, for a rewritten URL too, and with
              // path-to-regexp 9 a route for / doesn't answer //
              if (!different && !/\s|\/\/(\?|$)/.test(url)) {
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
        addLine(req.trace, 'guard')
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

    it('when they have middleware for the path', async function () {
      const { router, inner } = siblings()
      inner[0].use('/c', record('use'))
      assert.strictEqual(await entered(router, '/api/c'), 2)
      assert.strictEqual(await entered(router, '/api/b'), 1)
    })

    it('when a middleware changed req.baseUrl, which going in and out puts back', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].flatMap((Router: any) =>
          ['/api', '/'].map(async function (path) {
            const outer = Router()
            outer.use(function (req, res, next) {
              req.baseUrl = '/shop'
              next()
            })
            for (const router of siblings(Router, path).inner) outer.use(path, router)
            outer.use(record('after'))
            return trace(outer, '/api/d')
          })
        )
      )
      assert.deepStrictEqual(ran.slice(0, 2), ran.slice(2))
      assert.strictEqual(ran[0]![0], 'after GET  /api/d /api/d {}')
      assert.strictEqual(ran[1]![0], 'after GET /shop /api/d /api/d {}')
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
            addLine(req.trace, 'param ' + value)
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

    it('after an error, which takes a turn of the event loop', async function () {
      for (const Router of [express.Router, baseline.Router] as any[]) {
        const router = Router()
        router.use((req, res, next) => next(new Error('failed')))
        for (const name of ['a', 'b']) router.use('/api', Router().get('/' + name, assert.fail))
        for (const [url, atOnce] of [
          ['/api/d', false],
          ['/other', true]
        ]) {
          const order: string[] = []
          const ended = new Promise<void>((resolve) =>
            router({ method: 'GET', url, headers: {} }, {}, (err) => resolve(void order.push(err.message)))
          )
          order.push('returned')
          await ended
          assert.deepStrictEqual(order, atOnce ? ['failed', 'returned'] : ['returned', 'failed'], url as string)
        }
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

  describe('with only middleware for the path', function () {
    /** Mount `count` routers at `path`: with fewer than four to pass through, a request goes into each. */
    function quiet(Router: any, router, { path = '/api' as unknown, options = {} as object, count = 4 } = {}) {
      for (let i = 0; i < count; i++) {
        const mounted = Router(options)
        mounted.use((req, res, next) => next())
        mounted.get('/quiet' + i, record('quiet'))
        router.use(path, mounted)
      }
    }

    /**
     * Routers `a`, `b` and `c`, behind some quiet ones, each with `middleware(name)` before its
     * routes: the same handlers run as on 5.3.0, and `url` goes into `count` routers, once `change`
     * has been made to them.
     */
    async function passed(
      middleware: (name: string, router) => unknown,
      count: number,
      { url = '/api/c', path = '/api' as unknown, options = {} as object, change = (_siblings) => {}, front = 4 } = {}
    ) {
      const [ours, theirs] = [express.Router, baseline.Router].map(function (Router: any) {
        const router = Router()
        quiet(Router, router, { path, options, count: front })
        const inner = ['a', 'b', 'c'].map(function (name) {
          const mounted = Router(options)
          mounted.use(middleware(name, mounted))
          mounted.get('/' + name, record(name))
          mounted.get('/' + name + '/:id', record(name + ' id'))
          router.use(path, mounted)
          return mounted
        })
        change({ router, inner })
        return router
      })
      const original = await trace(theirs, url)
      assert.deepStrictEqual(await run(ours, url), { trace: original, entered: count })
      return original
    }

    const guard = (name) => record(name)

    const names = (lines: string[]) => lines.map((line) => line.split(' ')[0]).join(' ')

    it('run that and nothing else', async function () {
      assert.strictEqual(names(await passed(guard, 1)), 'a b c c done')
      assert.strictEqual(names(await passed(guard, 0, { url: '/api/d?x=/a' })), 'a b c done')
      assert.strictEqual(names(await passed(guard, 1, { url: '/api/c/7/8' })), 'a b c done')
    })

    it('when there are at least four to pass through', async function () {
      assert.strictEqual(names(await passed(guard, 0, { url: '/api/d', front: 1 })), 'a b c done')
      assert.strictEqual(names(await passed(guard, 3, { url: '/api/d', front: 0 })), 'a b c done')
      assert.strictEqual(names(await passed(guard, 1, { front: 2 })), 'a b c c done')
      assert.strictEqual(names(await passed(guard, 4, { front: 1 })), 'a b c c done')
      // and not after the first one with a route that starts like the path
      assert.strictEqual(names(await passed(guard, 3, { url: '/api/a/7' })), 'a a b c done')
      // the mount path itself
      for (const url of ['/api', '/api/']) {
        const change = ({ inner }) => inner[1].get('/', record('root'))
        assert.strictEqual(names(await passed(guard, 7, { url, change })), 'a b root c done')
      }
      assert.strictEqual(names(await passed(guard, 7, { path: '/', url: '/' })), 'a b c done')
    })

    it('up to one whose route starts like the path, or with anything', async function () {
      const route = (path) => ({
        url: '/api/x/7',
        change: ({ inner }) => inner[2].get(path, record('route'))
      })
      for (const path of ['/x/:id', '/X/:id', '/x{/:id}', '/x/*rest', ['/y', '/x/7']]) {
        assert.strictEqual(names(await passed(guard, 1, route(path))), 'a b c route done', String(path))
      }
      for (const path of ['/:any/:id', '/*any', '/{:any/}7', '/x:id', '/ü', '/\\x/y']) {
        await passed(guard, 1, route(path))
      }
      assert.strictEqual(names(await passed(guard, 0, route('/y/:id'))), 'a b c done')
      assert.strictEqual(names(await passed(guard, 0, route('/xy/:id'))), 'a b c done')
      assert.strictEqual(names(await passed(guard, 0, route('/'))), 'a b c done')
    })

    it('on the way to another path, after a middleware between them changed it', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(function (Router: any) {
          const router = Router()
          for (const name of ['a', 'b']) {
            const mounted = Router()
            mounted.use(record(name))
            mounted.get('/x', record(name + ' /x'))
            router.use('/api', mounted)
            if (name === 'b') continue
            router.use(function (req, res, next) {
              req.url = '/api/x'
              next()
            })
            quiet(Router, router)
          }
          return run(router, '/api/d')
        })
      )
      assert.deepStrictEqual(ran[0]!.trace, ran[1]!.trace)
      assert.strictEqual(names(ran[0]!.trace), 'a b b done')
      assert.deepStrictEqual([ran[0]!.entered, ran[1]!.entered], [1, 6])
    })

    it('at "/", and at a path in another case', async function () {
      assert.strictEqual(names(await passed(guard, 1, { path: '/', url: '/c' })), 'a b c c done')
      assert.strictEqual(names(await passed(guard, 1, { url: '/API/c' })), 'a b c c done')
    })

    it('one after another without leaving the path they are mounted at', async function () {
      const router = express.Router()
      quiet(express.Router, router)
      for (const name of ['a', 'b', 'none', 'c']) {
        const mounted = express.Router()
        if (name !== 'none') mounted.use(record(name))
        mounted.get('/' + name, record(name))
        router.use('/api', mounted)
      }
      let set = 0
      const req = { method: 'GET', headers: {}, trace: [] as string[], originalUrl: '/api/d' }
      let url = '/api/d'
      Object.defineProperty(req, 'url', {
        get: () => url,
        set(value) {
          set++
          url = value
        }
      })
      await new Promise((resolve) => (router as any)(req, {}, resolve))
      assert.strictEqual(req.trace.length, 3)
      assert.strictEqual(set, 2, 'req.url is set on the way in and on the way out')
      assert.strictEqual(url, '/api/d')
    })

    it('with other layers in between, and at two paths', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(function (Router: any) {
          const router = Router()
          const five = (path) => [path, path, path, path, path]
          for (const [i, path] of [...five('/api'), ...five('/api/c')].entries()) {
            const mounted = Router()
            mounted.use(record('use' + i))
            // the last one has the route
            mounted.get(i === 9 ? '/d' : '/x', record('route'))
            router.use(path, mounted)
            if (i % 2) router.use(record('between'))
          }
          return run(router, '/api/c/d')
        })
      )
      assert.deepStrictEqual(ran[0]!.trace, ran[1]!.trace)
      assert.strictEqual(
        names(ran[0]!.trace),
        'use0 use1 between use2 use3 between use4 use5 between use6 use7 between use8 use9 route between done'
      )
      assert.deepStrictEqual([ran[0]!.entered, ran[1]!.entered], [1, 10])
    })

    it('that runs more than one, some of them later', async function () {
      const later = (name) => (req, res, next) => record(name)(req, res, () => void setImmediate(next))
      const more = (name, router) => {
        router.use(record(name + '1'))
        return later(name + '2')
      }
      assert.strictEqual(names(await passed(more, 1)), 'a1 a2 b1 b2 c1 c2 c done')
    })

    it('that ends the request', async function () {
      const end = (name) => (req, res, next) => (name === 'b' ? res.end('by b') : record(name)(req, res, next))
      assert.strictEqual(names(await passed(end, 0)), 'a answered')
    })

    it('that is an error handler, or fails', async function () {
      const caught = (name, router) => {
        router.use(record(name, name === 'b' ? new Error('failed') : undefined))
        router.use(record(name + ' skipped'))
        return function (err, req, res, next) {
          addLine(req.trace, name + ' caught ' + err.message)
          next(name === 'b' ? err : undefined)
        }
      }
      const ran = await passed(caught, 0)
      assert.strictEqual(names(ran), 'a a b b error')
      const fails = (name) => () => {
        throw new Error(name)
      }
      assert.deepStrictEqual(await passed(fails, 0), ['error a'])
      assert.deepStrictEqual(await passed((name) => async () => fails(name)(), 0), ['error a'])
    })

    it('that leaves the router, or skips a route', async function () {
      const leave = (name, router) => {
        router.use(record(name, name === 'b' ? 'route' : 'router'))
        return record(name + '2')
      }
      assert.strictEqual(names(await passed(leave, 1)), 'a b b2 c done')
    })

    it('that changes req.params, with and without those of the router around them', async function () {
      const params = (name) => (req, res, next) => {
        // the names too: JSON leaves out one without a value
        record(name + '(' + Object.keys(req.params) + ')')(req, res, () => {})
        req.params[name] = name
        next()
      }
      for (const mergeParams of [false, true]) {
        const ran = await Promise.all(
          [express.Router, baseline.Router].map(function (Router: any) {
            const outer = Router()
            const router = Router({ mergeParams: true })
            quiet(Router, router)
            for (const name of ['a', 'b', 'c']) {
              const mounted = Router({ mergeParams })
              mounted.use(params(name))
              mounted.get('/' + name, record(name))
              router.use('/api', mounted)
            }
            router.use(record('after'))
            outer.use('/:org', router)
            return trace(outer, '/acme/api/d')
          })
        )
        assert.deepStrictEqual(ran[0], ran[1])
        assert.match(ran[0]![1]!, mergeParams ? /{"org":"acme"}$/ : /{}$/)
        assert.match(ran[0]![3]!, /^after .*{"org":"acme"}$/)
      }
    })

    it('that rewrites the URL: the request goes on in that router', async function () {
      const rewrite = (paths) => (name, router) => {
        router.use(function (req, res, next) {
          if (name === 'b') {
            req.url = '/b/7'
            req.baseUrl += '/en'
          }
          next()
        })
        for (const path of paths) router.use(path, record('under'))
        return record(name)
      }
      // and then goes into c, one router behind it being too few to pass through
      const ran = await passed(rewrite([]), 1)
      assert.strictEqual(names(ran), 'a b b c done')
      assert.match(ran[2]!, /^b id GET \/api\/en \/b\/7 .*{"id":"7"}$/)

      const under = await passed(rewrite(['/b']), 1)
      assert.strictEqual(names(under), 'a under b b under c done')
      assert.match(under[1]!, /^under GET \/api\/b \/7 /)
    })

    it('after one that writes the same path in another way', async function () {
      // url.parse() reads each as "/api/d", and "\\d " after the mount path as "//d"
      for (const url of ['/api\\d ', '/api/d ', '/api/d']) {
        const ran = await Promise.all(
          [express.Router, baseline.Router].map(function (Router: any) {
            const router = Router()
            quiet(Router, router)
            for (const name of ['a', 'b', 'c']) {
              const mounted = Router()
              mounted.use(record(name))
              mounted.use('//d', record(name + ' //d'))
              mounted.get('/d//', record(name + ' /d//'))
              router.use('/api', mounted)
              router.use(function (req, res, next) {
                req.url = url
                next()
              })
            }
            return trace(router, '/api/d')
          })
        )
        assert.deepStrictEqual(ran[0], ran[1])
      }
    })

    it('that calls next() twice: no route runs twice', async function () {
      const twice = (url) => (name) =>
        function (req, res, next) {
          record(name)(req, res, () => {})
          if (name === 'b' && url) req.url = url
          next()
          next()
        }
      for (const url of [undefined, '/b/7']) {
        const ran = await Promise.all(
          [express.Router, baseline.Router].map(async function (Router: any) {
            const router = Router()
            quiet(Router, router)
            for (const name of ['a', 'b', 'c']) {
              const mounted = Router()
              mounted.use(twice(url)(name))
              mounted.get('/b/:id', record(name + ' id'))
              router.use('/api', mounted)
            }
            const req = { method: 'GET', url: '/api/d', headers: {}, trace: [] as string[] }
            router(req, {}, () => req.trace.push('done'))
            // the second calls wait for the next turns
            for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
            return req.trace
          })
        )
        assert.deepStrictEqual(ran[0], ran[1])
        assert.strictEqual(ran[0]!.filter((line) => line.startsWith('b id')).length, url ? 1 : 0)
      }
    })

    it('that adds a route, or reads the layers: the request goes on in that router', async function () {
      const adds = (name, router) =>
        function (req, res, next) {
          record(name)(req, res, () => {})
          if (name === 'b') router.get('/c', record('added'))
          next()
        }
      assert.strictEqual(names(await passed(adds, 1)), 'a b added c c done')

      // a layer that it can change once it has it
      const reads = (name, router) =>
        function (req, res, next) {
          record(name)(req, res, () => {})
          if (name === 'b') router.stack[1].handle = router.stack[1].match = () => next(new Error('changed'))
          next()
        }
      assert.strictEqual((await passed(reads, 0)).at(-1), 'error changed')
    })

    it('whose matchers configureRouter rebuilds', async function () {
      const strict = { caseSensitive: false, strict: true, strictMount: false }
      for (const during of [false, true]) {
        const outer = express.Router()
        let rebuild = false
        quiet(express.Router, outer)
        const [, last] = ['a', 'b'].map(function (name) {
          const mounted = express.Router({ strict: true })
          mounted.use(function (req, res, next) {
            if (rebuild && name === 'b') configureRouter(mounted as any, { ...strict, strict: false })
            record('use-' + name)(req, res, next)
          })
          mounted.get('/' + name + '/', record(name))
          outer.use('/api', mounted)
          return mounted
        })
        assert.strictEqual(names(await trace(outer, '/api/b')), 'use-a use-b done')
        // whatever the settings, `/api/b` is for the router that has "/b/"
        assert.strictEqual(await entered(outer, '/api/b'), 1)
        assert.strictEqual(await entered(outer, '/api/c'), 0)

        if (during) rebuild = true
        else configureRouter(last as any, { ...strict, strict: false })
        assert.strictEqual(names(await trace(outer, '/api/b')), 'use-a use-b b done')
      }
    })

    it('that reads the layers of the router around them', async function () {
      const reads = (name) =>
        function (this: unknown, req, res, next) {
          record(name)(req, res, () => {})
          if (name === 'a') req.outer.stack[1].handle = record('instead')
          next()
        }
      const change = ({ router }) =>
        router.use(function (req, res, next) {
          next()
        })
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(async function (Router: any) {
          const router = Router()
          router.use(function (req, res, next) {
            req.outer = { stack: { 1: {} } }
            Object.defineProperty(req.outer, 'stack', { get: () => router.stack.slice(5) })
            next()
          })
          quiet(Router, router)
          for (const name of ['a', 'b', 'c']) {
            const mounted = Router()
            mounted.use(reads(name))
            mounted.get('/' + name, record(name))
            router.use('/api', mounted)
          }
          change({ router })
          return names(await trace(router, '/api/c'))
        })
      )
      assert.deepStrictEqual(ran, ['a instead c c done', 'a instead c c done'])
    })

    it('when a subscriber to the tracing channel comes during the request', async function () {
      const counts: number[] = []
      for (const tried of [false, true]) {
        const router = express.Router()
        let traced = 0
        const onStart = () => void traced++
        quiet(express.Router, router)
        for (const name of ['a', 'b', 'c', 'd']) {
          const mounted = express.Router()
          mounted.use(function (req, res, next) {
            if (name === 'b') requestChannel.start.subscribe(onStart)
            record(name)(req, res, next)
          })
          mounted.use(record(name + '2'))
          mounted.get('/' + name, record(name))
          router.use('/api', mounted)
        }
        if (tried) touch(router)
        try {
          assert.strictEqual(names(await trace(router, '/api/d')), 'a a2 b b2 c c2 d d2 d done')
        } finally {
          requestChannel.start.unsubscribe(onStart)
        }
        counts.push(traced)
      }
      // c and d are entered with a subscriber
      assert.strictEqual(counts[0], counts[1])
      assert.ok(counts[0]! >= 5, String(counts[0]))
    })

    it('that fails just after a subscriber to the tracing channel came: nothing else is blamed', async function () {
      const seen: string[][] = []
      for (const tried of [false, true]) {
        const blamed: string[] = []
        const onError = (ctx) => void blamed.push(ctx.layer.name)
        const inner = express.Router()
        quiet(express.Router, inner)
        for (const name of ['a', 'b', 'c', 'd']) {
          const mounted = express.Router()
          mounted.use(function (req, res, next) {
            if (name === 'b') requestChannel.error.subscribe(onError)
            record(name, name === 'b' ? new Error('no') : undefined)(req, res, next)
          })
          mounted.get('/' + name, record(name))
          inner.use('/api', mounted)
        }
        if (tried) touch(inner)
        const router = express.Router()
        router.use(function forwards(req, res, next) {
          inner(req, res, next)
        })
        router.use(function handles(err, req, res, next) {
          next(err)
        })
        try {
          assert.deepStrictEqual((await trace(router, '/api/d')).at(-1), 'error no')
        } finally {
          requestChannel.error.unsubscribe(onError)
        }
        seen.push(blamed)
      }
      assert.deepStrictEqual(seen, [[], []])
    })

    it('with one of them changed by the middleware of another', async function () {
      const changes = {
        'gets a route': ({ c }) => c.get('/d', record('added')),
        'gets another handle'({ c }) {
          const { handle } = c
          c.handle = function (req) {
            addLine(req.trace, 'wrapped')
            return handle.apply(this, arguments)
          }
        },
        'gets other layers'({ c, spare }) {
          c.stack = spare.stack
        }
      }
      for (const [what, change] of Object.entries(changes)) {
        const ran = await Promise.all(
          [express.Router, baseline.Router].map(async function (Router: any) {
            const router = Router()
            const inner: any = { spare: Router() }
            inner.spare.use(record('spare'))
            inner.spare.get('/d', record('spare'))
            quiet(Router, router)
            for (const name of ['a', 'b', 'c', 'd']) {
              const mounted = (inner[name] = Router())
              mounted.use(function (req, res, next) {
                if (name === 'a' && req.change) change(inner)
                record(name)(req, res, next)
              })
              mounted.get('/' + name, record(name))
              router.use('/api', mounted)
            }
            await trace(router, '/api/d')
            const req = { method: 'GET', url: '/api/d', headers: {}, trace: [] as string[], change: true }
            await new Promise((resolve) => router(req, {}, resolve))
            return req.trace
          })
        )
        assert.deepStrictEqual(ran[0], ran[1], what)
        assert.match(names(ran[0]!), /^a b (c added|wrapped c|spare spare) d d$/, what)
      }
    })

    it('that reads or changes req.next, req.originalUrl and req.baseUrl', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(async function (Router: any) {
          const lines: string[] = []
          const note = (name, change?: (req) => void) =>
            function (req, res, next) {
              addLine(lines, [name, req.next === next, req.originalUrl, req.baseUrl, req.url].join(' '))
              change?.(req)
              next()
            }
          const router = Router()
          router.use(note('first', (req) => (req.originalUrl = '')))
          router.use(note('base', (req) => (req.baseUrl = '/shop')))
          const mount = (path, name, ...middleware) => {
            const mounted = Router()
            if (middleware.length !== 0) mounted.use(middleware)
            mounted.get('/' + name, note(name))
            router.use(path, mounted)
          }
          quiet(Router, router, { path: '/' })
          mount(
            '/',
            'root 1',
            note('root 1'),
            note('root 1b', (req) => (req.baseUrl = '/other'))
          )
          mount('/', 'root 2', note('root 2'))
          mount('/api', 'plain 1')
          mount('/api', 'plain 2')
          mount('/', 'root 3', note('root 3'))
          quiet(Router, router)
          mount('/api', 'a', note('a 1'), note('a 2'))
          mount(
            '/api',
            'b',
            note('b 1', (req) => (req.url = '/rewritten')),
            note('b 2')
          )
          router.use(note('last'))
          await trace(router, '/api/d')
          return lines
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
      assert.ok(
        ran[0]!.every((line) => line.includes(' true ')),
        ran[0]!.join()
      )
    })

    it('that goes on after the request was let out twice: req.next stays as it is', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(async function (Router: any) {
          const lines: string[] = []
          const router = Router()
          router.use(function (req, res, next) {
            next()
            next()
          })
          quiet(Router, router)
          for (const name of ['a', 'b']) {
            const mounted = Router()
            if (name === 'a') {
              mounted.use((req, res, next) => void setImmediate(() => setImmediate(() => setImmediate(next))))
            }
            mounted.use(function (req, res, next) {
              addLine(lines, [name, req.next === next, req.url].join(' '))
              next()
            })
            mounted.get('/' + name, record(name))
            router.use('/api', mounted)
          }
          const req = { method: 'GET', url: '/api/d', headers: {} }
          router(req, {}, () => lines.push('done'))
          for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
          return lines
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
      assert.ok(ran[0]!.includes('a false /api/d'), ran[0]!.join())
    })

    it('that leaves with next("router"), or comes last: the request takes a turn of the event loop', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(async function (Router: any) {
          const seen: string[] = []
          for (const leave of [undefined, 'router']) {
            const router = Router()
            quiet(Router, router)
            for (const name of ['a', 'b']) {
              const mounted = Router()
              if (leave) mounted.use(record(name, leave))
              mounted.get('/' + name, record(name))
              if (!leave) mounted.use(record(name))
              router.use('/api', mounted)
            }
            const req = { method: 'GET', url: '/api/d', headers: {}, trace: [] as string[] }
            const ended = new Promise((resolve) => router(req, {}, resolve))
            seen.push(names(req.trace))
            await ended
            seen.push(names(req.trace))
          }
          return seen
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
      assert.deepStrictEqual(ran[0], ['a', 'a b', 'a', 'a b'])
    })

    it('in more than a stack takes', async function () {
      // How deep the stack gets, not whether it overflows: the tests run in
      // worker threads, whose stack takes four times as much
      let deepest = 0
      let ran = 0
      const middleware: express.RequestHandler = (req, res, next) => {
        if (++ran % 250 === 0) deepest = Math.max(deepest, stackDepth())
        next()
      }

      const router = express.Router()
      for (let i = 0; i < 3000; i++) {
        const mounted = express.Router()
        mounted.use(middleware)
        mounted.get('/a', record('a'))
        router.use('/api', mounted)
      }
      assert.deepStrictEqual(await trace(router, '/api/d'), ['done'])
      assert.strictEqual(ran, 3000)
      assert.ok(deepest > 0 && deepest < 1000, `${deepest} calls deep in 3000 routers`)

      const one = express.Router()
      for (let i = 0; i < 6000; i++) one.use(middleware)
      one.get('/a', record('a'))
      deepest = 0
      const around = express.Router()
      around.use('/api', one)
      for (const name of ['b', 'c', 'e', 'f']) {
        const mounted = express.Router()
        mounted.use(record(name + '1'))
        mounted.get('/' + name, record(name))
        around.use('/api', mounted)
      }
      const through = await run(around, '/api/d')
      assert.strictEqual(names(through.trace), 'b1 c1 e1 f1 done')
      assert.strictEqual(through.entered, 0)
      assert.strictEqual(ran, 9000)
      assert.ok(deepest > 0 && deepest < 1000, `${deepest} calls deep in one router`)
    }, 20000)

    it('for a request that a middleware made an OPTIONS one, and another gave a path with a route', async function () {
      const ran = await Promise.all(
        [express, baseline].map(async function (express: any) {
          const app = express()
          const lines: string[] = []
          for (const name of ['a', 'b', 'c', 'd', 'e']) {
            const mounted = express.Router()
            mounted.use(function (req, res, next) {
              addLine(lines, `${name} ${req.method} ${req.url}`)
              if (name === 'a') req.method = 'OPTIONS'
              if (name === 'b') req.url = '/x'
              next()
            })
            mounted.get('/x', (req, res) => res.send(name))
            app.use(mounted)
          }
          const { status, text, headers } = await request(app).get('/none')
          return { lines, status, text, allow: headers.allow }
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
      // b's own answer: no router after it is asked
      assert.deepStrictEqual(ran[0]!.lines, ['a GET /none', 'b OPTIONS /none'])
      assert.strictEqual(ran[0]!.allow, 'GET, HEAD')
    })

    it('for a request that one middleware gave a path with a route and made an OPTIONS one', async function () {
      const ran = await Promise.all(
        [express, baseline].map(async function (express: any) {
          const app = express()
          const lines: string[] = []
          for (const name of ['a', 'b', 'c', 'd', 'e']) {
            const mounted = express.Router()
            mounted.use(function (req, res, next) {
              addLine(lines, `${name} ${req.method} ${req.url}`)
              if (name === 'b') {
                req.method = 'OPTIONS'
                req.url = '/x'
              }
              next()
            })
            if (name === 'c') mounted.post('/x', (req, res) => res.send(name))
            else mounted.get('/x', (req, res) => res.send(name))
            app.use(mounted)
          }
          const { status, text, headers } = await request(app).get('/none')
          return { lines, status, text, allow: headers.allow }
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
      // b was entered with a GET, so the answer is c's
      assert.deepStrictEqual(ran[0]!.lines, ['a GET /none', 'b GET /none', 'c OPTIONS /x'])
      assert.strictEqual(ran[0]!.allow, 'POST')
    })

    it('and leaves the router around them on the next turn, when one of them comes last', async function () {
      for (const last of ['/x', undefined, 'app', '/other', 'route']) {
        const ran = await Promise.all(
          [express, baseline].map(async function (express: any) {
            const app = express()
            const around = express.Router()
            around.use(function (req, res, next) {
              next()
              req.late = true
            })
            for (const name of ['/b', '/c']) around.use('/a', express.Router().get(name, assert.fail))
            if (last === 'app') around.use('/a', express().get('/d', assert.fail))
            else if (last === 'route') around.get('/d', assert.fail)
            else if (last) around.use(last, express.Router().get('/d', assert.fail))
            app.use(around)
            app.use((req, res) => res.json({ late: req.late === true }))
            return (await request(app).get('/a/none')).text
          })
        )
        assert.strictEqual(ran[0], ran[1], `last: ${last}`)
        // a layer whose path doesn't match isn't gone into
        assert.strictEqual(ran[0], `{"late":${last === undefined || last === 'app'}}`, `last: ${last}`)
      }
    })

    it('for OPTIONS, which answers with the methods of the routes it comes to', async function () {
      const router = express.Router()
      quiet(express.Router, router)
      for (const name of ['a', 'b']) {
        const mounted = express.Router()
        mounted.use(record(name))
        mounted.get('/' + name, record(name))
        router.use('/api', mounted)
      }
      assert.strictEqual(await entered(router, '/api/d', 'OPTIONS'), 6)
      assert.strictEqual(await entered(router, '/api/d'), 0)
    })

    it('mounted at the same path with and without its case', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(function (Router: any) {
          const router = Router()
          quiet(Router, router)
          for (const name of ['a', 'b', 'c']) {
            const mounted = Router()
            mounted.use(record(name))
            mounted.get('/' + name, record(name))
            router.caseSensitive = name === 'b'
            router.use('/api', mounted)
          }
          return trace(router, '/API/d')
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
      assert.strictEqual(names(ran[0]!), 'a c done')
    })

    it('when a request with a host in its URL is given one without', async function () {
      const ran = await Promise.all(
        [express.Router, baseline.Router].map(function (Router: any) {
          const router = Router()
          router.use(function (req, res, next) {
            req.url = '/api/d'
            next()
          })
          quiet(Router, router)
          for (const name of ['a', 'b', 'c']) {
            const mounted = Router()
            mounted.use(record(name))
            // "/" is left of the URL, not "/d"
            mounted.get('/', record(name + '/'))
            router.use('/api', mounted)
          }
          return trace(router, 'http://h/x')
        })
      )
      assert.deepStrictEqual(ran[0], ran[1])
    })

    it('with a host in the URL, or a URL that is not as its path', async function () {
      for (const url of ['http://h/api/d', '/api//d', '/api/d#x']) {
        const router = express.Router()
        quiet(express.Router, router)
        for (const name of ['a', 'b']) {
          const mounted = express.Router()
          mounted.use(record(name))
          mounted.get('/' + name, record(name))
          router.use('/api', mounted)
        }
        const { trace: ran, entered: count } = await run(router, url)
        assert.strictEqual(names(ran), 'a b done')
        // our router drops a fragment as it starts
        assert.strictEqual(count, url.endsWith('#x') ? 0 : 6, url)
      }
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
