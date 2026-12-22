'use strict'

const assert = require('node:assert')
const express = require('../'),
  request = require('supertest')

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

function createApp(setting) {
  const app = express()

  if (setting !== undefined) {
    app.set('query parser', setting)
  }

  app.use(function (req, res) {
    res.send(req.query)
  })

  return app
}
