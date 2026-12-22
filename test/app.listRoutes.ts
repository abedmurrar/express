import after from 'after'
import assert from 'node:assert'
import { METHODS as methods } from 'node:http'
import express from '../'
import request from 'supertest'

// The tests of expressjs/express#7531 (by bjohansebas, open). There an entry's
// `router` for a sub-app is the sub-app's router, created to list it; here it
// is the sub-app, whose router is left alone. That changes the expected
// `router` values, and the two tests that inspect an app before it has a
// router, which there captures its routing settings. The fork's own tests are
// in fork-list-routes.js.

describe('app.listRoutes()', function () {
  it('should return an empty array for a new application', function () {
    const app = express()

    assert.deepStrictEqual(app.listRoutes(), [])
  })

  it('should not capture routing settings when inspecting an empty application', function (done) {
    const app = express()
    const cb = after(2, done)

    assert.deepStrictEqual(app.listRoutes(), [])

    app.enable('case sensitive routing')
    app.enable('strict routing')
    app.get('/Users', function (req, res) {
      res.send('users')
    })

    request(app).get('/users').expect(404, cb)
    request(app).get('/Users/').expect(404, cb)
  })

  it('should list routes registered through the application APIs', function () {
    const app = express()

    app.get('/users', noop)
    app.route('/posts').get(noop).all(noop).post(noop)
    app.route('/draft')

    assert.deepStrictEqual(app.listRoutes(), [
      { path: '/users', methods: ['GET', 'HEAD'], router: undefined },
      { path: '/posts', methods: ['GET', '*', 'POST', 'HEAD'], router: undefined },
      { path: '/draft', methods: [], router: undefined }
    ])
  })

  it('should list the individual HTTP methods registered by app.all()', function () {
    const app = express()

    app.all('/all', noop)
    app.route('/wildcard').all(noop)

    assert.deepStrictEqual(app.listRoutes(), [
      { path: '/all', methods: methods, router: undefined },
      { path: '/wildcard', methods: ['*'], router: undefined }
    ])
  })

  it('should expose mounted routers for separate inspection', function () {
    const app = express()
    const router = express.Router()

    router.all('/users', noop)
    app.use('/api', router)

    const routes = app.listRoutes()

    assert.deepStrictEqual(routes, [{ path: '/api', methods: undefined, router: router }])
    assert.deepStrictEqual(routes[0].router.listRoutes(), [{ path: '/users', methods: ['*'], router: undefined }])
  })

  it('should omit plain middleware', function () {
    const app = express()

    app.use(noop)
    app.use('/admin', noop)
    app.get('/users', noop)

    assert.deepStrictEqual(app.listRoutes(), [{ path: '/users', methods: ['GET', 'HEAD'], router: undefined }])
  })

  it('should expose a mounted sub-application', function () {
    const app = express()
    const admin = express()

    admin.get('/users', noop)
    app.use('/admin', admin)

    const routes = app.listRoutes()

    assert.deepStrictEqual(routes, [{ path: '/admin', methods: undefined, router: admin }])
    assert.deepStrictEqual((app.router as express.RouterWithErrorHandlers).listRoutes(), routes)
    assert.deepStrictEqual(routes[0].router.listRoutes(), [
      { path: '/users', methods: ['GET', 'HEAD'], router: undefined }
    ])
  })

  it('should preserve registration order and the paths of sub-application mounts', function () {
    const app = express()
    const admin = express()
    const path = /^\/admin/

    app.get('/before', noop)
    app.use(admin)
    // @ts-expect-error a nested path array, which the router flattens
    app.use(['/one', ['/two']], admin)
    app.use(path, admin)
    app.get('/after', noop)

    assert.deepStrictEqual(app.listRoutes(), [
      { path: '/before', methods: ['GET', 'HEAD'], router: undefined },
      { path: '/', methods: undefined, router: admin },
      { path: '/one', methods: undefined, router: admin },
      { path: '/two', methods: undefined, router: admin },
      { path: path, methods: undefined, router: admin },
      { path: '/after', methods: ['GET', 'HEAD'], router: undefined }
    ])
  })

  it('should allow inspection of nested sub-applications', function () {
    const app = express()
    const api = express()
    const admin = express()

    app.use('/api', api)
    api.use('/admin', admin)
    admin.get('/users', noop)

    const apiRouter = app.listRoutes()[0].router
    assert.strictEqual(apiRouter, api)
    assert.deepStrictEqual(apiRouter.listRoutes(), [{ path: '/admin', methods: undefined, router: admin }])
    assert.deepStrictEqual(apiRouter.listRoutes()[0].router.listRoutes(), [
      { path: '/users', methods: ['GET', 'HEAD'], router: undefined }
    ])
  })

  it('should expose sub-applications mounted directly on an express.Router()', function () {
    const app = express()
    const router = express.Router()
    const admin = express()

    app.use('/api', router)
    router.use('/admin', admin)
    admin.get('/users', noop)

    assert.deepStrictEqual(app.listRoutes()[0].router.listRoutes(), [
      { path: '/admin', methods: undefined, router: admin }
    ])
  })

  it('should reflect routes added after inspecting an empty mounted sub-application', function () {
    const app = express()
    const admin = express()

    app.use('/admin', admin)

    const mountedRouter = app.listRoutes()[0].router
    assert.strictEqual(mountedRouter, admin)
    assert.deepStrictEqual(mountedRouter.listRoutes(), [])

    admin.get('/users', noop)

    assert.deepStrictEqual(mountedRouter.listRoutes(), [
      { path: '/users', methods: ['GET', 'HEAD'], router: undefined }
    ])
  })

  it('should not capture routing settings when inspecting an empty mounted sub-application', function (done) {
    const app = express()
    const admin = express()
    const cb = after(2, done)

    app.use('/admin', admin)
    assert.strictEqual(app.listRoutes().length, 1)

    admin.enable('case sensitive routing')
    admin.enable('strict routing')
    admin.get('/Users', function (req, res) {
      res.send('users')
    })

    request(app).get('/admin/users').expect(404, cb)
    request(app).get('/admin/Users/').expect(404, cb)
  })

  it('should defer router creation until after mounting and configuration', function (done) {
    const app = express()
    const admin = express()
    const cb = after(3, done)

    admin.on('mount', function () {
      this.enable('case sensitive routing')
    })
    app.use('/admin', admin)
    admin.enable('strict routing')
    admin.get('/Users', function (req, res) {
      res.send('users')
    })

    assert.strictEqual(app.listRoutes()[0].router, admin)
    assert.strictEqual((admin.router as any).caseSensitive, true)
    assert.strictEqual((admin.router as any).strict, true)

    request(app).get('/admin/Users').expect(200, 'users', cb)
    request(app).get('/admin/users').expect(404, cb)
    request(app).get('/admin/Users/').expect(404, cb)
  })

  it('should preserve sub-application dispatch and restore the parent application', function (done) {
    const app = express()
    const admin = express()

    app.request.scope = function () {
      return 'parent'
    }
    admin.request.scope = function () {
      return 'child'
    }
    app.response.scope = function () {
      return 'parent'
    }
    admin.response.scope = function () {
      return 'child'
    }

    admin.get('/users', function (req, res, next) {
      assert.strictEqual(req.app, admin)
      assert.strictEqual(res.app, admin)
      assert.strictEqual(req.scope(), 'child')
      assert.strictEqual(res.scope(), 'child')
      res.setHeader('x-subapp', 'hit')
      next()
    })
    app.use('/admin', admin)
    app.use(function (req, res) {
      assert.strictEqual(req.app, app)
      assert.strictEqual(res.app, app)
      assert.strictEqual(req.scope(), 'parent')
      assert.strictEqual(res.scope(), 'parent')
      res.send('parent')
    })

    assert.strictEqual(app.listRoutes()[0].router, admin)

    request(app).get('/admin/users').expect('x-subapp', 'hit').expect(200, 'parent', done)
  })

  it('should restore the parent application when a sub-application rejects a promise', function (done) {
    const app = express()
    const admin = express()
    const error = new Error('sub-application failure')

    admin.get('/users', function (req, res) {
      assert.strictEqual(req.app, admin)
      assert.strictEqual(res.app, admin)
      return Promise.reject(error)
    })
    app.use('/admin', admin)
    app.use(function (err, req, res, next) {
      assert.strictEqual(err, error)
      assert.strictEqual(req.app, app)
      assert.strictEqual(res.app, app)
      assert.strictEqual(Object.getPrototypeOf(req), app.request)
      assert.strictEqual(Object.getPrototypeOf(res), app.response)
      res.status(500).send(err.message)
    })

    assert.strictEqual(app.listRoutes()[0].router, admin)

    request(app).get('/admin/users').expect(500, 'sub-application failure', done)
  })
})

function noop() {}
