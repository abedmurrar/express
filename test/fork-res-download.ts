// Not from upstream. Edge cases for the fork's fixes to res.download with an
// empty path (it throws, as res.sendFile does) and with null as its third
// argument (no options, as undefined is). The bug tests themselves are in
// test/regressions/response.js.

import path from 'node:path'
import express from '..'
import request from 'supertest'

const FIXTURES_PATH = path.join(__dirname, 'fixtures')
const FILE = 'test/fixtures/user.html'

function appWith(handler) {
  const app = express()
  app.get('/', handler)
  app.use(function (req, res) {
    res.send('next handler')
  })
  app.use(function (err, req, res, next) {
    res.status(500).send(err.code)
  })
  return app
}

describe('res.download with an empty path (fork)', function () {
  it('throws with a filename', function (done) {
    const app = appWith(function (req, res) {
      res.download('', 'report.pdf')
    })
    request(app).get('/').expect(500, 'EXPRESS_ERR_SENDFILE_PATH_REQUIRED', done)
  })

  it('throws with a root', function (done) {
    const app = appWith(function (req, res) {
      res.download('', { root: FIXTURES_PATH })
    })
    request(app).get('/').expect(500, 'EXPRESS_ERR_SENDFILE_PATH_REQUIRED', done)
  })

  it('throws with a callback, before calling it', function (done) {
    const app = appWith(function (req, res) {
      res.download('', function () {
        res.send('callback')
      })
    })
    request(app).get('/').expect(500, 'EXPRESS_ERR_SENDFILE_PATH_REQUIRED', done)
  })
})

describe('res.download with null as its third argument (fork)', function () {
  it('keeps the headers of the options', function (done) {
    const app = appWith(function (req, res) {
      res.download(FILE, { headers: { 'X-Fork': 'yes' } }, null)
    })
    request(app)
      .get('/')
      .expect('X-Fork', 'yes')
      .expect('Content-Disposition', 'attachment; filename=user.html')
      .expect(200, done)
  })

  it('keeps a filename', function (done) {
    const app = appWith(function (req, res) {
      res.download(FILE, 'document.html', null)
    })
    request(app).get('/').expect('Content-Disposition', 'attachment; filename=document.html').expect(200, done)
  })

  it('works with null as the filename too', function (done) {
    const app = appWith(function (req, res) {
      res.download(FILE, null, null)
    })
    request(app).get('/').expect('Content-Disposition', 'attachment; filename=user.html').expect(200, done)
  })
})

describe('res.download with null as its filename (fork)', function () {
  it('keeps the options after it', function (done) {
    const app = appWith(function (req, res) {
      res.download('user.html', null, { root: FIXTURES_PATH, headers: { 'X-Fork': 'yes' } })
    })
    request(app)
      .get('/')
      .expect('X-Fork', 'yes')
      .expect('Content-Disposition', 'attachment; filename=user.html')
      .expect(200, done)
  })
})
