'use strict'

// Not from upstream. 6.x (MIGRATING-6.md; pillarjs/router#129): apps,
// routers and routes have a helper only for the methods HTTP defines that
// reach a request handler (RFC 9110, less CONNECT), PATCH and QUERY. Every
// other method Node supports goes through method(), in either case, and
// `bind` is Function.prototype.bind again.

const assert = require('node:assert')
const { METHODS } = require('node:http')
const express = require('../')
const request = require('supertest')

const HELPERS = ['get', 'head', 'post', 'put', 'delete', 'options', 'trace', 'patch', 'query']
const OTHERS = METHODS.map((m) => m.toLowerCase()).filter((m) => !HELPERS.includes(m))

describe('method helpers and method() (fork)', function () {
  it('has a helper for exactly the common methods, on apps, routers and routes', function () {
    const app = express()
    const router = express.Router()
    const route = router.route('/')
    for (const target of [app, router, route]) {
      for (const m of HELPERS) assert.strictEqual(typeof target[m], 'function', m)
      for (const m of OTHERS) {
        if (m === 'bind') continue
        assert.strictEqual(target[m], undefined, m)
      }
      // apps and routers are functions; a route is not
      assert.strictEqual(target.bind, target === route ? undefined : Function.prototype.bind)
    }
  })

  it('keeps bind() working on an app and a router', function () {
    const app = express()
    const bound = app.bind(null)
    assert.strictEqual(typeof bound, 'function')
    const router = express.Router()
    assert.strictEqual(typeof router.bind(null), 'function')
  })

  it('routes every other method through app.method(), router.method() and route.method()', async function () {
    const app = express()
    const router = express.Router()
    app.method('PROPFIND', '/app', (req, res) => res.send('app ' + req.method))
    router.method('mkcol', '/router', (req, res) => res.send('router ' + req.method))
    router.route('/route').method('Lock', (req, res) => res.send('route ' + req.method))
    app.use(router)
    await request(app).propfind('/app').expect(200, 'app PROPFIND')
    await request(app).mkcol('/router').expect(200, 'router MKCOL')
    await request(app).lock('/route').expect(200, 'route LOCK')
    await request(app).get('/app').expect(404)
  })

  it('takes a helper method too, the same as its helper', async function () {
    const app = express()
    app.method('GET', '/', (req, res) => res.send('got'))
    await request(app).get('/').expect(200, 'got')
    await request(app).head('/').expect(200)
  })

  it('chains, and takes arrays of handlers and error handlers', async function () {
    const app = express()
    const hits = []
    const returned = app.method(
      'copy',
      '/',
      [(req, res, next) => (hits.push(1), next()), (req, res, next) => next(new Error('boom'))],
      (err, req, res, next) => res.status(500).send(err.message)
    )
    assert.strictEqual(returned, app)
    await request(app).copy('/').expect(500, 'boom')
    assert.deepStrictEqual(hits, [1])
  })

  it('lists a method() route in the automatic OPTIONS answer and in listRoutes()', async function () {
    const app = express()
    app.method('propfind', '/files', (req, res) => res.end())
    app.get('/files', (req, res) => res.end())
    await request(app).options('/files').expect('Allow', 'GET, HEAD, PROPFIND').expect(200)
    assert.deepStrictEqual(app.listRoutes(), [
      { path: '/files', methods: ['PROPFIND'], router: undefined },
      { path: '/files', methods: ['GET', 'HEAD'], router: undefined }
    ])
  })

  it('keeps app.all() adding every method Node supports', function () {
    const app = express()
    app.all('/', (req, res) => res.end())
    assert.deepStrictEqual(app.listRoutes()[0].methods, METHODS)
  })

  it('throws EXPRESS_ERR_UNKNOWN_METHOD for a method Node does not support, before adding a route', function () {
    const app = express()
    for (const bad of ['GTE', 'all', '', 42, undefined]) {
      assert.throws(
        () => app.method(bad, '/', () => {}),
        (err) =>
          err instanceof TypeError &&
          err.code === 'EXPRESS_ERR_UNKNOWN_METHOD' &&
          err.message === 'argument method must be an HTTP method Node supports (http.METHODS): ' + String(bad)
      )
    }
    assert.throws(
      () =>
        express
          .Router()
          .route('/')
          .method('GTE', () => {}),
      { code: 'EXPRESS_ERR_UNKNOWN_METHOD' }
    )
  })

  it('throws the errors of the helpers for a missing or non-function handler', function () {
    const route = express.Router().route('/')
    assert.throws(() => route.method('propfind'), { code: 'EXPRESS_ERR_HANDLER_REQUIRED' })
    assert.throws(() => route.method('propfind', 42), { code: 'EXPRESS_ERR_HANDLER_NOT_FUNCTION' })
  })

  it('keeps the helpers anonymous with one parameter, as in Express 5', function () {
    const route = express.Router().route('/')
    assert.deepStrictEqual({ name: route.post.name, length: route.post.length }, { name: '', length: 1 })
  })
})
