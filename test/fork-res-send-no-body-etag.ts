// Not from upstream. Edge cases for the fork's fix to res.send generating an
// ETag for a 204, 205 or 304, whose body it drops: no ETag is generated for
// them, and an ETag the app set is kept. The bug test itself is in
// test/regressions/response.js.

import assert from 'node:assert'
import express from '..'
import request from 'supertest'
import * as utils from './support/utils'
import { wetag } from '../lib/utils'

describe('res.send with a 204, 205 or 304 (fork)', function () {
  it('sends no ETag for a 205, which keeps its Content-Length: 0 on a conditional GET', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.sendStatus(205)
    })
    request(app)
      .get('/')
      .set('If-None-Match', wetag('Reset Content'))
      .expect(utils.shouldNotHaveHeader('ETag'))
      .expect('Content-Length', '0')
      .expect(205, done)
  })

  it('sends no ETag for a 304 the app set', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.sendStatus(304)
    })
    request(app).get('/').expect(utils.shouldNotHaveHeader('ETag')).expect(304, done)
  })

  it('sends no ETag for a body sent with a 204', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.status(204).send('dropped')
    })
    request(app).get('/').expect(utils.shouldNotHaveHeader('ETag')).expect(204, '', done)
  })

  it("doesn't call a custom etag function for them", function (done) {
    const app = express()
    let calls = 0
    app.set('etag', function () {
      calls++
      return '"custom"'
    })
    app.get('/:status', function (req, res) {
      res.sendStatus(Number(req.params.status))
    })
    request(app)
      .get('/204')
      .expect(204, function (err) {
        if (err) return done(err)
        request(app)
          .get('/200')
          .expect('ETag', '"custom"')
          .expect(200, function (err) {
            if (err) return done(err)
            assert.strictEqual(calls, 1)
            done()
          })
      })
  })

  it('keeps an ETag the app set', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.set('ETag', '"set"').sendStatus(204)
    })
    request(app).get('/').expect('ETag', '"set"').expect(204, done)
  })

  it('still turns a 200 into a 304 on a matching conditional GET', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.send('hello')
    })
    request(app).get('/').set('If-None-Match', wetag('hello')).expect(304, done)
  })
})
