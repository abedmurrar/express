import assert from 'node:assert'
import { tracingChannel } from 'node:diagnostics_channel'
import path from 'node:path'
import request from 'supertest'

// Not in upstream's tests. Monitoring tools (Sentry, Datadog) wrap the
// router's Layer.prototype.handleRequest and handleError as lib/router/lib/layer
// loads. These wrap them the same way; scripts/monitoring-tools.js runs the
// tools themselves.

const lib = path.join(__dirname, '..', 'lib')
const LAYER = path.join(lib, 'router', 'lib', 'layer.js')
const SYMBOLS = path.join(lib, 'router', 'lib', 'symbols.js')

interface Call {
  method: string
  handler: string
  /** `req[matchedRoute]`, router 2.3.0's symbol for the path that matched. */
  pattern: unknown
}

/** Loads Express again, with every call of a layer's two methods recorded in `calls`. */
function loadWrapped(calls: Call[]) {
  const saved: Record<string, unknown> = {}
  for (const file of Object.keys(require.cache)) {
    if (!file.startsWith(lib + path.sep)) continue
    saved[file] = require.cache[file]
    delete require.cache[file]
  }
  try {
    const { matchedRoute } = require(SYMBOLS)
    const { prototype } = require(LAYER)
    for (const method of ['handleRequest', 'handleError']) {
      const original = prototype[method]
      prototype[method] = function (...args) {
        const req = method === 'handleError' ? args[1] : args[0]
        calls.push({ method, handler: this.handle.name, pattern: req[matchedRoute] })
        return original.apply(this, args)
      }
    }
    return require(path.join(lib, 'express.js'))
  } finally {
    for (const file of Object.keys(require.cache)) {
      if (file.startsWith(lib + path.sep)) delete require.cache[file]
    }
    Object.assign(require.cache, saved)
  }
}

describe("a monitoring tool that wraps the layer's methods", function () {
  let calls: Call[]
  let express

  beforeEach(function () {
    calls = []
    express = loadWrapped(calls)
  })

  function called(handler: string) {
    return calls.filter((call) => call.handler === handler)
  }

  it('reads the path that matched, of a route with several', async function () {
    const app = express()
    app.get(['/one', '/two/:x', /^\/re/], function several(_req, res) {
      res.send('ok')
    })
    await request(app).get('/one').expect(200)
    await request(app).get('/two/2').expect(200)
    await request(app).get('/re1').expect(200)
    // the first `handle` of a request is the route's own layer
    assert.deepStrictEqual(
      called('handle').map((call) => call.pattern),
      ['/one', '/two/:x', /^\/re/]
    )
  })

  it('reads the path a router is mounted at, and in it the path of its route', async function () {
    const app = express()
    const router = express.Router()
    router.get('/in/:id', function inside(_req, _res, next) {
      next()
    })
    app.use(['/first', '/second'], router)
    app.use(function after(_req, res) {
      res.send('ok')
    })
    await request(app).get('/second/in/1').expect(200)
    assert.deepStrictEqual(
      calls.map((call) => [call.handler, call.pattern]),
      [
        ['router', '/second'],
        ['handle', '/in/:id'],
        ['inside', '/in/:id'],
        ['after', '/']
      ]
    )
  })

  it('leaves no pattern of an inner router behind for the outer one', async function () {
    const { matchedRoute } = require(SYMBOLS)
    const router = express.Router()
    router.get('/x', function route(_req, _res, next) {
      next()
    })
    const req: Record<PropertyKey, unknown> = { method: 'GET', url: '/x', [matchedRoute]: 'before' }
    // loadWrapped() has its own copy of the symbol, so find it on the request
    let own: symbol | undefined
    await new Promise<void>((resolve) => {
      router.use(function find(req, _res, next) {
        own = Object.getOwnPropertySymbols(req).find(
          (symbol) => symbol.description === 'router.tracing.matchedRoute' && symbol !== matchedRoute
        )
        next()
      })
      router.handle(req, {}, resolve)
    })
    assert.ok(own)
    assert.strictEqual(req[own], undefined)
  })

  describe("with a subscriber to Express's tracing channel", function () {
    let started: string[]
    const channel = tracingChannel<unknown, { handler: { name: string } }>('express.router.request')
    const subscriber = {
      start(ctx) {
        started.push(ctx.handler.name)
      },
      end() {},
      asyncStart() {},
      asyncEnd() {},
      error() {}
    }

    beforeEach(function () {
      started = []
      channel.subscribe(subscriber)
    })

    afterEach(function () {
      channel.unsubscribe(subscriber)
    })

    it('both see every middleware, handler and error handler', async function () {
      const app = express()
      app.use(function middleware(_req, _res, next) {
        next()
      })
      app.get(
        '/boom',
        function first(_req, _res, next) {
          next()
        },
        function boom() {
          throw new Error('boom')
        },
        function inRoute(err, _req, _res, next) {
          next(err)
        }
      )
      app.use(function onError(_err, _req, res, _next) {
        res.status(500).send('handled')
      })
      await request(app).get('/boom').expect(500, 'handled')
      assert.deepStrictEqual(
        calls.map((call) => [call.method, call.handler]),
        [
          ['handleRequest', 'middleware'],
          ['handleRequest', 'handle'],
          ['handleRequest', 'first'],
          ['handleRequest', 'boom'],
          ['handleError', 'inRoute'],
          ['handleError', 'onError']
        ]
      )
      assert.deepStrictEqual(started, ['middleware', 'first', 'boom', 'inRoute', 'onError'])
    })

    it("a layer the tool doesn't run isn't traced, nor is the next one twice", async function () {
      const layer = require(LAYER)
      const original = layer.prototype.handleRequest
      const app = require(path.join(lib, 'express.js'))()
      app.use(function blocked(_req, _res, next) {
        next()
      })
      app.use(function open(_req, res) {
        res.send('ok')
      })
      layer.prototype.handleRequest = function (req, res, next) {
        if (this.handle.name === 'blocked') return next()
        return original.call(this, req, res, next)
      }
      try {
        await request(app).get('/').expect(200, 'ok')
      } finally {
        layer.prototype.handleRequest = original
      }
      assert.deepStrictEqual(started, ['open'])
    })
  })
})
