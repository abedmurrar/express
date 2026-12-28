// Not from upstream. The router looks at the layers its path index skips only
// once something outside it has read or changed `router.stack`
// (src/router/lib/stack-watch.ts), so every way to do either has to be noticed: a
// changed layer that is skipped could be an auth check. Random changes, before a
// request and in the middle of one, are made to a router of Express 5.3.0 too, and
// the same handlers have to run. And `router.stack` has to look as it does there.

import assert from 'node:assert'
import { inspect } from 'node:util'
import fc from 'fast-check'
import baseline from 'express-baseline'
import express from '../..'
import Layer from '../../lib/router/lib/layer'
import { requestChannel } from '../../lib/router/lib/tracing'
import { watchOf } from '../../lib/router/lib/stack-watch'
import { check, timeout } from '../property/support'

const ROUTES = 12
const { PROPERTY_RUNS } = process.env
const RUNS = PROPERTY_RUNS ? Number(PROPERTY_RUNS) : 300

/** The handlers `router` runs for `url`. */
function run(router, url): Promise<string[]> {
  return new Promise(function (resolve) {
    const trace: string[] = []
    try {
      router({ method: 'GET', url, headers: {}, trace }, {}, function (err) {
        resolve(trace.concat(err ? 'error ' + err.message : 'done'))
      })
    } catch (err) {
      resolve(trace.concat('threw ' + (err as Error).message))
    }
  })
}

function record(name) {
  return function (req, res, next) {
    req.trace.push(name + ' ' + JSON.stringify(req.params))
    next()
  }
}

/** A router with a route at /r0 to /r11 and one below each. */
function literalRouter(Router: any = express.Router, name = 'r') {
  const router = Router()
  for (let i = 0; i < ROUTES; i++) router.get('/r' + i, record(name + i))
  for (let i = 0; i < ROUTES; i++) router.get('/r' + i + '/:id', record(name + i + ' id'))
  return router
}

/** What a literalRouter runs for `url`, one of its paths or one below, as long as nothing changed it. */
function unchanged(url) {
  const [, name, id] = url.split('/')
  return [name + (id ? ' id ' : ' ') + JSON.stringify(id ? { id } : {}), 'done']
}

const touched = (router) => (watchOf(router) as any).touched

