'use strict'

const express = require('../'),
  request = require('supertest')

describe('res', function () {
  describe('.type(str)', function () {
    it('should set the Content-Type based on a filename', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.type('foo.js').end('const name = "tj";')
      })

      request(app).get('/').expect('Content-Type', 'text/javascript; charset=utf-8').end(done)
    })

    it('should default to application/octet-stream', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.type('rawr').end('const name = "tj";')
      })

      request(app).get('/').expect('Content-Type', 'application/octet-stream', done)
    })

    it('should set the Content-Type with type/subtype', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.type('application/vnd.amazon.ebook').end('const name = "tj";')
      })

      request(app).get('/').expect('Content-Type', 'application/vnd.amazon.ebook', done)
    })

    it('should set the Content-Type with type/subtype and parameters', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.type('text/html; charset=utf-8').end('<p>hello</p>')
      })

      request(app).get('/').expect('Content-Type', 'text/html; charset=utf-8', done)
    })

    describe('edge cases', function () {
      it('should handle empty string gracefully', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.type('').end('test')
        })

        request(app).get('/').expect('Content-Type', 'application/octet-stream').end(done)
      })

      it('should handle file extension with dots', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.type('.json').end('{"test": true}')
        })

        request(app).get('/').expect('Content-Type', 'application/json; charset=utf-8').end(done)
      })

      it('should handle multiple file extensions', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.type('file.tar.gz').end('compressed')
        })

        request(app).get('/').expect('Content-Type', 'application/gzip').end(done)
      })

      it('should handle uppercase extensions', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.type('FILE.JSON').end('{"test": true}')
        })

        request(app).get('/').expect('Content-Type', 'application/json; charset=utf-8').end(done)
      })

      it('should handle extension with special characters', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.type('file@test.json').end('{"test": true}')
        })

        request(app).get('/').expect('Content-Type', 'application/json; charset=utf-8').end(done)
      })
    })
  })

  describe('.contentType(str)', function () {
    it('should set the Content-Type based on a filename', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.contentType('foo.js').end('const name = "tj";')
      })

      request(app).get('/').expect('Content-Type', 'text/javascript; charset=utf-8').end(done)
    })

    it('should set the Content-Type with type/subtype', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.contentType('application/vnd.amazon.ebook').end('const name = "tj";')
      })

      request(app).get('/').expect('Content-Type', 'application/vnd.amazon.ebook', done)
    })

    it('should set the Content-Type with type/subtype and parameters', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.contentType('text/html; charset=utf-8').end('<p>hello</p>')
      })

      request(app).get('/').expect('Content-Type', 'text/html; charset=utf-8', done)
    })

    describe('edge cases', function () {
      it('should handle empty string gracefully', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.contentType('').end('test')
        })

        request(app).get('/').expect('Content-Type', 'application/octet-stream').end(done)
      })
    })
  })
})
