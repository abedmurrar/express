'use strict'

const express = require('../'),
  request = require('supertest')

describe('req', function () {
  describe('.secure', function () {
    describe('when X-Forwarded-Proto is missing', function () {
      it('should return false when http', function (done) {
        const app = express()

        app.get('/', function (req, res) {
          res.send(req.secure ? 'yes' : 'no')
        })

        request(app).get('/').expect('no', done)
      })
    })
  })

  describe('.secure', function () {
    describe('when X-Forwarded-Proto is present', function () {
      it('should return false when http', function (done) {
        const app = express()

        app.get('/', function (req, res) {
          res.send(req.secure ? 'yes' : 'no')
        })

        request(app).get('/').set('X-Forwarded-Proto', 'https').expect('no', done)
      })

      it('should return true when "trust proxy" is enabled', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.get('/', function (req, res) {
          res.send(req.secure ? 'yes' : 'no')
        })

        request(app).get('/').set('X-Forwarded-Proto', 'https').expect('yes', done)
      })

      it('should return false when initial proxy is http', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.get('/', function (req, res) {
          res.send(req.secure ? 'yes' : 'no')
        })

        request(app)
          .get('/')
          .set('X-Forwarded-Proto', 'http, https')
          .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: two trusted proxies, so the first of two values (MIGRATING-6.md)
          .expect('no', done)
      })

      it('should return true when initial proxy is https', function (done) {
        const app = express()

        app.enable('trust proxy')

        app.get('/', function (req, res) {
          res.send(req.secure ? 'yes' : 'no')
        })

        request(app)
          .get('/')
          .set('X-Forwarded-Proto', 'https, http')
          .set('X-Forwarded-For', '1.2.3.4, 10.0.0.1') // 6.x: two trusted proxies, so the first of two values (MIGRATING-6.md)
          .expect('yes', done)
      })

      // 6.x: a hop count throws (#6541)
      describe('when "trust proxy" trusts the proxy by address', function () {
        it('should respect X-Forwarded-Proto', function (done) {
          const app = express()

          app.set('trust proxy', 'loopback')

          app.get('/', function (req, res) {
            res.send(req.secure ? 'yes' : 'no')
          })

          request(app).get('/').set('X-Forwarded-Proto', 'https').expect('yes', done)
        })
      })
    })
  })
})