describe('a watched router.stack', function () {
  describe('runs the handlers Express 5.3.0 runs', function () {
    this.timeout(timeout(RUNS, 60))

    const position = fc.nat({ max: 1000 })
    const change = fc.record({
      // how the change gets its layer
      by: fc.constantFrom('index', 'descriptor', 'iterator', 'find', 'values'),
      what: fc.constantFrom(
        'matchers',
        'match',
        'handle',
        'swap',
        'replace',
        'define',
        'remove',
        'reverse',
        'shorten',
        'push',
        'copy',
        'keep',
        'change kept',
        'route'
      ),
      during: fc.boolean(),
      a: position,
      b: position
    })

    function subject(Router) {
      const router = Router()
      const spare = literalRouter(Router, 'spare')
      // taken now, so that a later change reads nothing from the router
      const layers = [...spare.stack]
      const kept: any[] = []
      let pending: any

      function take(at, by) {
        const { stack } = router
        if (by === 'descriptor') return (Object.getOwnPropertyDescriptor(stack, String(at)) as any).value
        if (by === 'iterator') return [...stack][at]
        if (by === 'find') return stack.find((layer, i) => i === at)
        if (by === 'values') return Object.values(stack)[at]
        return stack[at]
      }

      function apply({ what, by, a, b }) {
        const { stack } = router
        const other = layers[b % layers.length]
        // the first layer makes the changes, so it stays where it is
        const at = 1 + (a % (stack.length - 1))
        const to = 1 + (b % (stack.length - 1))
        if (what === 'matchers') {
          const layer = take(at, by)
          layer.keys = other.keys
          layer.matchers = other.matchers
        } else if (what === 'match') {
          take(at, by).match = function (path) {
            this.params = {}
            this.path = path
            return true
          }
        } else if (what === 'handle') {
          const layer = take(at, by)
          if (!layer.route) layer.handle = record('changed')
          else layer.route.stack[0].handle = record('changed')
        } else if (what === 'swap') {
          const layer = take(at, by)
          stack[at] = stack[to]
          stack[to] = layer
        } else if (what === 'replace') stack[at] = other
        else if (what === 'define')
          Object.defineProperty(stack, at, { value: other, writable: true, enumerable: true, configurable: true })
        else if (what === 'remove' && stack.length > 10) stack.splice(at, 1)
        else if (what === 'reverse') stack.push(...stack.splice(1).reverse())
        else if (what === 'shorten' && stack.length > 10) stack.length--
        else if (what === 'push') stack.push(other)
        else if (what === 'copy') router.stack = stack.slice()
        else if (what === 'keep') kept.push(take(at, by))
        else if (what === 'change kept' && kept.length) {
          const layer = kept[a % kept.length]
          layer.keys = other.keys
          layer.matchers = other.matchers
        } else if (what === 'route') router.get('/r' + (b % ROUTES), record('added'))
      }

      router.use(function first(req, res, next) {
        if (pending) apply(pending)
        pending = undefined
        next()
      })
      for (let i = 0; i < ROUTES; i++) router.get('/r' + i, record('r' + i))
      for (let i = 0; i < ROUTES; i++) router.get('/r' + i + '/:id', record('r' + i + ' id'))

      return async function step(change, urls) {
        if (change.during) pending = change
        else apply(change)
        const traces: string[][] = []
        for (const url of urls) traces.push(await run(router, url))
        return traces
      }
    }

    it('after random changes, before and during requests', async function () {
      const url = fc.tuple(fc.nat({ max: ROUTES - 1 }), fc.boolean()).map(([i, id]) => '/r' + i + (id ? '/x' : ''))
      const steps = fc.array(fc.tuple(change, fc.array(url, { minLength: 1, maxLength: 3 })), {
        minLength: 1,
        maxLength: 6
      })
      let changed = 0

      await check(
        fc.asyncProperty(steps, async function (steps) {
          const ours = subject(express.Router)
          const theirs = subject(baseline.Router)
          for (const [change, urls] of steps) {
            const expected = await theirs(change, urls)
            assert.deepStrictEqual(await ours(change, urls), expected)
            urls.forEach((url, i) => {
              if (String(expected[i]) !== String(unchanged(url))) changed++
            })
          }
        }),
        { numRuns: RUNS }
      )

      // most of the changes are ones a request can tell
      assert.ok(changed > RUNS, changed + ' requests saw a change')
    })
  })

  describe('notices', function () {
    const ways: Record<string, (stack: any, other: any) => unknown> = {
      'a layer read': (stack) => stack[3],
      'its length read': (stack) => stack.length,
      'a loop over it': (stack) => {
        for (const layer of stack) return layer
      },
      forEach: (stack) => stack.forEach(() => {}),
      'a copy': (stack) => stack.slice(),
      'a spread object': (stack) => ({ ...stack }),
      'Object.values': (stack) => Object.values(stack),
      'JSON.stringify': (stack) => JSON.stringify(stack, (key, value) => (key === '' ? value : undefined)),
      'a property descriptor': (stack) => Object.getOwnPropertyDescriptor(stack, '3'),
      'a layer written': (stack, other) => (stack[3] = other),
      'a layer defined': (stack, other) =>
        Reflect.defineProperty(stack, '3', { value: other, writable: true, enumerable: true, configurable: true }),
      'a layer deleted': (stack) => Reflect.deleteProperty(stack, '23'),
      'its length written': (stack) => Reflect.set(stack, 'length', 20),
      push: (stack, other) => stack.push(other),
      freeze: (stack) => Object.freeze(stack)
    }

    for (const [name, use] of Object.entries(ways)) {
      it(name, async function () {
        const router = literalRouter()
        const original = literalRouter(baseline.Router)
        assert.deepStrictEqual(await run(router, '/r3'), ['r3 {}', 'done'])
        assert.strictEqual(touched(router), false)
        use(router.stack, literalRouter(express.Router, 'other').stack[10])
        use(original.stack, literalRouter(baseline.Router, 'other').stack[10])
        assert.strictEqual(touched(router), true)
        for (const url of ['/r3', '/r10', '/r11/x']) {
          assert.deepStrictEqual(await run(router, url), await run(original, url))
        }
      })
    }

    it('a layer that a tool gets as `this` of a method it replaced', async function () {
      for (const method of ['handleRequest', 'handleError', 'match'] as const) {
        const router = literalRouter()
        const own = Layer.prototype[method] as any
        let kept: any
        ;(Layer.prototype as any)[method] = function () {
          if (this.route && this.route.path === '/r11') kept = this
          return own.apply(this, arguments)
        }
        try {
          await run(router, '/r11')
        } finally {
          ;(Layer.prototype as any)[method] = own
        }
        assert.strictEqual(touched(router), true, method)
        if (method === 'handleError') continue
        // and so a change to it later is seen
        kept.matchers = new Layer('/r3', {}, function () {}).matchers
        assert.deepStrictEqual(await run(router, '/r3'), ['r3 {}', 'r11 {}', 'done'], method)
      }
    })

    it('a layer that a subscriber to the tracing channel gets', async function () {
      const router = literalRouter()
      router.use('/last', record('last'))
      let kept: any
      const subscriber = {
        start(message) {
          kept = message.layer
        }
      }
      requestChannel.subscribe(subscriber as any)
      try {
        await run(router, '/last')
      } finally {
        requestChannel.unsubscribe(subscriber as any)
      }
      assert.strictEqual(touched(router), true)
      kept.matchers = new Layer('/r3', {}, function () {}).matchers
      assert.deepStrictEqual(await run(router, '/r3'), ['r3 {}', 'last {}', 'done'])
    })

    it('a `match` that a tool replaces in the middle of a request', async function () {
      const own = Layer.prototype.match as any
      const asked: string[] = []
      const router = express.Router() as any
      router.use(function (req, res, next) {
        ;(Layer.prototype as any).match = function (path) {
          asked.push(this.route.path)
          return own.call(this, path)
        }
        next()
      })
      for (let i = 0; i < ROUTES; i++) router.get('/r' + i, record('r' + i))
      try {
        assert.deepStrictEqual(await run(router, '/r11'), ['r11 {}', 'done'])
      } finally {
        ;(Layer.prototype as any).match = own
      }
      // every layer after it, as in Express 5.3.0, and none skipped
      assert.deepStrictEqual(
        asked,
        router.stack.slice(1).map((layer) => layer.route.path)
      )
    })

    it('a change made while a request waits in a handler', async function () {
      const router = express.Router() as any
      let go: any
      router.use((req, res, next) => (go = next))
      for (let i = 0; i < ROUTES; i++) router.get('/r' + i, record('r' + i))
      const answer = run(router, '/r11')
      router.stack[5].matchers = router.stack[ROUTES].matchers
      go()
      assert.deepStrictEqual(await answer, ['r4 {}', 'r11 {}', 'done'])
    })
  })

  describe("doesn't count what the router does itself", function () {
    it('adding routes, middleware, routers and error handlers, listing and requests', async function () {
      const router = literalRouter()
      const inner = literalRouter()
      const app = express()
      router.use('/inner', inner)
      router.use(record('all'))
      router.error(function (err, req, res, next) {
        next(err)
      })
      assert.throws(() => router.error(express()), { code: 'EXPRESS_ERR_ERROR_HANDLER_IS_ROUTER' })
      router.route('/route').all(record('route'))
      router.param('id', (req, res, next) => next())
      app.use(router)
      app.get('/app', record('app'))
      // 6.x: mounting an app gives its router the settings it inherits
      const parent = express()
      parent.enable('case sensitive routing')
      parent.use('/app', app)
      router.listRoutes()
      app.listRoutes()
      inspect(router, { depth: 5 })
      assert.deepStrictEqual(await run(router, '/r3/x'), ['r3 id {"id":"x"}', 'all {}', 'done'])
      assert.deepStrictEqual(await run(router, '/inner/r3'), ['r3 {}', 'all {}', 'done'])
      assert.deepStrictEqual([router, inner, app.router].map(touched), [false, false, false])
    })
  })

  it("follows a router that is given another router's stack", async function () {
    const router = literalRouter()
    const other = literalRouter(express.Router, 'other')
    router.stack = other.stack
    assert.strictEqual(watchOf(router), watchOf(other))
    assert.deepStrictEqual(await run(router, '/r3'), ['other3 {}', 'done'])
    // a route added to either is in both, as with one array
    router.get('/new', record('new'))
    assert.deepStrictEqual(await run(other, '/new'), ['new {}', 'done'])
    assert.strictEqual(touched(other), false)
    const { stack } = other
    stack[3] = stack[4]
    assert.deepStrictEqual(await run(router, '/r3'), ['done'])
    assert.deepStrictEqual(await run(router, '/r4'), ['other4 {}', 'other4 {}', 'done'])
  })

  it('lets a subscriber to the tracing channel see a router with an array of its own', async function () {
    const router = literalRouter()
    router.use('/last', function last(req, res, next) {
      next()
    })
    router.stack = router.stack.slice()
    assert.strictEqual(watchOf(router), undefined)
    const seen: string[] = []
    const subscriber = {
      start(message) {
        seen.push(message.layer.name)
      }
    }
    requestChannel.subscribe(subscriber as any)
    try {
      assert.deepStrictEqual(await run(router, '/last'), ['done'])
    } finally {
      requestChannel.unsubscribe(subscriber as any)
    }
    assert.deepStrictEqual(seen, ['last'])
  })

  it('looks as it does in Express 5.3.0', function () {
    // Node.js 26 prints a Proxy of an array as "Proxy([ ... ])", 22 and 24 as the array
    const print = (value, depth) => inspect(value, { depth }).replace(/Proxy\((\[.*\])\)/, '$1')
    const looks = [express, baseline].map(function (from) {
      const router = from.Router() as any
      router.use(function first() {})
      router.get('/a', function second() {})
      const { stack } = router
      return {
        keys: Object.keys(router),
        property: { ...Object.getOwnPropertyDescriptor(router, 'stack'), value: undefined },
        same: router.stack === stack && router.stack[0] === stack[0],
        isArray: Array.isArray(stack) && stack instanceof Array && Object.prototype.toString.call(stack),
        printed: print(router, 1).replace(/\(anonymous\)|router/g, ''),
        printedStack: print(stack, 0),
        names: stack.map((layer) => layer.name),
        entries: Object.entries(stack).map(([key, layer]: any) => key + layer.name),
        concat: ([] as any[]).concat(stack).length,
        has: ['0' in stack, '2' in stack, 'length' in stack],
        isPlain: Array.isArray(stack.filter(Boolean)) && stack.filter(Boolean).constructor === Array
      }
    })
    assert.deepStrictEqual(looks[0], looks[1])
  })
})
