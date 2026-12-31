// Router cases that no test reached, found by mutation testing: when the final
// callback runs, a request with no URL on a router big enough for the path
// index, mergeParams on a router used on its own, an absolute URL with a
// one-letter scheme, next('router') before an error handler in a route,
// parameter callbacks for a cleared parameter, after a failure and after the
// request has left the router, a native
// Promise from a parameter callback, what a traced router puts back on req,
// which error the trace keeps for a handler that reports two, and a route's
// long run of synchronous handlers.

import assert from 'node:assert'
import dc from 'node:diagnostics_channel'
import { setImmediate } from 'node:timers/promises'
import Router from '../../lib/router'
import { warnings } from '../support/deprecations'

type Req = Record<string, unknown>

function handle(router: InstanceType<typeof Router>, req: Req): Promise<unknown> {
  return new Promise((resolve) => {
    router.handle({ method: 'GET', ...req } as never, {} as never, resolve)
  })
}

describe('fork: router edge cases', function () {
  it('calls the final callback asynchronously when no layer matches', async function () {
    const router = new Router()
    const order: string[] = []
    const done = new Promise<void>(function (resolve) {
      router.handle({ method: 'GET', url: '/' } as never, {} as never, function () {
        order.push('done')
        resolve()
      })
    })
    order.push('after handle')
    await done
    assert.deepStrictEqual(order, ['after handle', 'done'])
  })

  it('calls the final callback for a request with no URL, with the path index in use', async function () {
    const router = new Router()
    for (let i = 0; i < 12; i++) router.get('/r' + i, function () {})
    assert.strictEqual(await handle(router, {}), undefined)
  })

  it('gives a regular expression route its params with mergeParams and no parent', async function () {
    const router = new Router({ mergeParams: true })
    const params = new Promise(function (resolve) {
      router.get(/^\/(\d+)$/, function (req: Req) {
        resolve({ ...(req.params as object) })
      })
    })
    router.handle({ method: 'GET', url: '/42' } as never, {} as never, function () {})
    assert.deepStrictEqual(await params, { 0: '42' })
  })

  it('keeps the scheme and host of an absolute URL with a one-letter scheme for a mounted router', async function () {
    const outer = new Router()
    const inner = new Router()
    const url = new Promise(function (resolve) {
      inner.use(function (req: Req) {
        resolve(req.url)
      })
    })
    outer.use('/x', inner)
    outer.handle({ method: 'GET', url: 'a://host/x/y' } as never, {} as never, function () {})
    assert.strictEqual(await url, 'a://host/y')
  })

  it("doesn't call a parameter callback for a parameter an earlier callback cleared", async function () {
    const router = new Router()
    const calls: string[] = []
    router.param('a', function (req: Req, res, next) {
      calls.push('a')
      ;(req.params as Req).b = undefined
      next()
    })
    router.param('b', function (req, res, next) {
      calls.push('b')
      next()
    })
    const ran = new Promise(function (resolve) {
      router.get('/:a/:b', function () {
        resolve(undefined)
      })
    })
    router.handle({ method: 'GET', url: '/1/2' } as never, {} as never, function () {})
    await ran
    assert.deepStrictEqual(calls, ['a'])
  })

  // req.params is undefined again by then. The TypeError of reading it came out
  // of next(), or as an unhandled rejection, and ended the process
  for (const [name, first] of [
    ['next()', undefined],
    ['an error', new Error('first')]
  ] as const) {
    it(`takes another call of a parameter callback's next once ${name} has left the router`, async function () {
      const router = new Router()
      let again: (err?: unknown) => void = assert.fail
      router.param('a', function (req, res, next) {
        again = next
        next(first)
      })
      router.param('b', function (req, res, next) {
        next()
      })
      router.use('/:a/:b', function (req: Req, res: unknown, next: () => void) {
        next()
      })
      const left: unknown[] = []
      const req = { method: 'GET', url: '/1/2' } as Req
      router.handle(req as never, {} as never, (err?: unknown) => void left.push(err))
      await setImmediate()
      assert.strictEqual(req.params, undefined)
      again()
      await setImmediate()
      const late = new Error('late')
      again(late)
      await setImmediate()
      // as when any other handler calls next() again
      assert.deepStrictEqual(left, [first, undefined, late])
    })
  }

  it('gives the error handler what a parameter callback throws after next(), when a later parameter has none', async function () {
    const router = new Router()
    const seen: unknown[] = []
    router.param('user', async function (req, res, next) {
      next()
      await setImmediate()
      throw new Error('late')
    })
    router.get('/:user/:post', function (req: Req) {
      seen.push({ ...(req.params as object) })
    })
    const failed = handle(router, { url: '/7/42' })
    assert.strictEqual(((await failed) as Error).message, 'late')
    assert.deepStrictEqual(seen, [{ user: '7', post: '42' }])
  })

  it("doesn't call a failed parameter callback again for another value", async function () {
    const router = new Router()
    const values: unknown[] = []
    router.param('id', function (req, res, next, value) {
      values.push(value)
      next(new Error('param ' + value))
    })
    router.use('/:id', function () {})
    router.use('/a/:id', function (err: Error, req: unknown, res: unknown, next: (err?: unknown) => void) {
      next(new Error('handler ran'))
    })
    const err = (await handle(router, { url: '/a/b' })) as Error
    // the first error goes on without the callback or the handler running again
    assert.strictEqual(err.message, 'param a')
    assert.deepStrictEqual(values, ['a'])
  })

  it("doesn't give 'router' to an error handler later in the same route", async function () {
    const router = new Router()
    const seen: unknown[] = []
    router.get(
      '/',
      function (req: Req, res: unknown, next: (err?: unknown) => void) {
        next('router')
      },
      function (err: unknown, req: Req, res: unknown, next: () => void) {
        seen.push(err)
        next()
      }
    )
    await handle(router, { url: '/' })
    assert.deepStrictEqual(seen, [])
  })

  it("doesn't warn for a parameter callback that returns a native Promise", async function () {
    const router = new Router()
    router.param('id', function (req, res, next) {
      next()
      return Promise.resolve()
    })
    router.get('/:id', function (req: Req, res: unknown, next: () => void) {
      next()
    })
    const seen = await warnings(function () {
      return handle(router, { url: '/1' })
    })
    assert.deepStrictEqual(seen, [])
  })

  it('puts back only the matched route on req when traced', async function () {
    // a subscriber makes the router traced, and then it restores the route
    // it matched when it hands the request back
    const handlers = { start() {}, end() {}, asyncStart() {}, asyncEnd() {}, error() {} }
    dc.tracingChannel('express.router.request').subscribe(handlers)
    try {
      const outer = new Router()
      outer.use('/a', new Router())
      const req: Req = { method: 'GET', url: '/a/b' }
      await new Promise(function (resolve) {
        outer.handle(req as never, {} as never, resolve)
      })
      assert.strictEqual(Object.hasOwn(req, 'undefined'), false)
    } finally {
      dc.tracingChannel('express.router.request').unsubscribe(handlers)
    }
  })

  it('keeps the error a traced handler passed to next() when it then throws one already reported', async function () {
    // the thrown error was reported by another router run on the same
    // request, so it isn't reported again, and the trace keeps the first
    const passed = new Error('passed')
    const thrown = new Error('thrown')
    const ends: unknown[] = []
    const handlers = {
      start() {},
      end(ctx: { handler: unknown; error?: unknown }) {
        if (ctx.handler === failing) ends.push(ctx.error)
      },
      asyncStart() {},
      asyncEnd() {},
      error() {}
    }
    function failing(req: unknown, res: unknown, next: (err?: unknown) => void) {
      next(passed)
      throw thrown
    }
    const other = new Router()
    other.use(function (req: unknown, res: unknown, next: (err?: unknown) => void) {
      next(thrown)
    })
    const router = new Router()
    router.use(function (req: unknown, res: unknown, next: () => void) {
      other.handle(req as never, res as never, function () {})
      next()
    })
    router.use(failing)
    dc.tracingChannel('express.router.request').subscribe(handlers)
    try {
      const err = await handle(router, { url: '/' })
      assert.strictEqual(err, passed)
      assert.deepStrictEqual(ends, [passed])
    } finally {
      dc.tracingChannel('express.router.request').unsubscribe(handlers)
    }
  })

  it('lets the event loop run after 100 synchronous handlers in one route', async function () {
    const router = new Router()
    const route = router.route('/')
    let ran = 0
    for (let i = 0; i < 150; i++) {
      route.all(function (req: unknown, res: unknown, next: () => void) {
        ran++
        next()
      })
    }
    const done = handle(router, { url: '/' })
    assert.strictEqual(ran, 100)
    await done
    assert.strictEqual(ran, 150)
  })
})
