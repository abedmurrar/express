import express from '../'
import request from 'supertest'
import assert from 'node:assert'

describe('req', function () {
  describe('.get(field)', function () {
    it('should return the header field value', function (done) {
      const app = express()

      app.use(function (req, res) {
        assert(req.get('Something-Else') === undefined)
        res.end(req.get('Content-Type'))
      })

      request(app).post('/').set('Content-Type', 'application/json').expect('application/json', done)
    })

    it('should special-case Referer', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.get('Referer'))
      })

      request(app).post('/').set('Referrer', 'http://foobar.com').expect('http://foobar.com', done)
    })

    // 6.x (upstream PR #6993; MIGRATING-6.md)
    it('should prefer Referer over Referrer', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.get('Referer') + ' ' + req.get('Referrer'))
      })

      request(app)
        .post('/')
        .set('Referrer', 'http://foobar.com')
        .set('Referer', 'http://example.com')
        .expect('http://example.com http://example.com', done)
    })

    it('should throw missing header name', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error no name, to test the runtime check
        res.end(req.get())
      })

      request(app)
        .get('/')
        .expect(500, /TypeError: name argument is required to req.get/, done)
    })

    it('should throw for non-string header name', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error a number, to test the runtime check
        res.end(req.get(42))
      })

      request(app)
        .get('/')
        .expect(500, /TypeError: name must be a string to req.get/, done)
    })
  })
})
