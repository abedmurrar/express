// Not from upstream. res.sendFile's `etag` option: the app's "etag" setting
// is the default, and a per-call `etag` wins (src/response.ts, sendFile).
// The bug test itself is in test/regressions/response.js.

import assert from 'node:assert'
import path from 'node:path'
import express from '..'
import request from 'supertest'
import * as utils from './support/utils'

const FILE = path.join(__dirname, 'fixtures', 'name.txt')
const ETAG = /^W\/"[^"]+"$/

function appSending(options, appEtag?) {
  const app = express()
  if (appEtag !== undefined) app.set('etag', appEtag)
  app.get('/', function (req, res) {
    res.sendFile(FILE, options)
  })
  return app
}

describe('res.sendFile etag option (fork)', function () {
  it('leaves the ETag out with etag: false when the app setting is on', function (done) {
    request(appSending({ etag: false }))
      .get('/')
      .expect(utils.shouldNotHaveHeader('ETag'))
      .expect(200, 'tobi', done)
  })

  it('sends an ETag with etag: true when the app setting is off', function (done) {
    request(appSending({ etag: true }, false))
      .get('/')
      .expect('ETag', ETAG)
      .expect(200, 'tobi', done)
  })

  it('answers 304 to a matching If-None-Match with etag: true when the app setting is off', function (done) {
    const app = appSending({ etag: true }, false)
    request(app)
      .get('/')
      .expect(200)
      .end(function (err, res) {
        if (err) return done(err)
        request(app).get('/').set('If-None-Match', res.headers.etag).expect(304, done)
      })
  })

  ;[undefined, null].forEach(function (value) {
    it('follows the app setting when etag is ' + value, function (done) {
      request(appSending({ etag: value }, false))
        .get('/')
        .expect(utils.shouldNotHaveHeader('ETag'))
        .expect(200, function (err) {
          if (err) return done(err)
          request(appSending({ etag: value }))
            .get('/')
            .expect('ETag', ETAG)
            .expect(200, done)
        })
    })
  })

  it('follows the app setting with no options, or a callback in their place', function (done) {
    const app = express()
    app.disable('etag')
    app.get('/none', function (req, res) {
      res.sendFile(FILE)
    })
    app.get('/cb', function (req, res, next) {
      res.sendFile(FILE, function (err) {
        if (err) next(err)
      })
    })
    request(app)
      .get('/none')
      .expect(utils.shouldNotHaveHeader('ETag'))
      .expect(200, function (err) {
        if (err) return done(err)
        request(app).get('/cb').expect(utils.shouldNotHaveHeader('ETag')).expect(200, done)
      })
  })

  it('does not change the options object', function (done) {
    const options = { root: path.dirname(FILE) }
    const app = express()
    app.get('/', function (req, res) {
      res.sendFile('name.txt', options)
    })
    request(app)
      .get('/')
      .expect('ETag', ETAG)
      .expect(200, function (err) {
        if (err) return done(err)
        assert.deepStrictEqual(options, { root: path.dirname(FILE) })
        done()
      })
  })

  it('accepts a frozen options object', function (done) {
    request(appSending(Object.freeze({ headers: { 'X-A': '1' } })))
      .get('/')
      .expect('X-A', '1')
      .expect('ETag', ETAG)
      .expect(200, 'tobi', done)
  })

  it('throws for options that are not an object, as Express 5.3.0 does', function () {
    // 5.3.0's is V8's own, about a property it can't create
    const messages = { '..': 'options must be an object to res.sendFile', 'express-baseline': /etag/ }
    for (const [from, message] of Object.entries(messages)) {
      const app = require(from)()
      const res = Object.create(app.response, { app: { value: app }, req: { value: { app, headers: {} } } })
      for (const options of ['x', 5, true, Symbol('s'), 10n]) {
        assert.throws(() => res.sendFile(FILE, options), { name: 'TypeError', message }, from + ' ' + typeof options)
      }
    }
  })

  it('passes etag: false through res.download', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.download(FILE, 'n.txt', { etag: false })
    })
    request(app)
      .get('/')
      .expect('Content-Disposition', 'attachment; filename=n.txt')
      .expect(utils.shouldNotHaveHeader('ETag'))
      .expect(200, done)
  })
})
