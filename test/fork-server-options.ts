// Not from upstream. app.serverOptions() gives the IncomingMessage and
// ServerResponse classes app.listen() gives its server, so a server made with
// http.createServer(app.serverOptions(), app) makes req and res with the
// app's prototypes, and app.handle() doesn't change them.

import assert from 'node:assert'
import http from 'node:http'
import net from 'node:net'
import express from '..'
import request from 'supertest'

// counts Object.setPrototypeOf calls on a server's req and res while `fn` runs
async function countSwaps(server: http.Server, fn: () => Promise<unknown>) {
  const original = Object.setPrototypeOf
  const objects = new WeakSet<object>()
  let swaps = 0
  server.prependListener('request', function (req, res) {
    objects.add(req)
    objects.add(res)
  })
  Object.setPrototypeOf = function (o, proto) {
    if (objects.has(o)) swaps++
    return original(o, proto)
  }
  try {
    await fn()
  } finally {
    Object.setPrototypeOf = original
  }
  return swaps
}

function helloApp() {
  const app = express()
  app.get('/', function (req, res) {
    res.send(req.get('host') ? 'hello' : 'no host')
  })
  return app
}

describe('app.serverOptions() (fork)', function () {
  it("gives classes that make objects with the app's prototypes", function () {
    const app = express()
    const { IncomingMessage, ServerResponse } = app.serverOptions()
    const req = new IncomingMessage(new net.Socket())
    const res = new ServerResponse(req)
    assert.strictEqual(Object.getPrototypeOf(req), app.request)
    assert.strictEqual(Object.getPrototypeOf(res), app.response)
    assert.ok(req instanceof http.IncomingMessage)
    assert.ok(res instanceof http.ServerResponse)
  })

  it("leaves an app's prototypes as Object.create() makes them", function () {
    const app = express()
    for (const [proto, parent, Base] of [
      [app.request, express.request, http.IncomingMessage],
      [app.response, express.response, http.ServerResponse]
    ] as const) {
      assert.deepStrictEqual(Object.getOwnPropertyDescriptors(proto), {
        app: { configurable: true, enumerable: true, writable: true, value: app }
      })
      assert.strictEqual(Object.getPrototypeOf(proto), parent)
      assert.strictEqual(proto.constructor, Base)
      assert.ok(Object.isExtensible(proto))
    }
  })

  it("makes Node's own objects once an app's prototype no longer inherits from Node's", async function () {
    const app = helloApp()
    const { IncomingMessage, ServerResponse } = app.serverOptions()
    const { request: req, response: res } = app
    Object.setPrototypeOf(req, {})
    Object.setPrototypeOf(res, {})
    const plain = new IncomingMessage(new net.Socket())
    assert.strictEqual(Object.getPrototypeOf(plain), http.IncomingMessage.prototype)
    assert.strictEqual(Object.getPrototypeOf(new ServerResponse(plain)), http.ServerResponse.prototype)

    // and the app's again once it does
    Object.setPrototypeOf(req, express.request)
    Object.setPrototypeOf(res, express.response)
    const server = http.createServer({ IncomingMessage, ServerResponse }, app)
    assert.strictEqual(await countSwaps(server, () => request(server).get('/').expect(200, 'hello')), 0)
  })

  it('follows an app.request and app.response that the app replaced', async function () {
    const app = helloApp()
    app.request = Object.create(app.request, { extra: { value: 'yes' } })
    app.response = Object.create(app.response)
    app.get('/extra', function (req, res) {
      res.send((req as unknown as { extra: string }).extra)
    })
    const server = http.createServer(app.serverOptions(), app)
    assert.strictEqual(await countSwaps(server, () => request(server).get('/extra').expect(200, 'yes')), 0)

    app.request = {} as typeof app.request
    const plain = new (app.serverOptions().IncomingMessage)(new net.Socket())
    assert.strictEqual(Object.getPrototypeOf(plain), http.IncomingMessage.prototype)
  })

  it("inherits from a class put in the place of Node's after the app was made", function () {
    const [app, read] = [express(), express()]
    assert.ok(read.request) // made now, from Node's class
    const { IncomingMessage } = http
    class Patched extends IncomingMessage {
      patched = true
    }
    Object.setPrototypeOf(express.request, Patched.prototype)
    http.IncomingMessage = Patched as typeof http.IncomingMessage
    try {
      for (const each of [app, read]) {
        const req = new (each.serverOptions().IncomingMessage)(new net.Socket())
        assert.strictEqual((req as Patched).patched, true)
        assert.strictEqual(Object.getPrototypeOf(req), each.request)
      }
    } finally {
      http.IncomingMessage = IncomingMessage
      Object.setPrototypeOf(express.request, IncomingMessage.prototype)
    }
  })

  it('takes every argument Node gives the two classes', async function () {
    const app = helloApp()
    const options = app.serverOptions()
    const extra: number[] = []
    const counted = <T extends Function>(Class: T): T =>
      new Proxy(Class, {
        construct(target, args, newTarget) {
          extra.push(args.length - target.length)
          return Reflect.construct(target, args, newTarget)
        }
      })
    const server = http.createServer(
      { IncomingMessage: counted(options.IncomingMessage), ServerResponse: counted(options.ServerResponse) },
      app
    )
    await request(server).get('/').expect(200, 'hello')
    assert.deepStrictEqual(extra, [0, 0])
    assert.strictEqual(options.IncomingMessage.length, http.IncomingMessage.length)
    assert.strictEqual(options.ServerResponse.length, http.ServerResponse.length)
  })

  // Bun's server makes `req` with the method, the URL and more after the socket
  it('passes on more arguments than Node gives', function () {
    const { IncomingMessage, ServerResponse } = http
    let got: unknown[] = []
    class Request extends IncomingMessage {
      constructor(socket: net.Socket, ...rest: unknown[]) {
        super(socket)
        got = rest
      }
    }
    class Response extends ServerResponse {
      constructor(req: http.IncomingMessage, ...rest: unknown[]) {
        super(req)
        got = rest
      }
    }
    http.IncomingMessage = Request as typeof http.IncomingMessage
    http.ServerResponse = Response as typeof http.ServerResponse
    try {
      const app = express()
      for (const inherits of [true, false]) {
        Object.setPrototypeOf(express.request, (inherits ? Request : IncomingMessage).prototype)
        Object.setPrototypeOf(express.response, (inherits ? Response : ServerResponse).prototype)
        const options = app.serverOptions() as unknown as Record<string, new (...args: unknown[]) => object>
        const req = new (options.IncomingMessage as new (...args: unknown[]) => object)(new net.Socket(), '/a', 'GET')
        assert.deepStrictEqual(got, ['/a', 'GET'])
        assert.strictEqual(Object.getPrototypeOf(req) === app.request, inherits)
        const res = new (options.ServerResponse as new (...args: unknown[]) => object)(req, { a: 1 }, 'b')
        assert.deepStrictEqual(got, [{ a: 1 }, 'b'])
        assert.strictEqual(Object.getPrototypeOf(res) === app.response, inherits)
      }
    } finally {
      http.IncomingMessage = IncomingMessage
      http.ServerResponse = ServerResponse
      Object.setPrototypeOf(express.request, IncomingMessage.prototype)
      Object.setPrototypeOf(express.response, ServerResponse.prototype)
    }
  })

  it('makes req and res that app.handle() needn\u2019t swap', async function () {
    const app = helloApp()
    const server = http.createServer(app.serverOptions(), app)
    let proto
    server.prependListener('request', function (req) {
      proto = Object.getPrototypeOf(req)
    })
    const swaps = await countSwaps(server, () => request(server).get('/').expect(200, 'hello'))
    assert.strictEqual(proto, app.request)
    assert.strictEqual(swaps, 0)
  })

  it('swaps on a plain http.createServer(app), as before', async function () {
    const app = helloApp()
    const server = http.createServer(app)
    const swaps = await countSwaps(server, () => request(server).get('/').expect(200, 'hello'))
    assert.strictEqual(swaps, 2)
  })

  it('takes other server options alongside', async function () {
    const app = helloApp()
    const server = http.createServer({ ...app.serverOptions(), keepAliveTimeout: 1234 }, app)
    assert.strictEqual(server.keepAliveTimeout, 1234)
    await request(server).get('/').expect(200, 'hello')
  })

  it('gives the requests of a mounted app that adds to them its prototypes while it runs', async function () {
    const app = express()
    const blog = express()
    // 6.x: one that adds nothing keeps the app's (test/fork-mounted-app.ts)
    Object.assign(blog.request, { mine: true })
    blog.get('/', function (req, res) {
      res.send(String(Object.getPrototypeOf(req) === blog.request))
    })
    app.use('/blog', blog)
    const server = http.createServer(app.serverOptions(), app)
    await request(server).get('/blog').expect(200, 'true')
  })

  it('gives the same prototypes app.listen() gives', function (done) {
    const app = helloApp()
    let proto
    const server = app.listen(0, function () {
      server.prependListener('request', function (req) {
        proto = Object.getPrototypeOf(req)
      })
      request(server)
        .get('/')
        .expect(200, 'hello', function (err) {
          server.close()
          if (err) return done(err)
          assert.strictEqual(proto, app.request)
          done()
        })
    })
  })
})
