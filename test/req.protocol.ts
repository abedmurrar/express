import express from '../'
import request from 'supertest'

describe('req', function () {
  describe('.protocol', function () {
    it('should return the protocol string', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.protocol)
      })

      request(app).get('/').expect('http', done)
    })

    describe('when "trust proxy" is enabled', function () {
      it('should respect X-Forwarded-Proto', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.protocol)
        })

        request(app).get('/').set('X-Forwarded-Proto', 'https').expect('https', done)
      })

      it('should trim the first X-Forwarded-Proto value', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end('[' + req.protocol + ']')
        })

        // 6.x: the value the socket's proxy appended, the last one with no
        // X-Forwarded-For (#6541; MIGRATING-6.md)
        request(app).get('/').set('X-Forwarded-Proto', 'http,  https  ').expect('[https]', done)
      })

      it('should default to the socket addr if X-Forwarded-Proto not present', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          ;(req.socket as any).encrypted = true
          res.end(req.protocol)
        })

        request(app).get('/').expect('https', done)
      })

      it('should ignore X-Forwarded-Proto if socket addr not trusted', function (done) {
        const app = express()

        app.set('trust proxy', '10.0.0.1')

        app.use(function (req, res) {
          res.end(req.protocol)
        })

        request(app).get('/').set('X-Forwarded-Proto', 'https').expect('http', done)
      })

      it('should default to http', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.protocol)
        })

        request(app).get('/').expect('http', done)
      })

      // 6.x: a hop count throws (#6541)
      describe('when trusting the proxy by address', function () {
        it('should respect X-Forwarded-Proto', function (done) {
          const app = express()

          app.set('trust proxy', 'loopback')

          app.use(function (req, res) {
            res.end(req.protocol)
          })

          request(app).get('/').set('X-Forwarded-Proto', 'https').expect('https', done)
        })
      })
    })

    describe('when "trust proxy" is disabled', function () {
      it('should ignore X-Forwarded-Proto', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.end(req.protocol)
        })

        request(app).get('/').set('X-Forwarded-Proto', 'https').expect('http', done)
      })
    })
  })
})
