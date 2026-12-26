// What a handler or parameter callback that returns a promise gets, traced and
// not: a native Promise makes no warning, a Promise-like value warns, and a
// promise rejected with no reason becomes an error with a code. Also what a
// traced end event shows for a parameter callback's plain return value and for
// a handler's synchronous next(err). The untraced
// Promise-like warnings are in test/coverage-gaps.ts; mutation testing found
// no test for the rest. depd warns once per call site, so each test loads a
// fresh copy of lib/.

import assert from 'node:assert'
import dc from 'node:diagnostics_channel'
import { freshExpress, warnings } from '../support/deprecations'

type Next = (err?: unknown) => void

const LIKE = 'handlers that are Promise-like are deprecated, use a native Promise instead'
const PARAM_LIKE = 'parameters that are Promise-like are deprecated, use a native Promise instead'

function freshRouter() {
  freshExpress()
  return require('../../lib/router')
}

function handle(router, url: string): Promise<unknown> {
  return new Promise((resolve) => {
    router.handle({ url, method: 'GET' }, {}, resolve)
  })
}

function promiseLike() {
  return {
    then(resolve: () => void) {
      resolve()
    }
  }
}

async function traced<T>(fn: () => Promise<T>): Promise<T> {
  const handlers = { start() {}, end() {}, asyncStart() {}, asyncEnd() {}, error() {} }
  dc.tracingChannel('express.router.request').subscribe(handlers)
  try {
    return await fn()
  } finally {
    dc.tracingChannel('express.router.request').unsubscribe(handlers)
  }
}

describe('fork: promises from handlers', function () {
  it("doesn't warn for a native Promise from a handler", async function () {
    const router = new (freshRouter())()
    router.use(function (req, res, next: Next) {
      next()
      return Promise.resolve()
    })
    assert.deepStrictEqual(await warnings(() => handle(router, '/')), [])
  })

  it("doesn't warn for a native Promise from an error handler", async function () {
    const router = new (freshRouter())()
    router.use(function () {
      throw new Error('first')
    })
    router.use(function (err: Error, req, res, next: Next) {
      next(err)
      return Promise.resolve()
    })
    assert.deepStrictEqual(await warnings(() => handle(router, '/')), [])
  })

  describe('traced', function () {
    it('warns for a Promise-like value from a handler, once', async function () {
      const router = new (freshRouter())()
      router.use(function (req, res, next: Next) {
        next()
        return promiseLike()
      })
      const seen = await traced(() => warnings(() => handle(router, '/')))
      assert.deepStrictEqual(seen, [LIKE])
    })

    it("doesn't warn for a native Promise from a handler", async function () {
      const router = new (freshRouter())()
      router.use(function (req, res, next: Next) {
        next()
        return Promise.resolve()
      })
      const seen = await traced(() => warnings(() => handle(router, '/')))
      assert.deepStrictEqual(seen, [])
    })

    it('gives a handler promise rejected with no reason an error with a code', async function () {
      const router = new (freshRouter())()
      router.use(function () {
        return Promise.reject()
      })
      const err = (await traced(() => handle(router, '/'))) as Error & { code?: string }
      assert.strictEqual(err.message, 'Rejected promise')
      assert.strictEqual(err.code, 'EXPRESS_ERR_REJECTED_PROMISE')
    })

    it('warns for a Promise-like value from a parameter callback', async function () {
      const router = new (freshRouter())()
      router.param('id', function (req, res, next: Next) {
        next()
        return promiseLike()
      })
      router.get('/:id', function (req, res, next: Next) {
        next()
      })
      const seen = await traced(() => warnings(() => handle(router, '/1')))
      assert.deepStrictEqual(seen, [PARAM_LIKE])
    })

    it("doesn't warn for a native Promise from a parameter callback", async function () {
      const router = new (freshRouter())()
      router.param('id', function (req, res, next: Next) {
        next()
        return Promise.resolve()
      })
      router.get('/:id', function (req, res, next: Next) {
        next()
      })
      const seen = await traced(() => warnings(() => handle(router, '/1')))
      assert.deepStrictEqual(seen, [])
    })

    it("sets a parameter callback's synchronous return value as the result at end", async function () {
      const router = new (freshRouter())()
      router.param('id', function (req, res, next: Next) {
        next()
        return 'returned'
      })
      router.get('/:id', function (req, res, next: Next) {
        next()
      })
      const results: unknown[] = []
      const handlers = {
        start() {},
        end(ctx: { param?: string; result?: unknown }) {
          if (ctx.param === 'id') results.push(ctx.result)
        },
        asyncStart() {},
        asyncEnd() {},
        error() {}
      }
      dc.tracingChannel('express.router.request').subscribe(handlers)
      try {
        await handle(router, '/1')
      } finally {
        dc.tracingChannel('express.router.request').unsubscribe(handlers)
      }
      assert.deepStrictEqual(results, ['returned'])
    })

    it("shows a synchronous handler's next(err) at its end event", async function () {
      const router = new (freshRouter())()
      const failure = new Error('sync')
      function failing(req, res, next: Next) {
        next(failure)
      }
      router.use(failing)
      const errors: unknown[] = []
      const handlers = {
        start() {},
        end(ctx: { handler?: unknown; error?: unknown }) {
          if (ctx.handler === failing) errors.push(ctx.error)
        },
        asyncStart() {},
        asyncEnd() {},
        error() {}
      }
      dc.tracingChannel('express.router.request').subscribe(handlers)
      try {
        await handle(router, '/')
      } finally {
        dc.tracingChannel('express.router.request').unsubscribe(handlers)
      }
      assert.deepStrictEqual(errors, [failure])
    })

    it('gives a parameter promise rejected with no reason an error with a code', async function () {
      const router = new (freshRouter())()
      router.param('id', function () {
        return Promise.reject()
      })
      router.get('/:id', function () {})
      const err = (await traced(() => handle(router, '/1'))) as Error & { code?: string }
      assert.strictEqual(err.message, 'Rejected promise')
      assert.strictEqual(err.code, 'EXPRESS_ERR_REJECTED_PROMISE')
    })
  })
})
