// 6.x (MIGRATING-6.md): a mounted sub-app's routes follow the routing
// settings it reports through app.get(), whenever they were added
// (expressjs/express#2564). The first describe is expressjs/express PR #7561's
// tests (by UlisesGascon, MIT), as they are there apart from `const` for
// `var`; Express 5.3.0 fails 8 of its 14. The rest is the fork's.

import assert from 'node:assert'
import express from '../'
import request from 'supertest'

describe('app.router', function () {
  describe('routing settings of mounted sub-apps', function () {
    // Both settings share the same mechanism: the app router is created
    // lazily on the first route registration and the options are frozen
    // at that moment. These tests describe the intended behavior: a
    // sub-app honors the routing settings it reports through app.get()
    // after being mounted, regardless of when its routes were added.
    const cases = [
      {
        setting: 'case sensitive routing',
        route: '/uSer',
        exact: '/uSer',
        variant: '/user'
      },
      {
        setting: 'strict routing',
        route: '/user',
        exact: '/user',
        variant: '/user/'
      }
    ]

    cases.forEach(function (test) {
      describe('when "' + test.setting + '" is enabled on the parent', function () {
        it('should apply to sub-app routes registered after mount', function (done) {
          const app = express()
          const blog = express()

          app.enable(test.setting)
          app.use('/blog', blog)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          request(app)
            .get('/blog' + test.variant)
            .expect(404, done)
        })

        it('should apply to sub-app routes registered before mount', function (done) {
          const app = express()
          const blog = express()

          app.enable(test.setting)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          app.use('/blog', blog)

          request(app)
            .get('/blog' + test.variant)
            .expect(404, done)
        })

        it('should keep the reported setting and the router in agreement', function (done) {
          const app = express()
          const blog = express()

          app.enable(test.setting)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          app.use('/blog', blog)

          assert.strictEqual(blog.enabled(test.setting), true)

          request(app)
            .get('/blog' + test.exact)
            .expect(200, 'tj', function (err) {
              if (err) return done(err)
              request(app)
                .get('/blog' + test.variant)
                .expect(404, done)
            })
        })

        it('should prefer an explicit sub-app setting over the inherited one', function (done) {
          const app = express()
          const blog = express()

          app.enable(test.setting)
          blog.disable(test.setting)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          app.use('/blog', blog)

          assert.strictEqual(blog.enabled(test.setting), false)

          request(app)
            .get('/blog' + test.variant)
            .expect(200, 'tj', done)
        })

        it('should not reach a sub-app route that a parent guard on a sub-path does not cover', function (done) {
          const app = express()
          const blog = express()

          app.enable(test.setting)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          // a route-level guard honors the parent routing settings, so the
          // variant path is not covered by it and falls through to the sub-app
          app.all('/blog' + test.route, function (req, res) {
            res.sendStatus(403)
          })
          app.use('/blog', blog)

          request(app)
            .get('/blog' + test.exact)
            .expect(403, function (err) {
              if (err) return done(err)
              request(app)
                .get('/blog' + test.variant)
                .expect(404, done)
            })
        })

        it('should always block behind a parent guard on the full mount path', function (done) {
          const app = express()
          const blog = express()

          app.enable(test.setting)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          app.use('/blog', function (req, res) {
            res.sendStatus(403)
          })
          app.use('/blog', blog)

          request(app)
            .get('/blog' + test.variant)
            .expect(403, done)
        })

        it('should reject mounting the same sub-app under parents with conflicting settings', function () {
          const strict = express()
          const loose = express()
          const blog = express()

          strict.enable(test.setting)

          blog.get(test.route, function (req, res) {
            res.end('tj')
          })

          strict.use('/blog', blog)

          assert.throws(
            function () {
              loose.use('/blog', blog)
            },
            new RegExp("conflicting '" + test.setting + "'")
          )
        })
      })
    })
  })
})

