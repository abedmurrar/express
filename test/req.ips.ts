import express from '../'
import request from 'supertest'

describe('req', function () {
  describe('.ips', function () {
    describe('when X-Forwarded-For is present', function () {
      describe('when "trust proxy" is enabled', function () {
        it('should return an array of the specified addresses', function (done) {
          const app = express()

          app.enable('trust proxy')

          app.use(function (req, res, next) {
            res.send(req.ips)
          })

          request(app).get('/').set('X-Forwarded-For', 'client, p1, p2').expect('["client","p1","p2"]', done)
        })

        it('should stop at first untrusted', function (done) {
          const app = express()

          app.set('trust proxy', 'loopback, 10.0.0.2')

          app.use(function (req, res, next) {
            res.send(req.ips)
          })

          request(app)
            .get('/')
            .set('X-Forwarded-For', '10.0.0.9, 10.0.0.1, 10.0.0.2')
            .expect('["10.0.0.1","10.0.0.2"]', done)
        })

        it('should trim tabs around each address', function (done) {
          // RFC 9110 section 5.6.3: a tab is optional whitespace, as a space
          // is; Express 5.3.0 (forwarded 0.2.0) kept the tabs in the addresses
          const app = express()

          app.enable('trust proxy')

          app.use(function (req, res, next) {
            res.send(req.ips)
          })

          request(app).get('/').set('X-Forwarded-For', 'client\t,\tp1\t,\tp2').expect('["client","p1","p2"]', done)
        })
      })

      describe('when "trust proxy" is disabled', function () {
        it('should return an empty array', function (done) {
          const app = express()

          app.use(function (req, res, next) {
            res.send(req.ips)
          })

          request(app).get('/').set('X-Forwarded-For', 'client, p1, p2').expect('[]', done)
        })
      })
    })

    describe('when X-Forwarded-For is not present', function () {
      it('should return []', function (done) {
        const app = express()

        app.use(function (req, res, next) {
          res.send(req.ips)
        })

        request(app).get('/').expect('[]', done)
      })
    })
  })
})
