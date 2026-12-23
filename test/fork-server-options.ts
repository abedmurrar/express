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

  it("gives a mounted app's requests the mounted app's prototypes while it runs", async function () {
    const app = express()
    const blog = express()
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
