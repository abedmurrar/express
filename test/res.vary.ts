import express from '..'
import request from 'supertest'
import * as utils from './support/utils'

describe('res.vary()', function () {
  describe('with no arguments', function () {
    it('should throw error', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error no field, to test the runtime check
        res.vary()
        res.end()
      })

      request(app)
        .get('/')
        .expect(500, /field.*required/, done)
    })
  })

  describe('with an empty array', function () {
    it('should not set Vary', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error an array, which res.vary() takes though its type says a string
        res.vary([])
        res.end()
      })

      request(app).get('/').expect(utils.shouldNotHaveHeader('Vary')).expect(200, done)
    })
  })

  describe('with an array', function () {
    it('should set the values', function (done) {
      const app = express()

      app.use(function (req, res) {
        // @ts-expect-error an array, which res.vary() takes though its type says a string
        res.vary(['Accept', 'Accept-Language', 'Accept-Encoding'])
        res.end()
      })

      request(app).get('/').expect('Vary', 'Accept, Accept-Language, Accept-Encoding').expect(200, done)
    })
  })

  describe('with a string', function () {
    it('should set the value', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.vary('Accept')
        res.end()
      })

      request(app).get('/').expect('Vary', 'Accept').expect(200, done)
    })
  })

  describe('when the value is present', function () {
    it('should not add it again', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.vary('Accept')
        res.vary('Accept-Encoding')
        res.vary('Accept-Encoding')
        res.vary('Accept-Encoding')
        res.vary('Accept')
        res.end()
      })

      request(app).get('/').expect('Vary', 'Accept, Accept-Encoding').expect(200, done)
    })
  })
})
