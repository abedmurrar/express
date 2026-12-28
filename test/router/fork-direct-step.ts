// Not from upstream. next() goes straight from one middleware without a mount
// path to the next (see the top of next() in src/router/index.ts). Each app
// below is one where that step mustn't be taken, or could go wrong, between
// other middleware. The whole trace is compared with Express 5.3.0's.

import assert from 'node:assert'
import express from '../..'
import baseline from 'express-baseline'
import request from 'supertest'

type Express = typeof express
type Req = express.Request
type Next = express.NextFunction

const url = '/a/b?x=1'

// Runs the same app on both and compares what every middleware saw.
async function same(build: (e: Express, see: (name: string) => express.RequestHandler, trace: unknown[]) => unknown) {
  const results: unknown[] = []
  for (const e of [express, baseline as unknown as Express]) {
    const trace: unknown[] = []
    const see = (name: string) => (req: Req, _res: unknown, next: Next) => {
      trace.push([name, req.url, req.baseUrl, req.originalUrl, { ...req.params }, typeof req.route])
      next()
    }
    const app = build(e, see as never, trace) as express.Application
    app.use(function (err: Error, _req: Req, res: express.Response, _next: Next) {
      trace.push(['error', String(err)])
      res.status(500).send('error')
    } as never)
    const { status, text } = await request(app).get(url)
    results.push({ status, text: status === 404 ? '' : text, trace })
  }
  assert.deepStrictEqual(results[0], results[1])
  return results[0] as { status: number; trace: unknown[][] }
}

// between two plain middleware on each side
const around = (middle: (app: express.Application, e: Express, trace: unknown[]) => void) =>
  same(function (e, see, trace) {
    const app = e()
    app.use(see('1'), see('2'))
    middle(app, e, trace)
    app.use(see('3'), see('4'))
    app.get('/a/:id', see('route') as never, (_req, res) => void res.send('sent'))
    app.use(see('5'), see('6'))
    return app
  })

describe('the step from one middleware to the next (fork)', function () {
  it('is the same with nothing in between', async function () {
    const { status, trace } = await around(() => {})
    assert.strictEqual(status, 200)
    assert.deepStrictEqual(
      trace.map(([name]) => name),
      ['1', '2', '3', '4', 'route']
    )
  })

  for (const to of ['/a/c', '/z', '/', '', '?q', '//h/p', 'http://h/a/b', '*', undefined, null]) {
    it(`after a middleware sets req.url to ${JSON.stringify(to)}`, async function () {
      await around((app) => {
        app.use(function (req, _res, next) {
          req.url = to as string
          next()
        })
      })
    })
  }

  for (const value of [undefined, null, 0, '', false, 'route', 'router', new Error('no'), 'text']) {
    it(`after next(${value instanceof Error ? 'an error' : JSON.stringify(value)})`, async function () {
      await around((app) => void app.use((_req, _res, next) => next(value)))
    })
  }

  it('after a middleware or a router with a mount path', async function () {
    await around(function (app, e, trace) {
      app.use('/a', function (req, _res, next) {
        trace.push([req.url, req.baseUrl])
        next()
      })
      const router = e.Router()
      router.use(function (req, _res, next) {
        trace.push([req.url, req.baseUrl])
        next()
      })
      router.use((_req, _res, next) => next())
      app.use('/a/b', router)
      app.use(router)
    })
  })

  it('after a middleware with a mount path that puts the whole URL back', async function () {
    await around(function (app) {
      app.use('/a', function (req, _res, next) {
        req.url = url
        next()
      })
    })
  })

  it('after a middleware that calls next() later, or answers with a rejected promise', async function () {
    await around((app) => void app.use((_req, _res, next) => void setImmediate(next)))
    await around((app) => void app.use(async () => Promise.reject(new Error('rejected'))))
  })

  it('gives each middleware params of its own', async function () {
    const { trace } = await around(function (app, _e, trace) {
      let last: unknown
      for (let i = 0; i < 3; i++) {
        app.use(function (req, _res, next) {
          trace.push([req.params === last, Object.keys(req.params)])
          last = req.params
          ;(req.params as Record<string, string>)[`p${i}`] = 'set'
          next()
        })
      }
    })
    assert.deepStrictEqual(trace.slice(2, 5), [
      [false, []],
      [false, []],
      [false, []]
    ])
  })

  it("keeps the parent's params in a router with mergeParams", async function () {
    const { trace } = await same(function (e, see) {
      const app = e()
      const router = e.Router({ mergeParams: true })
      router.use(see('1'), see('2'), see('3'))
      app.use('/:first', router)
      return app
    })
    assert.deepStrictEqual(
      trace.map((entry) => entry[4]),
      [{ first: 'a' }, { first: 'a' }, { first: 'a' }]
    )
  })

  it('goes on after more middleware than run in one turn', async function () {
    const { trace } = await around(function (app, _e, trace) {
      for (let i = 0; i < 350; i++) app.use((_req, _res, next) => void (trace.push([i]), next()))
    })
    assert.strictEqual(trace.length, 355)
  })

  it("calls a layer's own match(), and sends its error on", async function () {
    const app = express()
    const seen: unknown[] = []
    app.use((_req, _res, next) => next())
    app.use((_req, _res, next) => next())
    app.use(() => assert.fail('its match() says no'))
    app.use((_req, _res, next) => void setImmediate(next))
    app.use(() => assert.fail('it is frozen, so match() throws'))
    app.use(function (err: Error, _req: Req, res: express.Response, _next: Next) {
      seen.push(err.name)
      res.send('caught')
    } as never)
    const stack = app.router.stack as unknown as { match(path: string): boolean }[]
    stack[2]!.match = function (path) {
      seen.push(path)
      return false
    }
    Object.freeze(stack[4])
    await request(app).get(url).expect(200, 'caught')
    assert.deepStrictEqual(seen, ['/a/b', 'TypeError'])
  })
})
