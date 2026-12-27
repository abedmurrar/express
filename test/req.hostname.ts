import express from '../'
import request from 'supertest'

describe('req', function () {
  describe('.hostname', function () {
    it('should return the Host when present', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.hostname)
      })

      request(app).post('/').set('Host', 'example.com').expect('example.com', done)
    })

    it('should strip port number', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.hostname)
      })

      request(app).post('/').set('Host', 'example.com:3000').expect('example.com', done)
    })

    it('should return undefined otherwise', function (done) {
      const app = express()

      app.use(function (req, res) {
        req.headers.host = null
        res.end(String(req.hostname))
      })

      request(app).post('/').expect('undefined', done)
    })

    it('should work with IPv6 Host', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.hostname)
      })

      request(app).post('/').set('Host', '[::1]').expect('[::1]', done)
    })

    it('should work with IPv6 Host and port', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.hostname)
      })

      request(app).post('/').set('Host', '[::1]:3000').expect('[::1]', done)
    })

    it('should work with an IPv6 Host ending in "::" and a port', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.end(req.hostname)
      })

      request(app).post('/').set('Host', '[::]:3000').expect('[::]', done)
    })

    describe('when "trust proxy" is enabled', function () {
      it('should respect X-Forwarded-Host', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.hostname)
        })

        request(app)
          .get('/')
          .set('Host', 'localhost')
          .set('X-Forwarded-Host', 'example.com:3000')
          .expect('example.com', done)
      })

      it('should ignore X-Forwarded-Host if socket addr not trusted', function (done) {
        const app = express()

        app.set('trust proxy', '10.0.0.1')

        app.use(function (req, res) {
          res.end(req.hostname)
        })

        request(app).get('/').set('Host', 'localhost').set('X-Forwarded-Host', 'example.com').expect('localhost', done)
      })

      it('should default to Host', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.use(function (req, res) {
          res.end(req.hostname)
        })

        request(app).get('/').set('Host', 'example.com').expect('example.com', done)
      })

      describe('when multiple X-Forwarded-Host', function () {
        it('should use the first value', function (done) {
          const app = express()

          app.enable('trust proxy')

          app.use(function (req, res) {
            res.send(req.hostname)
          })

          request(app)
            .get('/')
            .set('Host', 'localhost')
            .set('X-Forwarded-Host', 'example.com, foobar.com')
            .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: two trusted proxies, so the first of two values (MIGRATING-6.md)
            .expect(200, 'example.com', done)
        })

        it('should use the value of the one trusted proxy after a one-letter host', function (done) {
          const app = express()

          app.enable('trust proxy')

          app.use(function (req, res) {
            res.send(req.hostname)
          })

          request(app)
            .get('/')
            .set('Host', 'localhost')
            .set('X-Forwarded-Host', 'a,foobar.com') // 6.x: the outermost trusted proxy's value (MIGRATING-6.md)
            .set('X-Forwarded-For', '1.2.3.4')
            .expect(200, 'foobar.com', done)
        })

        it('should remove OWS around comma', function (done) {
          const app = express()

          app.enable('trust proxy')

          app.use(function (req, res) {
            res.send(req.hostname)
          })

          request(app)
            .get('/')
            .set('Host', 'localhost')
            .set('X-Forwarded-Host', 'example.com , foobar.com')
            .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: two trusted proxies, so the first of two values (MIGRATING-6.md)
            .expect(200, 'example.com', done)
        })

        it('should strip port number', function (done) {
          const app = express()

          app.enable('trust proxy')

          app.use(function (req, res) {
            res.send(req.hostname)
          })

          request(app)
            .get('/')
            .set('Host', 'localhost')
            .set('X-Forwarded-Host', 'example.com:8080 , foobar.com:8888')
            .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: two trusted proxies, so the first of two values (MIGRATING-6.md)
            .expect(200, 'example.com', done)
        })
      })
    })

    describe('when "trust proxy" is disabled', function () {
      it('should ignore X-Forwarded-Host', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.end(req.hostname)
        })

        request(app).get('/').set('Host', 'localhost').set('X-Forwarded-Host', 'evil').expect('localhost', done)
      })
    })
  })
})
