import assert from 'node:assert'
import path from 'node:path'
import express from '..'

describe('config', function () {
  describe('.set()', function () {
    it('should set a value', function () {
      const app = express()
      app.set('foo', 'bar')
      assert.equal(app.get('foo'), 'bar')
    })

    it('should set prototype values', function () {
      const app = express()
      app.set('hasOwnProperty', 42)
      assert.strictEqual(app.get('hasOwnProperty'), 42)
    })

    it('should default "views" to the views folder of the working directory', function () {
      assert.strictEqual(express().get('views'), path.resolve('views'))
    })

    it('should return the app', function () {
      const app = express()
      assert.equal(app.set('foo', 'bar'), app)
    })

    it('should return the app when undefined', function () {
      const app = express()
      assert.equal(app.set('foo', undefined), app)
    })

    it('should return set value', function () {
      const app = express()
      app.set('foo', 'bar')
      // @ts-expect-error app.set(name) with one argument reads a setting, which the types don't declare
      assert.strictEqual(app.set('foo'), 'bar')
    })

    it('should return undefined for prototype values', function () {
      const app = express()
      // @ts-expect-error app.set(name) with one argument reads a setting, which the types don't declare
      assert.strictEqual(app.set('hasOwnProperty'), undefined)
    })

    describe('"etag"', function () {
      it('should throw on bad value', function () {
        const app = express()
        assert.throws(app.set.bind(app, 'etag', 42), /unknown value/)
      })

      it('should set "etag fn"', function () {
        const app = express()
        const fn = function () {}
        app.set('etag', fn)
        assert.equal(app.get('etag fn'), fn)
      })
    })

    describe('"trust proxy"', function () {
      it('should set "trust proxy fn"', function () {
        const app = express()
        const fn = function () {}
        app.set('trust proxy', fn)
        assert.equal(app.get('trust proxy fn'), fn)
      })

      // 6.x (#6541; MIGRATING-6.md)
      // app.set stores the value first, as for a bad "etag" or "query parser"
      // value; the compiled function stays the one before
      it('should throw for a hop count, leaving "trust proxy fn" as it was', function () {
        for (const n of [0, 1, 2, 1.5, -1, Number.NaN]) {
          const app = express()
          app.set('trust proxy', 'loopback')
          const before = app.get('trust proxy fn')
          assert.throws(() => app.set('trust proxy', n), {
            name: 'TypeError',
            code: 'EXPRESS_ERR_TRUST_PROXY_HOP_COUNT',
            message:
              "app.set('trust proxy', " +
              n +
              '): a hop count is not supported; list the proxy addresses or subnets instead'
          })
          assert.strictEqual(app.get('trust proxy fn'), before)
        }
      })

      it('should still take true, false, an address list, an array and a function', function () {
        const fn = function () {
          return true
        }
        for (const value of [true, false, 'loopback', '10.0.0.0/8, 127.0.0.1', ['loopback', '10.0.0.1'], fn]) {
          const app = express()
          app.set('trust proxy', value)
          assert.strictEqual(typeof app.get('trust proxy fn'), 'function')
        }
      })

      it('should read the string "1" as an address, as Express 5 did, not as a hop count', function () {
        // proxy-addr reads "1" as the IPv4 address 0.0.0.1
        const fn = express().set('trust proxy', '1').get('trust proxy fn')
        assert.strictEqual(fn('0.0.0.1', 0), true)
        assert.strictEqual(fn('127.0.0.1', 0), false)
        assert.strictEqual(fn('127.0.0.1', 1), false)
      })
    })
  })

  describe('.get()', function () {
    it('should return undefined when unset', function () {
      const app = express()
      assert.strictEqual(app.get('foo'), undefined)
    })

    it('should return undefined for prototype values', function () {
      const app = express()
      assert.strictEqual(app.get('hasOwnProperty'), undefined)
    })

    it('should otherwise return the value', function () {
      const app = express()
      app.set('foo', 'bar')
      assert.equal(app.get('foo'), 'bar')
    })

    describe('when mounted', function () {
      it('should default to the parent app', function () {
        const app = express()
        const blog = express()

        app.set('title', 'Express')
        app.use(blog)
        assert.equal(blog.get('title'), 'Express')
      })

      it('should given precedence to the child', function () {
        const app = express()
        const blog = express()

        app.use(blog)
        app.set('title', 'Express')
        blog.set('title', 'Some Blog')

        assert.equal(blog.get('title'), 'Some Blog')
      })

      it('should inherit "trust proxy" setting', function () {
        const app = express()
        const blog = express()

        function fn() {
          return false
        }

        app.set('trust proxy', fn)
        assert.equal(app.get('trust proxy'), fn)
        assert.equal(app.get('trust proxy fn'), fn)

        app.use(blog)

        assert.equal(blog.get('trust proxy'), fn)
        assert.equal(blog.get('trust proxy fn'), fn)
      })

      it('should keep the child "trust proxy" setting when the parent has no "trust proxy fn"', function () {
        const app = express()
        const blog = express()

        app.set('trust proxy fn', undefined)
        app.use(blog)

        assert.strictEqual(blog.get('trust proxy'), false)
        assert.strictEqual(typeof blog.get('trust proxy fn'), 'function')
      })

      it('should prefer child "trust proxy" setting', function () {
        const app = express()
        const blog = express()

        function fn1() {
          return false
        }
        function fn2() {
          return true
        }

        app.set('trust proxy', fn1)
        assert.equal(app.get('trust proxy'), fn1)
        assert.equal(app.get('trust proxy fn'), fn1)

        blog.set('trust proxy', fn2)
        assert.equal(blog.get('trust proxy'), fn2)
        assert.equal(blog.get('trust proxy fn'), fn2)

        app.use(blog)

        assert.equal(app.get('trust proxy'), fn1)
        assert.equal(app.get('trust proxy fn'), fn1)
        assert.equal(blog.get('trust proxy'), fn2)
        assert.equal(blog.get('trust proxy fn'), fn2)
      })
    })
  })

  describe('.enable()', function () {
    it('should set the value to true', function () {
      const app = express()
      assert.equal(app.enable('tobi'), app)
      assert.strictEqual(app.get('tobi'), true)
    })

    it('should set prototype values', function () {
      const app = express()
      app.enable('hasOwnProperty')
      assert.strictEqual(app.get('hasOwnProperty'), true)
    })
  })

  describe('.disable()', function () {
    it('should set the value to false', function () {
      const app = express()
      assert.equal(app.disable('tobi'), app)
      assert.strictEqual(app.get('tobi'), false)
    })

    it('should set prototype values', function () {
      const app = express()
      app.disable('hasOwnProperty')
      assert.strictEqual(app.get('hasOwnProperty'), false)
    })
  })

  describe('.enabled()', function () {
    it('should default to false', function () {
      const app = express()
      assert.strictEqual(app.enabled('foo'), false)
    })

    it('should return true when set', function () {
      const app = express()
      app.set('foo', 'bar')
      assert.strictEqual(app.enabled('foo'), true)
    })

    it('should default to false for prototype values', function () {
      const app = express()
      assert.strictEqual(app.enabled('hasOwnProperty'), false)
    })
  })

  describe('.disabled()', function () {
    it('should default to true', function () {
      const app = express()
      assert.strictEqual(app.disabled('foo'), true)
    })

    it('should return false when set', function () {
      const app = express()
      app.set('foo', 'bar')
      assert.strictEqual(app.disabled('foo'), false)
    })

    it('should default to true for prototype values', function () {
      const app = express()
      assert.strictEqual(app.disabled('hasOwnProperty'), true)
    })
  })
})