describe('routing settings of mounted sub-apps (fork)', function () {
  it('reach the routes of a sub-app mounted on a sub-app before either was mounted', async function () {
    const app = express()
    const blog = express()
    const posts = express()
    posts.get('/Hello', (req, res) => res.send('post'))
    blog.use('/posts', posts)
    app.enable('case sensitive routing')
    app.use('/blog', blog)
    assert.strictEqual(posts.enabled('case sensitive routing'), true)
    await request(app).get('/blog/posts/Hello').expect(200, 'post')
    await request(app).get('/blog/posts/hello').expect(404)
  })

  it('reach use() paths, array paths and app.route(), and leave RegExp paths as they are', async function () {
    const app = express()
    const blog = express()
    blog.use('/Admin', (req, res) => res.send('admin'))
    blog.get(['/A', '/B'], (req, res) => res.send('array'))
    blog.route('/Route').get((req, res) => res.send('route'))
    blog.get(/^\/regexp$/i, (req, res) => res.send('regexp'))
    app.enable('case sensitive routing')
    app.use('/blog', blog)
    await request(app).get('/blog/Admin/x').expect(200, 'admin')
    await request(app).get('/blog/admin/x').expect(404)
    await request(app).get('/blog/B').expect(200, 'array')
    await request(app).get('/blog/b').expect(404)
    await request(app).get('/blog/Route').expect(200, 'route')
    await request(app).get('/blog/route').expect(404)
    await request(app).get('/blog/REGEXP').expect(200, 'regexp')
  })

  it('leave use() paths loose under "strict routing", as use() always builds them', async function () {
    const app = express()
    const blog = express()
    blog.use('/docs/', (req, res) => res.send('docs'))
    app.enable('strict routing')
    app.use('/blog', blog)
    await request(app).get('/blog/docs').expect(200, 'docs')
  })

  it('turn "strict mount routing" on and off again for a router that exists', async function () {
    // "/dir" reaches the sub-app's get('/') unless strict mounts are on
    for (const [before, after, status] of [
      [true, false, 200],
      [false, true, 404],
      [false, false, 200],
      [true, true, 404]
    ] as const) {
      const app = express()
      const dir = express()
      dir.enable('strict routing')
      dir.set('strict mount routing', before)
      dir.get('/', (req, res) => res.send('dir'))
      dir.set('strict mount routing', after)
      // so the mount also builds the routes' matchers again
      app.enable('case sensitive routing')
      app.use('/dir', dir)
      await request(app).get('/dir').expect(status)
      await request(app).get('/dir/').expect(200, 'dir')
      assert.strictEqual(Object.hasOwn(dir.router, 'strictMount'), after)
    }
  })

  it('keep each layer, its handlers, params and error handlers', async function () {
    const app = express()
    const blog = express()
    blog.get('/Post/:id', (req, res, next) =>
      req.params.id === 'bad' ? next(new Error('bad')) : res.send(req.params.id)
    )
    blog.error((err, req, res, next) => res.status(500).send('caught ' + err.message))
    const layers = blog.router.stack.slice()
    app.enable('case sensitive routing')
    app.use('/blog', blog)
    assert.deepStrictEqual(blog.router.stack, layers)
    for (let i = 0; i < layers.length; i++) assert.strictEqual(blog.router.stack[i], layers[i])
    await request(app).get('/blog/Post/7').expect(200, '7')
    await request(app).get('/blog/post/7').expect(404)
    await request(app).get('/blog/Post/bad').expect(500, 'caught bad')
  })

  it('leave a hole in the routes alone, as after `delete router.stack[i]`', async function () {
    const app = express()
    app.enable('case sensitive routing')
    const blog = express()
    blog.get('/one', (_req, res) => void res.send('one'))
    blog.use((_req, res) => void res.send('before the hole'))
    blog.get('/two', (_req, res) => void res.send('two'))
    delete blog.router.stack[2]
    app.use('/blog', blog)
    await request(app).get('/blog/one').expect(200, 'one')
    await request(app).get('/blog/ONE').expect(200, 'before the hole')
  })

  for (const [setting, path] of [
    ['case sensitive routing', '/POST7/list'],
    ['strict routing', '/post7/list/']
  ] as const) {
    it(`change "${setting}" of an app with many routes that has answered requests before the mount`, async function () {
      for (const on of [true, false]) {
        const blog = express()
        blog.set(setting, !on)
        for (let i = 0; i < 20; i++) blog.get(`/post${i}/list`, (_req, res) => void res.send(String(i)))
        await request(blog).get('/post7/list').expect(200, '7')
        await request(blog)
          .get(path)
          .expect(on ? 200 : 404)
        blog.set(setting, on)
        const app = express()
        app.use('/blog', blog)
        await request(app).get('/blog/post7/list').expect(200, '7')
        await request(app)
          .get(`/blog${path}`)
          .expect(on ? 404 : 200)
      }
    })
  }

  it('do not change a router mounted with use(), which has its own options', async function () {
    const app = express()
    const blog = express()
    const router = express.Router()
    router.get('/Hello', (req, res) => res.send('router'))
    blog.use('/r', router)
    app.enable('case sensitive routing')
    app.use('/blog', blog)
    await request(app).get('/blog/r/hello').expect(200, 'router')
  })

  it('follow the settings at the mount, not changes to the parent after it', async function () {
    const app = express()
    const blog = express()
    blog.get('/Hello', (req, res) => res.send('hi'))
    app.use('/blog', blog)
    app.enable('case sensitive routing')
    await request(app).get('/blog/hello').expect(200, 'hi')
  })

  it('allow mounting a sub-app twice under one parent, or under parents that agree', function () {
    const a = express()
    const b = express()
    const blog = express()
    a.enable('strict routing')
    b.enable('strict routing')
    a.use('/one', blog)
    a.use('/two', blog)
    b.use('/blog', blog)
    assert.strictEqual(blog.parent, b)
  })

  it('allow parents that differ on a setting the sub-app sets itself', function () {
    const strict = express()
    const loose = express()
    const blog = express()
    blog.enable('strict routing')
    strict.enable('strict routing')
    strict.use('/blog', blog)
    loose.use('/blog', blog)
    assert.strictEqual(blog.enabled('strict routing'), true)
  })

  it('throw on a conflict before the second parent changes anything', function () {
    const strict = express()
    const loose = express()
    const blog = express()
    strict.enable('case sensitive routing')
    strict.use('/blog', blog)
    const stack = loose.router.stack.length
    assert.throws(
      () => loose.use('/blog', blog),
      (err: any) =>
        err.code === 'EXPRESS_ERR_CONFLICTING_ROUTING_SETTING' &&
        err.message ===
          "app.use(): the sub-app is mounted under parents with conflicting 'case sensitive routing' settings; set 'case sensitive routing' on the sub-app itself"
    )
    assert.strictEqual(loose.router.stack.length, stack)
    assert.strictEqual(blog.parent, strict)
    assert.strictEqual(blog.enabled('case sensitive routing'), true)
  })
})
