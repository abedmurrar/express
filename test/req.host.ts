import express from '../'
import request from 'supertest'

describe('req', function () {
  describe('.host', function () {
    it('should return the Host when present', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.host)
      })

      request(app).post('/').set('Host', 'example.com').expect('example.com', done)
    })

    it('should include port number', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.host)
      })

      request(app).post('/').set('Host', 'example.com:3000').expect(200, 'example.com:3000', done)
    })

    it('should return undefined otherwise', function (done) {
      const app = express()

      app.use(function (req, res) {
        req.headers.host = null
        res.end(String(req.host))
      })

      request(app).post('/').expect('undefined', done)
    })

    it('should work with IPv6 Host', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.host)
      })

      request(app).post('/').set('Host', '[::1]').expect('[::1]', done)
    })

    it('should work with IPv6 Host and port', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.host)
      })

      request(app).post('/').set('Host', '[::1]:3000').expect(200, '[::1]:3000', done)
    })

    describe('when "trust proxy" is enabled', function () {
      it('should respect X-Forwarded-Host', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app)
          .get('/')
          .set('Host', 'localhost')
          .set('X-Forwarded-Host', 'example.com')
          .expect('example.com', done)
      })

      it('should ignore X-Forwarded-Host if socket addr not trusted', function (done) {
        const app = express()

        app.set('trust proxy', '10.0.0.1')

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app).get('/').set('Host', 'localhost').set('X-Forwarded-Host', 'example.com').expect('localhost', done)
      })

      it('should default to Host', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app).get('/').set('Host', 'example.com').expect('example.com', done)
      })

      // 6.x: a hop count throws (#6541)
      describe('when trusting the proxy by address', function () {
        it('should respect X-Forwarded-Host', function (done) {
          const app = express()

          app.set('trust proxy', 'loopback')

          app.use(function (req, res) {
            res.end(req.host)
          })

          request(app)
            .get('/')
            .set('Host', 'localhost')
            .set('X-Forwarded-Host', 'example.com')
            .expect('example.com', done)
        })
      })

      it('should use first value when X-Forwarded-Host has comma', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app)
          .get('/')
          .set('Host', 'localhost')
          .set('X-Forwarded-Host', 'example.com, foobar.com')
          .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: two trusted proxies, so the first of two values (MIGRATING-6.md)
          .expect('example.com', done)
      })

      it('should use the first of several X-Forwarded-Host values with its port, without trailing spaces', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app)
          .get('/')
          .set('Host', 'localhost')
          .set('X-Forwarded-Host', 'example.com:8080 , foobar.com:8888')
          .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: as above
          .expect(200, 'example.com:8080', done)
      })
    })

    describe('when "trust proxy" is disabled', function () {
      it('should ignore X-Forwarded-Host', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app).get('/').set('Host', 'localhost').set('X-Forwarded-Host', 'evil').expect('localhost', done)
      })

      it('should ignore comma-separated X-Forwarded-Host', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.end(req.host)
        })

        request(app)
          .get('/')
          .set('Host', 'localhost')
          .set('X-Forwarded-Host', 'example.com, foobar.com')
          .expect('localhost', done)
      })
    })
  })
})
