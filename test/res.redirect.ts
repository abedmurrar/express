import express from '..'
import request from 'supertest'
import * as utils from './support/utils'

describe('res', function () {
  describe('.redirect(url)', function () {
    it('should default to a 302 redirect', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('http://google.com')
      })

      request(app).get('/').expect('location', 'http://google.com').expect(302, done)
    })

    it('should encode "url"', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('https://google.com?q=\u2603 §10')
      })

      request(app).get('/').expect('Location', 'https://google.com?q=%E2%98%83%20%C2%A710').expect(302, done)
    })

    it('should not touch already-encoded sequences in "url"', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('https://google.com?q=%A710')
      })

      request(app).get('/').expect('Location', 'https://google.com?q=%A710').expect(302, done)
    })
  })

  describe('.redirect(status, url)', function () {
    it('should set the response status', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect(303, 'http://google.com')
      })

      request(app).get('/').expect('Location', 'http://google.com').expect(303, done)
    })

    // Not in Express 5.3.0, which set them before throwing (upstream issue 7660)
    describe('with a status Node cannot send', function () {
      function check(status, code) {
        return function (done) {
          const app = express()

          app.use(function (req, res) {
            res.redirect(status, 'http://google.com')
          })

          app.use(function (err, req, res, next) {
            res.status(500).json({
              code: err.code,
              location: res.get('Location') ?? null,
              vary: res.get('Vary') ?? null,
              type: res.get('Content-Type') ?? null
            })
          })

          request(app)
            .get('/')
            .set('Accept', 'text/html')
            .expect(500, { code, location: null, vary: null, type: null }, done)
        }
      }

      it('should set no headers for a status below 100', check(99, 'EXPRESS_ERR_STATUS_CODE_OUT_OF_RANGE'))
      it('should set no headers for a status above 999', check(9999, 'EXPRESS_ERR_STATUS_CODE_OUT_OF_RANGE'))
      it('should set no headers for a status that is not an integer', check(302.5, 'EXPRESS_ERR_INVALID_STATUS_CODE'))
      // 6.x: a status that isn't a number throws before anything else
      // (upstream PR #6404; MIGRATING-6.md)
      it('should set no headers for a status given as a string', check('301', 'EXPRESS_ERR_REDIRECT_STATUS_NOT_NUMBER'))
    })
  })

  describe('when the request method is HEAD', function () {
    it('should ignore the body', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('http://google.com')
      })

      request(app)
        .head('/')
        .expect(302)
        .expect('Location', 'http://google.com')
        .expect(utils.shouldNotHaveBody())
        .end(done)
    })
  })

  describe('when accepting html', function () {
    it('should respond with html', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('http://google.com')
      })

      request(app)
        .get('/')
        .set('Accept', 'text/html')
        .expect('Content-Type', /html/)
        .expect('Location', 'http://google.com')
        .expect(
          302,
          '<!DOCTYPE html><head><title>Found</title></head><body><p>Found. Redirecting to http://google.com</p></body>',
          done
        )
    })

    it('should escape the url', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect("<la'me>")
      })

      request(app)
        .get('/')
        .set('Host', 'http://example.com')
        .set('Accept', 'text/html')
        .expect('Content-Type', /html/)
        .expect('Location', "%3Cla'me%3E")
        .expect(
          302,
          '<!DOCTYPE html><head><title>Found</title></head><body><p>Found. Redirecting to %3Cla&#39;me%3E</p></body>',
          done
        )
    })

    it('should not render evil javascript links in anchor href (prevent XSS)', function (done) {
      const app = express()
      const xss = 'javascript:eval(document.body.innerHTML=`<p>XSS</p>`);'
      const encodedXss = 'javascript:eval(document.body.innerHTML=%60%3Cp%3EXSS%3C/p%3E%60);'

      app.use(function (req, res) {
        res.redirect(xss)
      })

      request(app)
        .get('/')
        .set('Host', 'http://example.com')
        .set('Accept', 'text/html')
        .expect('Content-Type', /html/)
        .expect('Location', encodedXss)
        .expect(
          302,
          '<!DOCTYPE html><head><title>Found</title></head><body><p>Found. Redirecting to ' +
            encodedXss +
            '</p></body>',
          done
        )
    })

    it('should include the redirect type', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect(301, 'http://google.com')
      })

      request(app)
        .get('/')
        .set('Accept', 'text/html')
        .expect('Content-Type', /html/)
        .expect('Location', 'http://google.com')
        .expect(
          301,
          '<!DOCTYPE html><head><title>Moved Permanently</title></head><body><p>Moved Permanently. Redirecting to http://google.com</p></body>',
          done
        )
    })
  })

  describe('when accepting text', function () {
    it('should respond with text', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('http://google.com')
      })

      request(app)
        .get('/')
        .set('Accept', 'text/plain, */*')
        .expect('Content-Type', /plain/)
        .expect('Location', 'http://google.com')
        .expect(302, 'Found. Redirecting to http://google.com', done)
    })

    it('should encode the url', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('http://example.com/?param=<script>alert("hax");</script>')
      })

      request(app)
        .get('/')
        .set('Host', 'http://example.com')
        .set('Accept', 'text/plain, */*')
        .expect('Content-Type', /plain/)
        .expect('Location', 'http://example.com/?param=%3Cscript%3Ealert(%22hax%22);%3C/script%3E')
        .expect(302, 'Found. Redirecting to http://example.com/?param=%3Cscript%3Ealert(%22hax%22);%3C/script%3E', done)
    })

    it('should include the redirect type', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect(301, 'http://google.com')
      })

      request(app)
        .get('/')
        .set('Accept', 'text/plain, */*')
        .expect('Content-Type', /plain/)
        .expect('Location', 'http://google.com')
        .expect(301, 'Moved Permanently. Redirecting to http://google.com', done)
    })
  })

  describe('when accepting neither text or html', function () {
    it('should respond with an empty body', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.redirect('http://google.com')
      })

      request(app)
        .get('/')
        .set('Accept', 'application/octet-stream')
        .expect(302)
        .expect('location', 'http://google.com')
        .expect('content-length', '0')
        .expect(utils.shouldNotHaveHeader('Content-Type'))
        .expect(utils.shouldNotHaveBody())
        .end(done)
    })
  })
})
