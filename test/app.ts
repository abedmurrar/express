import assert from 'node:assert'
import express from '..'
import http from 'node:http'
import request from 'supertest'

describe('app', function () {
  it('should inherit from event emitter', function (done) {
    const app = express()
    // @ts-expect-error the types declare only the 'mount' event; this tests any event
    app.on('foo', done)
    app.emit('foo')
  })

  it('should be callable', function () {
    const app = express()
    assert.equal(typeof app, 'function')
  })

  it('should 404 without routes', function (done) {
    request(express()).get('/').expect(404, done)
  })

  // upstream PR #7685
  it('should not throw when headers are already sent', function (done) {
    const app = express()

    app.get('/', function (req, res) {
      res.end('ok')
    })

    const server = http.createServer(function (req, res) {
      res.flushHeaders()
      app(req, res)
    })

    request(server).get('/').expect(200, 'ok', done)
  })
})

describe('app.parent', function () {
  it('should return the parent when mounted', function () {
    const app = express(),
      blog = express(),
      blogAdmin = express()

    app.use('/blog', blog)
    blog.use('/admin', blogAdmin)

    assert(!app.parent, 'app.parent')
    assert.strictEqual(blog.parent, app)
    assert.strictEqual(blogAdmin.parent, blog)
  })
})

describe('app.mountpath', function () {
  it('should return the mounted path', function () {
    const admin = express()
    const app = express()
    const blog = express()
    const fallback = express()

    app.use('/blog', blog)
    app.use(fallback)
    blog.use('/admin', admin)

    assert.strictEqual(admin.mountpath, '/admin')
    assert.strictEqual(app.mountpath, '/')
    assert.strictEqual(blog.mountpath, '/blog')
    assert.strictEqual(fallback.mountpath, '/')
  })
})

describe('app.path()', function () {
  it('should return the canonical', function () {
    const app = express(),
      blog = express(),
      blogAdmin = express()

    app.use('/blog', blog)
    blog.use('/admin', blogAdmin)

    assert.strictEqual(app.path(), '')
    assert.strictEqual(blog.path(), '/blog')
    assert.strictEqual(blogAdmin.path(), '/blog/admin')
  })

  // not in 5.3.0: it gave "//admin", another host in a redirect, and "/" for an app at "/"
  it('should not end with a slash, nor have two between mount paths', function () {
    const nest = (...paths) =>
      paths.reduce(function (parent, path) {
        const app = express()
        parent.use(path, app)
        return app
      }, express())

    assert.strictEqual(nest('/').path(), '')
    assert.strictEqual(nest('/', '/').path(), '')
    assert.strictEqual(nest('/blog/').path(), '/blog')
    assert.strictEqual(nest('//').path(), '')
    assert.strictEqual(nest('/', '/admin').path(), '/admin')
    assert.strictEqual(nest('/', '/', '/admin', '/users').path(), '/admin/users')
    assert.strictEqual(nest('/blog/', '/admin').path(), '/blog/admin')
    assert.strictEqual(nest('/blog', '/', '/admin').path(), '/blog/admin')
    assert.strictEqual(nest('/', '/{*all}').path(), '/{*all}')
    assert.strictEqual(nest(['/', '/blog']).path(), '/,/blog')
  })
})

describe('in development', function () {
  before(function () {
    this.env = process.env.NODE_ENV
    process.env.NODE_ENV = 'development'
  })

  after(function () {
    process.env.NODE_ENV = this.env
  })

  it('should disable "view cache"', function () {
    const app = express()
    assert.ok(!app.enabled('view cache'))
  })
})

describe('in production', function () {
  before(function () {
    this.env = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
  })

  after(function () {
    process.env.NODE_ENV = this.env
  })

  it('should enable "view cache"', function () {
    const app = express()
    assert.ok(app.enabled('view cache'))
  })
})

describe('without NODE_ENV', function () {
  before(function () {
    this.env = process.env.NODE_ENV
    process.env.NODE_ENV = ''
  })

  after(function () {
    process.env.NODE_ENV = this.env
  })

  // 6.x (MIGRATING-6.md, "env is production when NODE_ENV is unset")
  it('should default to production', function () {
    const app = express()
    assert.strictEqual(app.get('env'), 'production')
  })

  it('should enable "view cache"', function () {
    const app = express()
    assert.ok(app.enabled('view cache'))
  })

  it('should leave error details out of the default error page', function (done) {
    const app = express()

    app.get('/', function () {
      throw new Error('secret detail')
    })

    request(app)
      .get('/')
      .expect(500)
      .expect(function (res) {
        assert.ok(!res.text.includes('secret detail'), res.text)
        assert.ok(res.text.includes('Internal Server Error'), res.text)
      })
      .end(done)
  })

  it('should still read NODE_ENV when it is set', function () {
    process.env.NODE_ENV = 'development'
    try {
      assert.strictEqual(express().get('env'), 'development')
    } finally {
      process.env.NODE_ENV = ''
    }
  })
})

describe('with NODE_ENV deleted', function () {
  before(function () {
    this.env = process.env.NODE_ENV
    delete process.env.NODE_ENV
  })

  after(function () {
    process.env.NODE_ENV = this.env
  })

  it('should default to production', function () {
    assert.strictEqual(express().get('env'), 'production')
  })
})
