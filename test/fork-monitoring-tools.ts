import assert from 'node:assert'
import { tracingChannel } from 'node:diagnostics_channel'
import fs from 'node:fs'
import path from 'node:path'
import request from 'supertest'

// Not in upstream's tests. Monitoring tools (Sentry, Datadog) wrap the
// router's Layer.prototype.handleRequest and handleError as lib/router/lib/layer
// loads, and replace what lib/body-parser/lib/read (Datadog) and
// lib/finalhandler (Elastic) export. Aikido's firewall rewrites the source of
// app.use. These do the same; scripts/monitoring-tools.js runs the tools
// themselves.

const lib = path.join(__dirname, '..', 'lib')
const LAYER = path.join(lib, 'router', 'lib', 'layer.js')
const SYMBOLS = path.join(lib, 'router', 'lib', 'symbols.js')
const READ = path.join(lib, 'body-parser', 'lib', 'read.js')
const FINALHANDLER = path.join(lib, 'finalhandler', 'index.js')
const APPLICATION = path.join(lib, 'application.js')

interface Call {
  method: string
  handler: string
  /** `req[matchedRoute]`, router 2.3.0's symbol for the path that matched. */
  pattern: unknown
}

/** Loads Express again, after `patch()`, which can change its modules first. */
function loadPatched(patch: () => void) {
  const saved: Record<string, unknown> = {}
  for (const file of Object.keys(require.cache)) {
    if (!file.startsWith(lib + path.sep)) continue
    saved[file] = require.cache[file]
    delete require.cache[file]
  }
  try {
    patch()
    return require(path.join(lib, 'express.js'))
  } finally {
    for (const file of Object.keys(require.cache)) {
      if (file.startsWith(lib + path.sep)) delete require.cache[file]
    }
    Object.assign(require.cache, saved)
  }
}

/** Loads Express again, with every call of a layer's two methods recorded in `calls`. */
function loadWrapped(calls: Call[]) {
  return loadPatched(function () {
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
  })
}

/** Loads Express again, with what `file` exports replaced by `wrap(it)`. */
function loadReplaced(file: string, wrap: (original) => unknown) {
  return loadPatched(function () {
    const original = require(file)
    const loaded = require.cache[file]
    assert.ok(loaded)
    loaded.exports = wrap(original)
  })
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

describe('a security tool that wraps how bodies are read', function () {
  // As Datadog does: a next() that looks at req.body, and may not go on.
  function load() {
    return loadReplaced(
      READ,
      (read) =>
        function (req, res, next, ...rest) {
          function check(...args) {
            if (JSON.stringify(req.body)?.includes('attack')) return res.status(403).send('blocked')
            next(...args)
          }
          return read(req, res, check, ...rest)
        }
    )
  }

  for (const [parser, type, attack, fine] of [
    ['json', 'application/json', '{"a":"attack"}', '{"a":"fine"}'],
    ['urlencoded', 'application/x-www-form-urlencoded', 'a=attack', 'a=fine'],
    ['text', 'text/plain', 'attack', 'fine']
  ] as const) {
    it('sees each body express.' + parser + '() read before the next handler does', async function () {
      const express = load()
      const app = express()
      app.post('/', express[parser](), function answer(req, res) {
        res.send(req.body)
      })
      await request(app).post('/').set('Content-Type', type).send(attack).expect(403, 'blocked')
      await request(app).post('/').set('Content-Type', type).send(fine).expect(200)
    })
  }
})

describe('a monitoring tool that wraps finalhandler', function () {
  it('sees the errors no error handler took', async function () {
    const seen: unknown[] = []
    // As Elastic does.
    const express = loadReplaced(
      FINALHANDLER,
      (finalhandler) =>
        function (...args) {
          const final = finalhandler.apply(this, args)
          return function (err) {
            seen.push(err)
            return final.call(this, err)
          }
        }
    )
    const app = express()
    app.set('env', 'test')
    const error = new Error('unhandled')
    app.get('/thrown', function thrown() {
      throw error
    })
    app.get('/rejected', async function rejected() {
      throw error
    })
    await request(app).get('/thrown').expect(500)
    await request(app).get('/rejected').expect(500)
    await request(app).get('/none').expect(404)
    assert.deepStrictEqual(seen, [error, error, undefined])
  })
})

describe('a firewall that rewrites app.use() as it loads', function () {
  // As Aikido does: the arguments object changes before the function runs.
  function load(wrapArgs: (args: unknown[]) => unknown[]) {
    const start = /^app\.use = function use\(fn\) \{$/m
    const code = fs.readFileSync(APPLICATION, 'utf8')
    assert.match(code, start)
    return loadPatched(function () {
      require(APPLICATION)
      const loaded = require.cache[APPLICATION]
      assert.ok(loaded)
      loaded.exports = {}
      Object.assign(loaded, { wrapArgs })
      const compile = Reflect.get(loaded, '_compile') as (code: string, file: string) => void
      // another name: under its own, its coverage would be added to the
      // original's, which has the same code in other places
      compile.call(
        loaded,
        code.replace(start, '$&\nObject.assign(arguments, module.wrapArgs(Array.from(arguments)))'),
        'rewritten by a firewall'
      )
    })
  }

  it('runs the handlers it put in place of the ones given', async function () {
    const wrapped: string[] = []
    function wrap(arg) {
      if (Array.isArray(arg)) return arg.map(wrap)
      if (typeof arg !== 'function') return arg
      return function (req, res, next) {
        wrapped.push(arg.name)
        return arg(req, res, next)
      }
    }
    const express = load((args) => args.map(wrap))
    const app = express()
    app.use(function first(_req, _res, next) {
      next()
    })
    app.use(
      '/path',
      function second(_req, _res, next) {
        next()
      },
      [
        function third(_req, res) {
          res.send('ok')
        }
      ]
    )
    await request(app).get('/path').expect(200, 'ok')
    assert.deepStrictEqual(wrapped, ['first', 'second', 'third'])
  })
})
