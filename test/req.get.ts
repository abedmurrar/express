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

    // Not in Express 5.3.0, which gave Object.prototype's (upstream issue 7658)
    it('should return undefined for a missing header named after an Object.prototype property', function (done) {
      const app = express()

      app.use(function (req, res) {
        const names = ['constructor', 'Constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']
        res.json(
          names.map(function (name) {
            return req.get(name) === undefined
          })
        )
      })

      request(app).get('/').expect(200, [true, true, true, true, true, true], done)
    })

    it('should return a header named after an Object.prototype property when it is sent', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json([req.get('constructor'), req.get('ToString')])
      })

      request(app).get('/').set('Constructor', 'yes').set('toString', 'also').expect(200, ['yes', 'also'], done)
    })

    it('should return set-cookie as an array', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.get('Set-Cookie'))
      })

      request(app).get('/').set('Set-Cookie', ['a=1', 'b=2']).expect(200, ['a=1', 'b=2'], done)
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
