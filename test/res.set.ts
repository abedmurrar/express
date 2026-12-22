import express from '..'
import request from 'supertest'

describe('res', function () {
  describe('.set(field, value)', function () {
    it('should set the response header field', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('Content-Type', 'text/x-foo; charset=utf-8').end()
      })

      request(app).get('/').expect('Content-Type', 'text/x-foo; charset=utf-8').end(done)
    })

    it('should coerce to a string', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error a number, to test the coercion to a string
        res.set('X-Number', 123)
        res.end(typeof res.get('X-Number'))
      })

      request(app).get('/').expect('X-Number', '123').expect(200, 'string', done)
    })
  })

  describe('.set(field, values)', function () {
    it('should set multiple response header fields', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('Set-Cookie', ['type=ninja', 'language=javascript'])
        res.send(res.get('Set-Cookie'))
      })

      request(app).get('/').expect('["type=ninja","language=javascript"]', done)
    })

    it('should coerce to an array of strings', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error numbers, to test the coercion to strings
        res.set('X-Numbers', [123, 456])
        res.end(JSON.stringify(res.get('X-Numbers')))
      })

      request(app).get('/').expect('X-Numbers', '123, 456').expect(200, '["123","456"]', done)
    })

    it('should not set a charset of one is already set', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('Content-Type', 'text/html; charset=lol')
        res.end()
      })

      request(app).get('/').expect('Content-Type', 'text/html; charset=lol').expect(200, done)
    })

    it('should throw when Content-Type is an array', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('Content-Type', ['text/html'])
        res.end()
      })

      request(app)
        .get('/')
        .expect(500, /TypeError: Content-Type cannot be set to an Array/, done)
    })
  })

  describe('.set(object)', function () {
    it('should set multiple fields', function (done) {
      const app = express()

      app.use(function (req, res) {
        res
          .set({
            'X-Foo': 'bar',
            'X-Bar': 'baz'
          })
          .end()
      })

      request(app).get('/').expect('X-Foo', 'bar').expect('X-Bar', 'baz').end(done)
    })

    it('should coerce to a string', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set({ 'X-Number': 123 })
        res.end(typeof res.get('X-Number'))
      })

      request(app).get('/').expect('X-Number', '123').expect(200, 'string', done)
    })
  })

  describe('.set() edge cases', function () {
    it('should allow empty string header values', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('X-Empty', '').end()
      })

      request(app).get('/').expect('X-Empty', '').end(done)
    })

    it('should treat header field names as case-insensitive', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('content-type', 'text/plain')
        res.end()
      })

      // 6.x: set as given, with no charset added (MIGRATING-6.md)
      request(app).get('/').expect('Content-Type', 'text/plain').end(done)
    })

    it('should overwrite an existing header value', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('X-Test', 'a')
        res.set('X-Test', 'b')
        res.end()
      })

      request(app).get('/').expect('X-Test', 'b').end(done)
    })
  })

  // 6.x (#7145, upstream PRs #7146 and #7283; MIGRATING-6.md)
  describe('Content-Type, set as given', function () {
    function sending(handler) {
      const app = express()
      app.use(handler)
      return request(app).get('/')
    }

    for (const value of ['text/html', 'html', 'application/json', 'text/plain; charset=lol', 'definitely-unknown']) {
      it('should set ' + JSON.stringify(value) + ' as it is', function (done) {
        sending(function (req, res) {
          res.set('Content-Type', value).end()
        })
          .expect('Content-Type', value)
          .expect(200, done)
      })
    }

    it('should set it as given from an object', function (done) {
      sending(function (req, res) {
        res.set({ 'Content-Type': 'json' }).end()
      })
        .expect('Content-Type', 'json')
        .expect(200, done)
    })

    it('should still get a charset from res.send with a string body', function (done) {
      sending(function (req, res) {
        res.set('Content-Type', 'text/plain').send('hey')
      })
        .expect('Content-Type', 'text/plain; charset=utf-8')
        .expect(200, 'hey', done)
    })

    it('should leave res.type() looking the type up and adding a charset', function (done) {
      sending(function (req, res) {
        res.type('html')
        const fromExtension = res.get('Content-Type')
        res.type('text/html')
        const fromType = res.get('Content-Type')
        res.type('foo/bar')
        const unknown = res.get('Content-Type')
        res.removeHeader('Content-Type')
        res.json([fromExtension, fromType, unknown])
      }).expect(200, ['text/html; charset=utf-8', 'text/html; charset=utf-8', 'foo/bar'], done)
    })

    it('should leave res.format() adding a charset, even without res.send', function (done) {
      sending(function (req, res) {
        res.format({
          'text/html': function () {
            res.end('<p>hey</p>')
          }
        })
      })
        .set('Accept', 'text/html')
        .expect('Content-Type', 'text/html; charset=utf-8')
        .expect(200, '<p>hey</p>', done)
    })

    it('should leave res.json() and res.jsonp() adding a charset with no body', function (done) {
      const app = express()
      app.get('/json', function (req, res) {
        res.json(undefined)
      })
      app.get('/jsonp', function (req, res) {
        res.jsonp(undefined)
      })
      request(app)
        .get('/json')
        .expect('Content-Type', 'application/json; charset=utf-8')
        .expect(200, function (err) {
          if (err) return done(err)
          request(app).get('/jsonp').expect('Content-Type', 'application/json; charset=utf-8').expect(200, done)
        })
    })

    // many different types, past any cache of looked-up values
    it('should keep res.type() right past 100 different types', function (done) {
      sending(function (req, res) {
        const wrong = []
        for (let i = 0; i < 150; i++) {
          res.type('text/x-n' + i)
          if (res.get('Content-Type') !== 'text/x-n' + i + '; charset=utf-8') wrong.push(res.get('Content-Type'))
        }
        res.type('html')
        const html = res.get('Content-Type')
        res.removeHeader('Content-Type')
        res.json([wrong, html])
      }).expect(200, [[], 'text/html; charset=utf-8'], done)
    })

    it('should still throw for an array', function (done) {
      const app = express()
      app.use(function (req, res) {
        res.set('Content-Type', ['text/html'])
      })
      app.use(function (err, req, res, next) {
        res.status(500).send(err.code)
      })
      request(app).get('/').expect(500, 'EXPRESS_ERR_CONTENT_TYPE_ARRAY', done)
    })
  })
})
