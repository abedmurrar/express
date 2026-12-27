import assert from 'node:assert'
import express from '../'
import request from 'supertest'

describe('req', function () {
  describe('.query', function () {
    it('should default to {}', function (done) {
      const app = createApp()

      request(app).get('/').expect(200, '{}', done)
    })

    it('should default to parse simple keys', function (done) {
      const app = createApp()

      request(app).get('/?user[name]=tj').expect(200, '{"user[name]":"tj"}', done)
    })

    describe('when "query parser" is extended', function () {
      it('should parse complex keys', function (done) {
        const app = createApp('extended')

        request(app)
          .get('/?foo[0][bar]=baz&foo[0][fizz]=buzz&foo[]=done!')
          .expect(200, '{"foo":[{"bar":"baz","fizz":"buzz"},"done!"]}', done)
      })

      it('should parse parameters with dots', function (done) {
        const app = createApp('extended')

        request(app).get('/?user.name=tj').expect(200, '{"user.name":"tj"}', done)
      })

      // 6.x: qs's arrayLimit is 1000 (Express 5 used qs's 20), #7147
      describe('with a key repeated more than 20 times', function () {
        function repeated(key, n) {
          return Array.from({ length: n }, function (_, i) {
            return key + '=' + (i + 1)
          })
        }

        // from upstream PR #7151 by wwenrr
        it('should parse repeated keys over 20 values as an array', function (done) {
          const app = createApp('extended')

          request(app)
            .get('/?' + repeated('tenancyIds', 21).join('&'))
            .expect(
              200,
              '{"tenancyIds":["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21"]}',
              done
            )
        })

        it('should keep 1000 values of one key as an array', function (done) {
          const app = createApp('extended')
          const values = repeated('a', 1000)

          request(app)
            .get('/?' + values.join('&'))
            .expect(200, JSON.stringify({ a: values.map((p) => p.slice(2)) }), done)
        })

        it('should keep the a[]= form an array past 20 values', function (done) {
          const app = createApp('extended')

          request(app)
            .get('/?' + repeated('a[]', 25).join('&') + '&b[]=x')
            .expect(200, JSON.stringify({ a: repeated('', 25).map((p) => p.slice(1)), b: ['x'] }), done)
        })

        it('should give an array for an index below 1000, compacted as qs does', function (done) {
          const app = createApp('extended')

          request(app).get('/?a[25]=x&a[3]=y&b[999]=z').expect(200, '{"a":["y","x"],"b":["z"]}', done)
        })

        it('should give an object for an index of 1000 or more', function (done) {
          const app = createApp('extended')

          request(app).get('/?a[1000]=x').expect(200, '{"a":{"1000":"x"}}', done)
        })
      })

      it('should drop a parameter with an empty name, as qs does', function (done) {
        const app = createApp('extended')

        request(app).get('/?=1&a=2&=3&b=4').expect(200, '{"a":"2","b":"4"}', done)
      })
    })

    describe('when "query parser" is simple', function () {
      it('should not parse complex keys', function (done) {
        const app = createApp('simple')

        request(app).get('/?user%5Bname%5D=tj').expect(200, '{"user[name]":"tj"}', done)
      })
    })

    describe('when "query parser" is a function', function () {
      it('should parse using function', function (done) {
        const app = createApp(function (str) {
          return { length: (str || '').length }
        })

        request(app).get('/?user%5Bname%5D=tj').expect(200, '{"length":17}', done)
      })
    })

    describe('when "query parser" disabled', function () {
      it('should not parse query', function (done) {
        const app = createApp(false)

        request(app).get('/?user%5Bname%5D=tj').expect(200, '{}', done)
      })
    })

    describe('when "query parser" enabled', function () {
      it('should not parse complex keys', function (done) {
        const app = createApp(true)

        request(app).get('/?user%5Bname%5D=tj').expect(200, '{"user[name]":"tj"}', done)
      })
    })

    describe('when "query parser" an unknown value', function () {
      it('should throw', function () {
        assert.throws(createApp.bind(null, 'bogus'), /unknown value.*query parser/)
      })
    })

    // 6.x: a 400 where the built-in parsers dropped every part after the
    // first 1,000 (#5878; MIGRATING-6.md)
    // 6.x: kept for the request (upstream PR #7517 by Abdel-Monaam-Aouini)
    describe('when read more than once', function () {
      function counting() {
        const parser = function (str) {
          parser.calls++
          return { str: str }
        }
        parser.calls = 0
        return parser
      }

      it('should parse once per request', function (done) {
        const app = express()
        const parser = counting()
        app.set('query parser', parser)

        app.use(function (req, res) {
          const first = req.query
          res.send(String(first === req.query) + ' ' + parser.calls)
        })

        request(app).get('/?a=1').expect(200, 'true 1', done)
      })

      for (const setting of ['simple', 'extended', false]) {
        it('should keep a change to it for later reads (' + setting + ')', function (done) {
          const app = express()
          app.set('query parser', setting)

          app.use(function (req, res, next) {
            req.query.added = 'yes'
            delete req.query.a
            next()
          })

          app.use(function (req, res) {
            res.json([req.query.added, req.query.a])
          })

          request(app).get('/?a=1').expect(200, ['yes', null], done)
        })
      }

      it('should not share between requests', function (done) {
        const app = createApp()

        request(app)
          .get('/?a=1')
          .expect(200, '{"a":"1"}', function (err) {
            if (err) return done(err)
            request(app).get('/?a=2').expect(200, '{"a":"2"}', done)
          })
      })

      it('should parse again when the query in req.url changes', function (done) {
        const app = express()

        app.use(function (req, res, next) {
          req.query.stale = 'yes'
          req.url = '/?b=2'
          next()
        })

        app.use(function (req, res) {
          res.send(req.query)
        })

        request(app).get('/?a=1').expect(200, '{"b":"2"}', done)
      })

      it('should keep the object when only the path in req.url changes', function (done) {
        const app = express()

        app.use(function (req, res, next) {
          req.query.kept = 'yes'
          req.url = '/other?a=1'
          next()
        })

        app.use(function (req, res) {
          res.send(req.query)
        })

        request(app).get('/?a=1').expect(200, '{"a":"1","kept":"yes"}', done)
      })

      it('should keep the object in a mounted sub-app with the same parser', function (done) {
        const app = express()
        const sub = express()

        app.use(function (req, res, next) {
          req.query.fromParent = 'yes'
          next()
        })

        sub.get('/', function (req, res) {
          res.send(req.query)
        })

        app.use('/blog', sub)

        request(app).get('/blog?a=1').expect(200, '{"a":"1","fromParent":"yes"}', done)
      })

      it('should parse again in a sub-app with its own parser', function (done) {
        const app = express()
        const sub = express()
        sub.set('query parser', 'extended')

        app.use(function (req, res, next) {
          req.query.fromParent = 'yes'
          next()
        })

        sub.get('/', function (req, res) {
          res.send(req.query)
        })

        app.use('/blog', sub)

        request(app).get('/blog?a[b]=1').expect(200, '{"a":{"b":"1"}}', done)
      })

      it('should parse again when the "query parser" setting changes', function (done) {
        const app = express()

        app.use(function (req, res) {
          const simple = req.query
          req.app.set('query parser', 'extended')
          res.send({ simple: simple, extended: req.query })
        })

        request(app).get('/?a[b]=1').expect(200, '{"simple":{"a[b]":"1"},"extended":{"a":{"b":"1"}}}', done)
      })

      it('should be empty again when the "query parser" setting is turned off', function (done) {
        const app = express()

        app.use(function (req, res) {
          const simple = req.query
          req.app.set('query parser', false)
          res.send({ simple: simple, off: req.query })
        })

        request(app).get('/?a=1').expect(200, '{"simple":{"a":"1"},"off":{}}', done)
      })

      it('should not keep anything from a parser that throws', function (done) {
        const app = express()
        let calls = 0
        app.set('query parser', function () {
          calls++
          throw new Error('boom ' + calls)
        })

        app.use(function (req, res) {
          const messages = []
          for (let i = 0; i < 2; i++) {
            try {
              req.query
            } catch (err) {
              messages.push(err.message)
            }
          }
          res.json(messages)
        })

        request(app).get('/?a=1').expect(200, ['boom 1', 'boom 2'], done)
      })
    })

    describe('with more than 1000 parameters', function () {
      // n "&"-separated parts: k0=0&k1=1&...
      function parts(n) {
        return Array.from({ length: n }, (_, i) => 'k' + i + '=' + i).join('&')
      }

      // n one-letter parts, short enough for Node's 16 KB header limit
      function short(n) {
        return Array(n).fill('a').join('&')
      }

      function erroring(setting) {
        const app = createApp(setting)
        app.use(function (err, req, res, next) {
          res.status(err.status).json({ code: err.code, message: err.message, expose: err.expose })
        })
        return app
      }

      const TOO_MANY = {
        code: 'EXPRESS_ERR_QUERY_TOO_MANY_PARAMETERS',
        message: 'too many parameters in the query string: more than 1000',
        expose: true
      }

      for (const setting of [undefined, 'simple', true, 'extended']) {
        const name = setting === undefined ? 'the default parser' : 'query parser ' + JSON.stringify(setting)

        it('should answer 400 with ' + name, function (done) {
          request(erroring(setting))
            .get('/?' + parts(1001))
            .expect(400, TOO_MANY, done)
        })

        it('should parse 1000 parameters with ' + name, function (done) {
          request(createApp(setting))
            .get('/?' + parts(1000))
            .expect(200)
            .expect(function (res) {
              assert.strictEqual(Object.keys(res.body).length, 1000)
              assert.strictEqual(res.body.k999, '999')
            })
            .end(done)
        })
      }

      it('should count empty parts, as the parsers do', function (done) {
        request(erroring('extended'))
          .get('/?' + '&'.repeat(1000))
          .expect(400, TOO_MANY, done)
      })

      it('should count a long query string with few parameters as it is', function (done) {
        request(createApp('extended'))
          .get('/?a=' + 'x'.repeat(5000) + '&b=1')
          .expect(200, { a: 'x'.repeat(5000), b: '1' }, done)
      })

      it('should give a custom parser the whole string', function (done) {
        request(
          createApp(function (str) {
            return { parts: str.split('&').length }
          })
        )
          .get('/?' + short(2000))
          .expect(200, { parts: 2000 }, done)
      })

      it('should not apply with parsing disabled', function (done) {
        request(createApp(false))
          .get('/?' + short(2000))
          .expect(200, {}, done)
      })

      it('should only answer 400 when req.query is read', function (done) {
        const app = express()
        app.use(function (req, res) {
          res.send('not read')
        })
        request(app)
          .get('/?' + short(2000))
          .expect(200, 'not read', done)
      })

      it('should be a BadRequestError that is not logged', function (done) {
        const app = createApp('extended')
        app.set('env', 'production')
        const log = console.error
        const seen = []
        console.error = function (err) {
          seen.push(err)
        }
        request(app)
          .get('/?' + parts(1001))
          .expect(400, /Bad Request/)
          .end(function (err) {
            setImmediate(function () {
              console.error = log
              if (err) return done(err)
              assert.deepStrictEqual(seen, [])
              done()
            })
          })
      })
    })
  })
})

function createApp(setting?) {
  const app = express()

  if (setting !== undefined) {
    app.set('query parser', setting)
  }

  app.use(function (req, res) {
    res.send(req.query)
  })

  return app
}
