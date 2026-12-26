import assert from 'node:assert'
import after from 'after'
import ejs from 'ejs'
import express from '..'
import fs from 'node:fs'
import path from 'node:path'
import tmpl from './support/tmpl'

describe('app', function () {
  describe('.render(name, fn)', function () {
    it('should call back asynchronously for an engine that calls back synchronously', function (done) {
      const app = express()
      const order: string[] = []

      app.engine('tmpl', function (path, options, callback) {
        callback(null, 'rendered')
      })

      app.render(path.join(__dirname, 'fixtures', 'user.tmpl'), function (err, str) {
        if (err) return done(err)
        order.push(str as string)
        assert.deepStrictEqual(order, ['after render', 'rendered'])
        done()
      })
      order.push('after render')
    })

    it('should support absolute paths', function (done) {
      const app = createApp()

      app.locals.user = { name: 'tobi' }

      app.render(path.join(__dirname, 'fixtures', 'user.tmpl'), function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        done()
      })
    })

    it('should support absolute paths with "view engine"', function (done) {
      const app = createApp()

      app.set('view engine', 'tmpl')
      app.locals.user = { name: 'tobi' }

      app.render(path.join(__dirname, 'fixtures', 'user'), function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        done()
      })
    })

    it('should throw without a view engine or file extension', function () {
      const app = express()

      assert.throws(function () {
        app.render('user', function () {
          assert.fail('render callback should not be called')
        })
      }, /No default engine was specified and no extension was provided\./)
    })

    it('should throw when the view engine module does not exist', function () {
      const app = express()

      app.set('view engine', 'express-test-missing-engine')

      assert.throws(
        function () {
          app.render('user', function () {
            assert.fail('render callback should not be called')
          })
        },
        {
          code: 'MODULE_NOT_FOUND',
          message: /^Cannot find module 'express-test-missing-engine'(?:\n|$)/
        }
      )
    })

    it('should expose app.locals', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.locals.user = { name: 'tobi' }

      app.render('user.tmpl', function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        done()
      })
    })

    it('should support index.<engine>', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.set('view engine', 'tmpl')

      app.render('blog/post', function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<h1>blog post</h1>')
        done()
      })
    })

    it('should handle render error throws', function (done) {
      const app = express()

      function View(name, options) {
        this.name = name
        this.path = 'fale'
      }

      View.prototype.render = function (options, fn) {
        throw new Error('err!')
      }

      app.set('view', View)

      app.render('something', function (err, str) {
        assert.ok(err)
        assert.strictEqual(err.message, 'err!')
        done()
      })
    })

    describe('when the file does not exist', function () {
      it('should provide a helpful error', function (done) {
        const app = createApp()

        app.set('views', path.join(__dirname, 'fixtures'))
        app.render('rawr.tmpl', function (err) {
          assert.ok(err)
          assert.equal(
            err.message,
            'Failed to lookup view "rawr.tmpl" in views directory "' + path.join(__dirname, 'fixtures') + '"'
          )
          done()
        })
      })
    })

    describe('when an error occurs', function () {
      it('should invoke the callback', function (done) {
        const app = createApp()

        app.set('views', path.join(__dirname, 'fixtures'))

        app.render('user.tmpl', function (err) {
          assert.ok(err)
          assert.equal(err.name, 'RenderError')
          done()
        })
      })

      it('should pass a sync engine throw to the callback on first render', function (done) {
        const app = express()
        const error = new Error('render failed')

        app.engine('tmpl', function () {
          throw error
        })
        app.set('views', path.join(__dirname, 'fixtures'))

        app.render('user.tmpl', function (err) {
          assert.strictEqual(err, error)
          done()
        })
      })
    })

    describe('when an extension is given', function () {
      it('should render the template', function (done) {
        const app = createApp()

        app.set('views', path.join(__dirname, 'fixtures'))

        app.render('email.tmpl', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(str, '<p>This is an email</p>')
          done()
        })
      })
    })

    describe('when "view engine" is given', function () {
      it('should render the template', function (done) {
        const app = createApp()

        app.set('view engine', 'tmpl')
        app.set('views', path.join(__dirname, 'fixtures'))

        app.render('email', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(str, '<p>This is an email</p>')
          done()
        })
      })
    })

    describe('when "views" is given', function () {
      it('should lookup the file in the path', function (done) {
        const app = createApp()

        app.set('views', path.join(__dirname, 'fixtures', 'default_layout'))
        app.locals.user = { name: 'tobi' }

        app.render('user.tmpl', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(str, '<p>tobi</p>')
          done()
        })
      })

      describe('when array of paths', function () {
        it('should lookup the file in the path', function (done) {
          const app = createApp()
          const views = [
            path.join(__dirname, 'fixtures', 'local_layout'),
            path.join(__dirname, 'fixtures', 'default_layout')
          ]

          app.set('views', views)
          app.locals.user = { name: 'tobi' }

          app.render('user.tmpl', function (err, str) {
            if (err) return done(err)
            assert.strictEqual(str, '<span>tobi</span>')
            done()
          })
        })

        it('should lookup in later paths until found', function (done) {
          const app = createApp()
          const views = [
            path.join(__dirname, 'fixtures', 'local_layout'),
            path.join(__dirname, 'fixtures', 'default_layout')
          ]

          app.set('views', views)
          app.locals.name = 'tobi'

          app.render('name.tmpl', function (err, str) {
            if (err) return done(err)
            assert.strictEqual(str, '<p>tobi</p>')
            done()
          })
        })

        it('should continue past an empty-string root', function (done) {
          const app = createApp()

          app.set('views', ['', path.join(__dirname, 'fixtures')])
          app.locals.user = { name: 'tobi' }

          app.render('user.tmpl', function (err, str) {
            if (err) return done(err)
            assert.strictEqual(str, '<p>tobi</p>')
            done()
          })
        })

        it('should continue looking up after an ENOTDIR stat error', function (done) {
          const app = createApp()
          const views = [path.join(__dirname, 'fixtures', 'user.tmpl'), path.join(__dirname, 'fixtures')]

          app.set('views', views)
          app.locals.user = { name: 'tobi' }

          app.render('user.tmpl', function (err, str) {
            if (err) return done(err)
            assert.strictEqual(str, '<p>tobi</p>')
            done()
          })
        })

        it('should error if file does not exist', function (done) {
          const app = createApp()
          const views = [
            path.join(__dirname, 'fixtures', 'local_layout'),
            path.join(__dirname, 'fixtures', 'default_layout')
          ]

          app.set('views', views)
          app.locals.name = 'tobi'

          app.render('pet.tmpl', function (err, str) {
            assert.ok(err)
            assert.equal(
              err.message,
              'Failed to lookup view "pet.tmpl" in views directories "' + views[0] + '" or "' + views[1] + '"'
            )
            done()
          })
        })

        it('should name every directory in the lookup error', function (done) {
          const app = createApp()
          const views = [
            path.join(__dirname, 'fixtures', 'local_layout'),
            path.join(__dirname, 'fixtures', 'default_layout'),
            path.join(__dirname, 'fixtures', 'blog')
          ]

          app.set('views', views)

          app.render('pet.tmpl', function (err) {
            assert.ok(err)
            assert.equal(
              err.message,
              'Failed to lookup view "pet.tmpl" in views directories "' +
                views[0] +
                '", "' +
                views[1] +
                '" or "' +
                views[2] +
                '"'
            )
            done()
          })
        })

        it('should name a single directory given as an array as a directory', function (done) {
          const app = createApp()
          const views = [path.join(__dirname, 'fixtures', 'local_layout')]

          app.set('views', views)

          app.render('pet.tmpl', function (err) {
            assert.ok(err)
            assert.equal(err.message, 'Failed to lookup view "pet.tmpl" in views directory "' + views[0] + '"')
            done()
          })
        })
      })
    })

    describe('when a "view" constructor is given', function () {
      it('should create an instance of it', function (done) {
        const app = express()

        function View(name, options) {
          this.name = name
          this.path = 'path is required by application.js as a signal of success even though it is not used there.'
        }

        View.prototype.render = function (options, fn) {
          fn(null, 'abstract engine')
        }

        app.set('view', View)

        app.render('something', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(str, 'abstract engine')
          done()
        })
      })

      it('should error when a custom view leaves path unset', function (done) {
        const app = express()

        function View(name, options) {
          this.name = name
          this.root = options.root
        }

        View.prototype.render = function () {
          throw new Error('render should not be called')
        }

        app.set('view', View)

        app.render('something', function (err) {
          assert.ok(err)
          assert.match(err.message, /^Failed to lookup view "something"/)
          done()
        })
      })

      it('should honor a View subclass that clears path to deny a view', function (done) {
        const app = express()
        const BaseView = app.get('view')

        app.engine('tmpl', function (file, options, fn) {
          fn(null, 'served')
        })
        app.set('views', path.join(__dirname, 'fixtures'))

        function DenyView(name, options) {
          BaseView.call(this, name, options)
          this.path = null
        }

        DenyView.prototype = Object.create(BaseView.prototype)
        DenyView.prototype.constructor = DenyView

        app.set('view', DenyView)

        app.render('user.tmpl', function (err) {
          assert.ok(err, 'denied view must not be served')
          assert.match(err.message, /^Failed to lookup view "user\.tmpl"/)
          done()
        })
      })
    })

    describe('engine caching', function () {
      it('should cache an automatically loaded engine', function (done) {
        const app = express()

        app.disable('view cache')
        app.set('views', path.join(__dirname, 'fixtures'))
        app.locals.user = { name: 'tobi' }

        assert.strictEqual(app.engines['.ejs'], undefined)

        app.render('user.ejs', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(str, '<p>tobi</p>')
          assert.strictEqual(app.engines['.ejs'], ejs.__express)
          done()
        })
      })

      it('should use a replacement engine on subsequent renders', function (done) {
        const app = express()
        let calls = 0

        // Construct a new View on each render so its cached engine is exercised.
        app.disable('view cache')
        app.set('views', path.join(__dirname, 'fixtures'))
        app.locals.user = { name: 'tobi' }

        app.render('user.ejs', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(str, '<p>tobi</p>')

          const engine = app.engines['.ejs']
          assert.strictEqual(engine, ejs.__express)

          app.engine('ejs', function (file, options, callback) {
            calls++
            engine(file, options, callback)
          })
          app.locals.user = { name: 'loki' }

          app.render('user.ejs', function (err2, str2) {
            if (err2) return done(err2)
            assert.strictEqual(str2, '<p>loki</p>')
            assert.strictEqual(calls, 1)
            done()
          })
        })
      })
    })

    describe('caching', function () {
      it('should not cache views whose lookup failed', function (done) {
        const app = createApp()

        app.enable('view cache')
        app.set('views', path.join(__dirname, 'fixtures', 'local_layout'))

        app.render('email.tmpl', function (err) {
          assert.ok(err)
          assert.match(err.message, /^Failed to lookup view "email\.tmpl"/)

          app.set('views', path.join(__dirname, 'fixtures'))

          app.render('email.tmpl', function (err2, str) {
            if (err2) return done(err2)
            assert.strictEqual(str, '<p>This is an email</p>')
            done()
          })
        })
      })

      it('should always lookup view without cache', function (done) {
        const app = express()
        let count = 0

        function View(name, options) {
          this.name = name
          this.path = 'fake'
          count++
        }

        View.prototype.render = function (options, fn) {
          fn(null, 'abstract engine')
        }

        app.set('view cache', false)
        app.set('view', View)

        app.render('something', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(count, 1)
          assert.strictEqual(str, 'abstract engine')
          app.render('something', function (err, str) {
            if (err) return done(err)
            assert.strictEqual(count, 2)
            assert.strictEqual(str, 'abstract engine')
            done()
          })
        })
      })

      it('should cache with "view cache" setting', function (done) {
        const app = express()
        let count = 0

        function View(name, options) {
          this.name = name
          this.path = 'fake'
          count++
        }

        View.prototype.render = function (options, fn) {
          fn(null, 'abstract engine')
        }

        app.set('view cache', true)
        app.set('view', View)

        app.render('something', function (err, str) {
          if (err) return done(err)
          assert.strictEqual(count, 1)
          assert.strictEqual(str, 'abstract engine')
          app.render('something', function (err, str) {
            if (err) return done(err)
            assert.strictEqual(count, 1)
            assert.strictEqual(str, 'abstract engine')
            done()
          })
        })
      })

      // Not in Express 5.3.0: the cases below come from mutation testing
      function countingApp() {
        const app = express()
        const made = { count: 0 }

        function View(name, options) {
          this.name = name
          this.path = 'fake'
          made.count++
        }

        View.prototype.render = function (options, fn) {
          fn(null, 'abstract engine')
        }

        app.set('view cache', true)
        app.set('view', View)
        return { app, made }
      }

      function renderTwice(app, between, second, done, check) {
        app.render('something', function (err) {
          if (err) return done(err)
          between()
          app.render('something', second, function (err) {
            if (err) return done(err)
            check()
            done()
          })
        })
      }

      it('should look the view up again when the render turns the cache off', function (done) {
        const { app, made } = countingApp()
        renderTwice(
          app,
          function () {},
          { cache: false },
          done,
          function () {
            assert.strictEqual(made.count, 2)
          }
        )
      })

      it('should look the view up again when a folder is added to the "views" list', function (done) {
        const { app, made } = countingApp()
        app.set('views', ['/a'])
        renderTwice(
          app,
          function () {
            app.set('views', ['/a', '/b'])
          },
          {},
          done,
          function () {
            assert.strictEqual(made.count, 2)
          }
        )
      })

      it('should look the view up again when a later folder of the "views" list changes', function (done) {
        const { app, made } = countingApp()
        app.set('views', ['/a', '/b'])
        renderTwice(
          app,
          function () {
            app.set('views', ['/a', '/c'])
          },
          {},
          done,
          function () {
            assert.strictEqual(made.count, 2)
          }
        )
      })

      it('should keep the cached view for an equal "views" list', function (done) {
        const { app, made } = countingApp()
        app.set('views', ['/a', '/b'])
        renderTwice(
          app,
          function () {
            app.set('views', ['/a', '/b'])
          },
          {},
          done,
          function () {
            assert.strictEqual(made.count, 1)
          }
        )
      })
    })
  })

  // 6.x: the view file is looked up with fs.stat on its first render. The
  // tests from "should invoke the callback once" to "should deliver the lookup
  // error to every coalesced render" are upstream PR #2653's (by Aria Stewart
  // and Sebastian Beltran), without its stat-limit test (this fork has no
  // limit); the rest are the fork's.
  describe('view lookup (6.x)', function () {
    const originalStat = fs.stat

    afterEach(function () {
      fs.stat = originalStat
    })

    // count fs.stat calls while delegating to the real implementation
    function countStats() {
      const realStat = fs.stat
      const counter = {
        n: 0,
        restore: function () {
          fs.stat = realStat
        }
      }

      fs.stat = function countingStat() {
        counter.n++
        return realStat.apply(fs, arguments)
      } as any

      return counter
    }

    it('should invoke the callback once when the engine calls back and then throws', function (done) {
      const app = express()

      app.engine('tmpl', function (filePath, options, cb) {
        cb(null, 'html')
        throw new Error('post-callback throw')
      })
      app.set('views', path.join(__dirname, 'fixtures'))

      let calls = 0

      app.render('user.tmpl', function (err, str) {
        calls++
        if (err) return done(err)
        assert.strictEqual(str, 'html')

        setImmediate(function () {
          assert.strictEqual(calls, 1)
          done()
        })
      })
    })

    it('should ignore stat errors and keep looking up', function (done) {
      const app = createApp()

      // a file: lookups inside it fail with ENOTDIR
      app.set('views', [path.join(__dirname, 'fixtures', 'user.tmpl'), path.join(__dirname, 'fixtures')])
      app.locals.user = { name: 'tobi' }

      app.render('user.tmpl', function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        done()
      })
    })

    it('should complete with many renders in flight', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.locals.user = { name: 'tobi' }

      const cb = after(30, done)

      for (let i = 0; i < 30; i++) {
        app.render('user.tmpl', function (err, str) {
          if (err) return cb(err)
          assert.strictEqual(str, '<p>tobi</p>')
          cb()
        })
      }
    })

    it('should coalesce concurrent lookups of the same cached view', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.enable('view cache')
      app.locals.user = { name: 'tobi' }

      const stats = countStats()

      const cb = after(10, function (err) {
        stats.restore()
        if (err) return done(err)
        assert.strictEqual(stats.n, 1)
        done()
      })

      for (let i = 0; i < 10; i++) {
        app.render('user.tmpl', function (err, str) {
          if (err) return cb(err)
          assert.strictEqual(str, '<p>tobi</p>')
          cb()
        })
      }
    })

    it('should treat a synchronously-throwing stat as a lookup miss', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))

      // a null byte makes fs.stat throw synchronously instead of
      // reporting the error through its callback
      const bad = 'nul\u0000byte.tmpl'
      const cb = after(12, function (err) {
        if (err) return done(err)

        app.locals.user = { name: 'tobi' }
        app.render('user.tmpl', function (err2, str) {
          if (err2) return done(err2)
          assert.strictEqual(str, '<p>tobi</p>')
          done()
        })
      })

      for (let i = 0; i < 12; i++) {
        app.render(bad, function (err) {
          assert.ok(err)
          assert.match(err.message, /^Failed to lookup view/)
          cb()
        })
      }
    })

    it('should deliver sync stat failures asynchronously', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))

      let returned = false

      app.render('nul\u0000byte.tmpl', function (err) {
        assert.ok(returned, 'callback ran synchronously inside app.render')
        assert.ok(err)
        done()
      })

      returned = true
    })

    it('should error like the sync implementation for a misconfigured views setting', function (done) {
      const app = createApp()

      app.set('views', 123)
      app.enable('view cache')

      app.render('user.tmpl', function (err) {
        assert.ok(err instanceof TypeError)
        assert.match(err.message, /must be of type string/)

        // the cached instance must accept new renders, not queue them forever
        app.render('user.tmpl', function (err2) {
          assert.ok(err2 instanceof TypeError)
          assert.match(err2.message, /must be of type string/)
          done()
        })
      })
    })

    it('should error instead of crashing when a later root is invalid', function (done) {
      const app = createApp()

      app.set('views', [path.join(__dirname, 'fixtures', 'local_layout'), 123])

      // email.tmpl does not exist in the first (valid) root
      app.render('email.tmpl', function (err) {
        assert.ok(err instanceof TypeError)
        assert.match(err.message, /must be of type string/)
        done()
      })
    })

    it('should reuse the resolved path on subsequent renders', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.enable('view cache')
      app.locals.user = { name: 'tobi' }

      app.render('user.tmpl', function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')

        const stats = countStats()

        app.render('user.tmpl', function (err2, str2) {
          stats.restore()
          if (err2) return done(err2)
          assert.strictEqual(str2, '<p>tobi</p>')
          assert.strictEqual(stats.n, 0)
          done()
        })
      })
    })

    it('should deliver the lookup error to every coalesced render', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.enable('view cache')

      const cb = after(10, done)

      for (let i = 0; i < 10; i++) {
        app.render('does-not-exist.tmpl', function (err) {
          assert.ok(err)
          assert.match(err.message, /^Failed to lookup view/)
          cb()
        })
      }
    })

    it('should make no synchronous fs call from app.render to the rendered string', function (done) {
      const app = createApp()

      // email.tmpl is only in the second folder, so the lookup misses first
      app.set('views', [path.join(__dirname, 'fixtures', 'local_layout'), path.join(__dirname, 'fixtures')])

      // every fs.*Sync function, counting its calls
      const calls = []
      const originals = {}
      for (const name of Object.keys(fs)) {
        if (name.endsWith('Sync') && typeof fs[name] === 'function') {
          originals[name] = fs[name]
          fs[name] = function () {
            calls.push(name)
            return originals[name].apply(fs, arguments)
          }
        }
      }

      function restore() {
        Object.assign(fs, originals)
      }

      try {
        app.render('email.tmpl', function (err, str) {
          restore()
          if (err) return done(err)
          assert.strictEqual(str, '<p>This is an email</p>')
          assert.deepStrictEqual(calls, [])
          done()
        })
      } catch (err) {
        restore()
        throw err
      }
    })

    it('should skip a directory named like the view file', function (done) {
      const app = createApp()
      const views = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'express-view-dir-'))
      fs.mkdirSync(path.join(views, 'page.tmpl'))
      fs.mkdirSync(path.join(views, 'page'))
      fs.writeFileSync(path.join(views, 'page', 'index.tmpl'), '<p>index</p>')

      app.set('views', views)

      app.render('page.tmpl', function (err, str) {
        fs.rmSync(views, { recursive: true, force: true })
        if (err) return done(err)
        assert.strictEqual(str, '<p>index</p>')
        done()
      })
    })

    it('should create a View without looking its file up', function () {
      const View = express().get('view')
      const stats = countStats()

      const view = new View('user.tmpl', {
        root: path.join(__dirname, 'fixtures'),
        engines: { '.tmpl': tmpl }
      })

      stats.restore()
      assert.strictEqual(view.path, undefined)
      assert.ok(Object.hasOwn(view, 'path'))
      assert.strictEqual(stats.n, 0)
    })

    it('should look the file up for a View subclass that keeps path unset', function (done) {
      const app = createApp()
      const BaseView = app.get('view')
      const created = []

      function LoggedView(name, options) {
        BaseView.call(this, name, options)
        created.push(name)
      }
      LoggedView.prototype = Object.create(BaseView.prototype)
      LoggedView.prototype.constructor = LoggedView

      app.set('view', LoggedView)
      app.set('views', path.join(__dirname, 'fixtures'))
      app.locals.user = { name: 'tobi' }

      app.render('user.tmpl', function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        assert.deepStrictEqual(created, ['user.tmpl'])
        done()
      })
    })

    it('should look the "view engines" extensions up once for concurrent renders of a cached view', function (done) {
      const app = createApp()

      app.engine('html', function (file, options, cb) {
        cb(null, 'html:' + path.basename(file))
      })
      app.set('views', path.join(__dirname, 'fixtures'))
      app.set('view engines', ['tmpl', 'html'])
      app.enable('view cache')

      const stats = countStats()
      const cb = after(5, function (err) {
        stats.restore()
        if (err) return done(err)
        // todo.tmpl and todo/index.tmpl (misses), then todo.html
        assert.strictEqual(stats.n, 3)
        done()
      })

      for (let i = 0; i < 5; i++) {
        app.render('todo', function (err, str) {
          if (err) return cb(err)
          assert.strictEqual(str, 'html:todo.html')
          cb()
        })
      }
    })
  })

  describe('.render(name, options, fn)', function () {
    it('should render the template', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))

      const user = { name: 'tobi' }

      app.render('user.tmpl', { user: user }, function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        done()
      })
    })

    it('should expose app.locals', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.locals.user = { name: 'tobi' }

      app.render('user.tmpl', {}, function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')
        done()
      })
    })

    it('should give precedence to app.render() locals', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.locals.user = { name: 'tobi' }
      const jane = { name: 'jane' }

      app.render('user.tmpl', { user: jane }, function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>jane</p>')
        done()
      })
    })

    it('should accept null or undefined options', function (done) {
      const app = createApp()

      app.set('views', path.join(__dirname, 'fixtures'))
      app.locals.user = { name: 'tobi' }

      app.render('user.tmpl', null, function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, '<p>tobi</p>')

        app.render('user.tmpl', undefined, function (err2, str2) {
          if (err2) return done(err2)
          assert.strictEqual(str2, '<p>tobi</p>')
          done()
        })
      })
    })

    describe('caching', function () {
      it('should cache with cache option', function (done) {
        const app = express()
        let count = 0

        function View(name, options) {
          this.name = name
          this.path = 'fake'
          count++
        }

        View.prototype.render = function (options, fn) {
          fn(null, 'abstract engine')
        }

        app.set('view cache', false)
        app.set('view', View)

        app.render('something', { cache: true }, function (err, str) {
          if (err) return done(err)
          assert.strictEqual(count, 1)
          assert.strictEqual(str, 'abstract engine')
          app.render('something', { cache: true }, function (err, str) {
            if (err) return done(err)
            assert.strictEqual(count, 1)
            assert.strictEqual(str, 'abstract engine')
            done()
          })
        })
      })
    })
  })
})

function createApp() {
  const app = express()

  app.engine('.tmpl', tmpl)

  return app
}
