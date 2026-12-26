import express from '../'
import request from 'supertest'
import { shouldSkipQuery } from './support/utils'

describe('req', function () {
  describe('.fresh', function () {
    it('should return true when the resource is not modified', function (done) {
      const app = express()
      const etag = '"12345"'

      app.use(function (req, res) {
        res.set('ETag', etag)
        res.send(req.fresh)
      })

      request(app).get('/').set('If-None-Match', etag).expect(304, done)
    })

    it('should treat a tab in If-None-Match as whitespace', function (done) {
      // RFC 9110 section 5.6.3: a tab is optional whitespace, as a space is
      const app = express()

      app.use(function (req, res) {
        res.set('ETag', '"12345"')
        res.send(req.fresh)
      })

      request(app).get('/').set('If-None-Match', '"abc",\t"12345"').expect(304, done)
    })

    it('should keep a tab inside an ETag as part of it', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('ETag', '"12345"')
        res.send(req.fresh)
      })

      request(app).get('/').set('If-None-Match', '"123\t45"').expect(200, 'false', done)
    })

    it('should return false when the resource is modified', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.set('ETag', '"123"')
        res.send(req.fresh)
      })

      request(app).get('/').set('If-None-Match', '"12345"').expect(200, 'false', done)
    })

    it('should return false without response headers', function (done) {
      const app = express()

      app.disable('x-powered-by')
      app.use(function (req, res) {
        res.send(req.fresh)
      })

      request(app).get('/').expect(200, 'false', done)
    })

    it('should return true for a QUERY request with a body when the resource is not modified', function (done) {
      if (shouldSkipQuery(process.versions.node)) {
        this.skip()
      }
      const app = express()
      const etag = '"12345"'

      app.use(function (req, res) {
        res.set('ETag', etag)
        res.send(req.fresh)
      })

      request(app)
        .query('/')
        .set('If-None-Match', etag)
        .send({ ids: ['a', 'b'] })
        .expect(304, done)
    })

    it('should return false for a QUERY request with a body when the resource is modified', function (done) {
      if (shouldSkipQuery(process.versions.node)) {
        this.skip()
      }
      const app = express()

      app.use(function (req, res) {
        res.set('ETag', '"123"')
        res.send(req.fresh)
      })

      request(app)
        .query('/')
        .set('If-None-Match', '"12345"')
        .send({ ids: ['a', 'b'] })
        .expect(200, 'false', done)
    })

    // from upstream PR 7650 by hvboq
    it('should return false when "If-Modified-Since" is older than "Last-Modified"', function (done) {
      const app = express()
      const now = Date.now()

      app.disable('x-powered-by')
      app.use(function (req, res) {
        res.set('Last-Modified', new Date(now).toUTCString())
        res.send(req.fresh)
      })

      request(app)
        .get('/')
        .set('If-Modified-Since', new Date(now - 1000).toUTCString())
        .expect(200, 'false', done)
    })

    it('should ignore "If-Modified-Since" when "If-None-Match" is present', function (done) {
      const app = express()
      const etag = '"FooBar"'
      const now = Date.now()

      app.disable('x-powered-by')
      app.use(function (req, res) {
        res.set('Etag', etag)
        res.set('Last-Modified', new Date(now).toUTCString())
        res.send(req.fresh)
      })

      request(app)
        .get('/')
        .set('If-Modified-Since', new Date(now - 1000).toUTCString())
        .set('If-None-Match', etag)
        .expect(304, done)
    })
  })
})
