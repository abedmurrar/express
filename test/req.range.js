'use strict'

const express = require('..')
const request = require('supertest')

describe('req', function () {
  describe('.range(size)', function () {
    it('should return parsed ranges', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(120))
      })

      request(app)
        .get('/')
        .set('Range', 'bytes=0-50,51-100')
        .expect(200, '[{"start":0,"end":50},{"start":51,"end":100}]', done)
    })

    it('should cap to the given size', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(75))
      })

      request(app).get('/').set('Range', 'bytes=0-100').expect(200, '[{"start":0,"end":74}]', done)
    })

    it('should cap to the given size when open-ended', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(75))
      })

      request(app).get('/').set('Range', 'bytes=0-').expect(200, '[{"start":0,"end":74}]', done)
    })

    it('should have a .type', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(120).type)
      })

      request(app).get('/').set('Range', 'bytes=0-100').expect(200, '"bytes"', done)
    })

    it('should accept any type', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(120).type)
      })

      request(app).get('/').set('Range', 'users=0-2').expect(200, '"users"', done)
    })

    it('should return undefined if no range', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.send(String(req.range(120)))
      })

      request(app).get('/').expect(200, 'undefined', done)
    })

    it('should return -1 if range is unsatisfiable', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(120))
      })

      request(app).get('/').set('Range', 'bytes=200-300').expect(200, '-1', done)
    })

    it('should return -2 if range is syntactically invalid', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(req.range(120))
      })

      request(app).get('/').set('Range', 'bytes 0-2').expect(200, '-2', done)
    })

    // range-parser 1.3.0 and later: a position must be all digits, and every
    // range needs its dash. 1.2.1's parseInt read these as ranges (1-2, 0-1,
    // 0-20, and 0-1 plus 5-), which is why the dependency range starts at 1.3.0
    for (const range of ['bytes=1a-2', 'bytes=0-1x', 'bytes=0x10-20', 'bytes=0-1,5']) {
      it('should return -2 if a range is malformed: ' + range, function (done) {
        const app = express()

        app.use(function (req, res) {
          res.json(req.range(120))
        })

        request(app).get('/').set('Range', range).expect(200, '-2', done)
      })
    }
  })

  describe('.range(size, options)', function () {
    describe('with "combine: true" option', function () {
      it('should return combined ranges', function (done) {
        const app = express()

        app.use(function (req, res) {
          res.json(
            req.range(120, {
              combine: true
            })
          )
        })

        request(app).get('/').set('Range', 'bytes=0-50,51-100').expect(200, '[{"start":0,"end":100}]', done)
      })
    })

    it('should return -1 if range is unsatisfiable with options', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(
          req.range(120, {
            combine: true
          })
        )
      })

      request(app).get('/').set('Range', 'bytes=200-300').expect(200, '-1', done)
    })

    it('should return -2 if range is syntactically invalid with options', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.json(
          req.range(120, {
            combine: true
          })
        )
      })

      request(app).get('/').set('Range', 'bytes 0-2').expect(200, '-2', done)
    })
  })
})
