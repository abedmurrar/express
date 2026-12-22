'use strict'

// Not from upstream (PR #7554 has no test that the header is gone).
// MIGRATING-6.md, "X-Powered-By is no longer sent".

const assert = require('node:assert')
const express = require('../'),
  request = require('supertest')

describe('app', function () {
  describe('X-Powered-By', function () {
    it('should not be sent', function (done) {
      const app = express()

      app.get('/', function (req, res) {
        res.send('ok')
      })

      request(app).get('/').expect(200, 'ok').expect(shouldNotHaveHeader('X-Powered-By')).end(done)
    })

    it('should not be sent on the 404 page or an error page', function (done) {
      const app = express()

      app.get('/fail', function () {
        throw new Error('boom')
      })

      request(app)
        .get('/missing')
        .expect(404)
        .expect(shouldNotHaveHeader('X-Powered-By'))
        .end(function (err) {
          if (err) return done(err)
          request(app).get('/fail').expect(500).expect(shouldNotHaveHeader('X-Powered-By')).end(done)
        })
    })

    it('should not be sent when the old setting is enabled', function (done) {
      const app = express()

      app.enable('x-powered-by')
      app.get('/', function (req, res) {
        res.send('ok')
      })

      request(app).get('/').expect(200).expect(shouldNotHaveHeader('X-Powered-By')).end(done)
    })

    it('should not be sent by a mounted app', function (done) {
      const app = express()
      const sub = express()

      sub.get('/', function (req, res) {
        res.send('sub')
      })
      app.use('/sub', sub)

      request(app).get('/sub').expect(200, 'sub').expect(shouldNotHaveHeader('X-Powered-By')).end(done)
    })

    it('should not be a setting', function () {
      const app = express()

      assert.strictEqual(app.get('x-powered-by'), undefined)
      assert.ok(!Object.hasOwn(app.settings, 'x-powered-by'))
      assert.ok(!Object.hasOwn(app.locals.settings, 'x-powered-by'))
    })

    it('should be sent when a middleware sets it', function (done) {
      const app = express()

      app.use(function (req, res, next) {
        res.set('X-Powered-By', 'Express')
        next()
      })
      app.get('/', function (req, res) {
        res.send('ok')
      })

      request(app).get('/').expect('X-Powered-By', 'Express').expect(200, 'ok', done)
    })
  })
})

function shouldNotHaveHeader(header) {
  return function (res) {
    assert.ok(!(header.toLowerCase() in res.headers), 'should not have header ' + header)
  }
}
