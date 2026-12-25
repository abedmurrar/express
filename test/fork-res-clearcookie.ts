// Not from upstream. Edge cases for the fork's fix to res.clearCookie with
// `signed: true`: the cleared cookie is empty, not signed, whether or not
// there is a cookie secret. The bug test itself is in
// test/regressions/response.js.

import assert from 'node:assert'
import cookieParser from 'cookie-parser'
import express from '..'
import request from 'supertest'

const CLEARED = 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'

describe('res.clearCookie with signed: true (fork)', function () {
  it('sends an empty value with a cookie secret', function (done) {
    const app = express()
    app.use(cookieParser('foo bar baz'))
    app.get('/', function (req, res) {
      res.clearCookie('sid', { signed: true }).end()
    })
    request(app)
      .get('/')
      .expect('Set-Cookie', 'sid=; Path=/; ' + CLEARED)
      .expect(200, done)
  })

  it('keeps the other options', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res
        .clearCookie('sid', { signed: true, domain: 'example.com', httpOnly: true, secure: true, sameSite: 'strict' })
        .end()
    })
    request(app)
      .get('/')
      .expect('Set-Cookie', 'sid=; Domain=example.com; Path=/; ' + CLEARED + '; HttpOnly; Secure; SameSite=Strict')
      .expect(200, done)
  })

  it('leaves the options object alone', function (done) {
    const app = express()
    const options = { path: '/admin', signed: true }
    app.get('/', function (req, res) {
      res.clearCookie('sid', options).end()
    })
    request(app)
      .get('/')
      .expect(200, function (err) {
        if (err) return done(err)
        assert.deepStrictEqual(options, { path: '/admin', signed: true })
        done()
      })
  })

  it('still signs res.cookie with the same options', function (done) {
    const app = express()
    app.use(cookieParser('foo bar baz'))
    const options = { path: '/admin', signed: true }
    app.get('/', function (req, res) {
      res.cookie('sid', 'abc', options).end()
    })
    request(app)
      .get('/')
      // 6.x: cookie 2.0.2 encodes a value only when it needs to, so the
      // signed prefix stays `s:` (MIGRATING-6.md, "Cookies are written as
      // cookie 2.0.2 writes them")
      .expect('Set-Cookie', /^sid=s:abc\./)
      .expect(200, done)
  })
})
