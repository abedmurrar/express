// Regression tests for confirmed res.* bugs. See test/regressions/support.js.

import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Buffer } from 'node:buffer'
import express from '../../'
import { request } from './support'
import { wetag } from '../../lib/utils'

function tmpViews(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'express-regression-'))
  Object.keys(files).forEach(function (name) {
    fs.writeFileSync(path.join(dir, name), files[name])
  })
  return dir
}

describe('regressions: response', function () {
  it('#7362 res.send(ArrayBuffer) sends its bytes', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.send(new Uint8Array([1, 2, 3]).buffer)
    })
    const r = await request(app)
    assert.strictEqual(r.status, 200)
    assert.strictEqual(r.headers['content-type'], 'application/octet-stream')
    assert.deepStrictEqual([...r.body], [1, 2, 3])
  })

  it('#7510 res.send(DataView) sends its bytes', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.send(new DataView(new Uint8Array([0, 1, 2, 3, 0]).buffer))
    })
    const r = await request(app)
    assert.strictEqual(r.status, 200)
    assert.strictEqual(r.headers['content-length'], '5')
    assert.deepStrictEqual([...r.body], [0, 1, 2, 3, 0])
  })

  it('#7538 res.send(Uint16Array) sends its underlying bytes, with and without ETag', async function () {
    const data = new Uint16Array([0x0102, 0x0304])
    const expected = [...Buffer.from(data.buffer)]
    for (const etag of [true, false]) {
      const app = express()
      app.set('etag', etag)
      app.get('/', function (req, res) {
        res.send(data)
      })
      const r = await request(app)
      assert.strictEqual(r.status, 200, 'etag ' + etag)
      assert.deepStrictEqual([...r.body], expected, 'etag ' + etag)
    }
  })

  it('#7506 res.redirect leaves out Content-Length when Transfer-Encoding is set', async function () {
    const app = express()
    app.use(function (req, res) {
      res.set('Transfer-Encoding', 'chunked')
      res.redirect('http://example.com/')
    })
    const r = await request(app)
    assert.strictEqual(r.error, undefined, 'the client rejected the response: ' + r.error)
    assert.strictEqual(r.status, 302)
    assert.strictEqual(r.headers['content-length'], undefined)
    assert.strictEqual(r.headers.location, 'http://example.com/')
  })

  it('#7034 res.set keeps an unknown Content-Type value as given', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.set('Content-Type', 'not-a-known-type')
      res.end('x')
    })
    const r = await request(app)
    assert.strictEqual(r.headers['content-type'], 'not-a-known-type')
  })

  it('#5150 res.cookie leaves out Expires when expires is 0', async function () {
    const app = express()
    app.get('/', function (req, res) {
      // @ts-expect-error expires as 0, which the issue reported
      res.cookie('a', 'b', { maxAge: 60000, expires: 0 })
      res.end()
    })
    const r = await request(app)
    const cookie = r.headers['set-cookie'][0]
    assert.match(cookie, /Max-Age=60/)
    assert.doesNotMatch(cookie, /Expires=/)
  })

  it('#4750 res.sendFile honours a per-call etag: false', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.sendFile(path.join(__dirname, 'support.ts'), { etag: false })
    })
    const r = await request(app)
    assert.strictEqual(r.status, 200)
    assert.strictEqual(r.headers.etag, undefined)
  })

  it('#4944 res.sendFile streams files whose size is reported as 0 (/proc)', async function () {
    if (!fs.existsSync('/proc/cpuinfo')) this.skip()
    const app = express()
    app.get('/', function (req, res) {
      res.sendFile('/proc/cpuinfo')
    })
    const r = await request(app)
    assert.strictEqual(r.error, undefined, 'the client rejected the response: ' + r.error)
    assert.strictEqual(r.status, 200)
    assert.ok(r.body.length > 0, 'expected the file contents, got an empty body')
  })

  // The crash is in res.render's default callback (no callback given): its
  // res.send throws from the engine's deferred callback, so on 5.3.0 this
  // test fails with an uncaught ERR_HTTP_HEADERS_SENT.
  it('#7560 res.render after a send reports the error instead of throwing it', async function () {
    const dir = tmpViews({ 'index.tmpl': 'hi' })
    let seen
    const app = express()
    app.engine('tmpl', function (file, opts, cb) {
      cb(null, fs.readFileSync(file, 'utf8'))
    })
    app.set('views', dir)
    app.set('view engine', 'tmpl')
    app.get('/', function (req, res) {
      res.send('already sent')
      res.render('index')
    })
    app.use(function (err, req, res, next) {
      seen = err.code
    })
    try {
      const r = await request(app)
      await new Promise<any>(function (resolve) {
        setTimeout(resolve, 50)
      })
      assert.strictEqual(r.body.toString(), 'already sent')
      assert.strictEqual(seen, 'ERR_HTTP_HEADERS_SENT')
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
  })

  it('PR #7541 res.render does not change the options object it is given', async function () {
    const dir = tmpViews({ 'v.tmpl': 'x' })
    const app = express()
    app.engine('tmpl', function (f, o, cb) {
      cb(null, 'ok')
    })
    app.set('views', dir)
    app.set('view engine', 'tmpl')
    const shared = { title: 't' }
    app.get('/a', function (req, res) {
      res.render('v', shared)
    })
    app.get('/b', function (req, res) {
      res.render('v', Object.freeze({ title: 't' }))
    })
    try {
      await request(app, { path: '/a' })
      const b = await request(app, { path: '/b' })
      assert.deepStrictEqual(Object.keys(shared), ['title'])
      assert.strictEqual(b.status, 200)
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
  })

  it('#7350 app.render reports a view name ending in "." through the callback', function (done) {
    const app = express()
    app.set('view engine', 'ejs')
    let threw = null
    try {
      app.render('index.', function (err) {
        assert.ok(err instanceof Error)
        done()
      })
    } catch (e) {
      threw = e
    }
    if (threw) done(new Error('threw synchronously: ' + threw.message.split('\n')[0]))
  })

  it('PR #7161 res.jsonp with a callback that sanitises to nothing sends plain JSON', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.jsonp({ a: 1 })
    })
    const r = await request(app, { path: '/?callback=!!!' })
    assert.match(r.headers['content-type'], /^application\/json/)
    assert.strictEqual(r.body.toString(), '{"a":1}')
  })

  it('PR #7320 res.links leaves out a relation given an empty array', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.links({ next: 'http://example.com/2', prev: [] }).end()
    })
    const r = await request(app)
    assert.strictEqual(r.headers.link, '<http://example.com/2>; rel="next"')
  })

  it('PR #7578 res.links({}) leaves the Link header as it is', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.links({ next: 'http://example.com/2' })
      res.links({})
      res.end()
    })
    const r = await request(app)
    assert.strictEqual(r.headers.link, '<http://example.com/2>; rel="next"')
  })

  it('PR #7610 res.links leaves out a relation whose URL is null or undefined', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.links({ next: 'http://example.com/2', prev: undefined, first: null }).end()
    })
    const r = await request(app)
    assert.strictEqual(r.headers.link, '<http://example.com/2>; rel="next"')
  })

  it('PR #7646 res.download with an empty path throws, as res.sendFile does', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.download('')
    })
    app.use(function (req, res) {
      res.send('next handler')
    })
    app.use(function (err, req, res, next) {
      res.status(500).send(err.code)
    })
    const r = await request(app)
    assert.strictEqual(r.status, 500)
    assert.strictEqual(r.body.toString(), 'EXPRESS_ERR_SENDFILE_PATH_REQUIRED')
  })

  it('PR #7646 res.download(path, options, null) uses the options', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.download('test/fixtures/user.html', { maxAge: '4h' }, null)
    })
    const r = await request(app)
    assert.strictEqual(r.status, 200)
    assert.strictEqual(r.headers['cache-control'], 'public, max-age=14400')
    assert.strictEqual(r.headers['content-disposition'], 'attachment; filename=user.html')
  })

  it('PR #7639 res.clearCookie with signed: true clears the cookie without a secret', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.clearCookie('sid', { path: '/admin', signed: true }).end()
    })
    const r = await request(app)
    assert.strictEqual(r.status, 200)
    assert.deepStrictEqual(r.headers['set-cookie'], ['sid=; Path=/admin; Expires=Thu, 01 Jan 1970 00:00:00 GMT'])
  })

  it('PR #7640 res.sendStatus(204) sends no ETag, and a conditional GET stays a 204', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.sendStatus(204)
    })
    const r = await request(app)
    assert.strictEqual(r.status, 204)
    assert.strictEqual(r.headers.etag, undefined)
    // the ETag Express 5.3.0 sent: the hash of the dropped "No Content"
    const old = await request(app, { headers: { 'if-none-match': wetag('No Content') } })
    assert.strictEqual(old.status, 204)
  })

  it('PR #7638 res.format keeps the parameters of the type it picked', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.format({
        'multipart/mixed; boundary=example': function () {
          res.end('--example--\r\n')
        }
      })
    })
    const r = await request(app, { headers: { accept: 'multipart/mixed' } })
    assert.strictEqual(r.headers['content-type'], 'multipart/mixed; boundary=example')
  })

  it('PR #7332 res.append keeps an existing empty header value', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.set('Warning', '')
      res.append('Warning', '199 Miscellaneous warning')
      res.end(JSON.stringify(res.get('Warning')))
    })
    const r = await request(app)
    assert.strictEqual(r.body.toString(), '["","199 Miscellaneous warning"]')
  })

  it('PR #7407 res.redirect with a non-standard status names it by its number', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.redirect(399, 'http://example.com/')
    })
    const r = await request(app, { headers: { accept: 'text/plain' } })
    assert.strictEqual(r.status, 399)
    assert.strictEqual(r.body.toString(), '399. Redirecting to http://example.com/')
  })

  it('PR #7479 a quoted ";" in a type parameter stays in its value', function () {
    const utils = require('../../lib/utils')
    assert.deepStrictEqual(utils.normalizeType('text/plain; foo="a;q=0"; bar=baz'), {
      value: 'text/plain',
      quality: 1,
      params: { foo: '"a;q=0"', bar: 'baz' }
    })
  })
})
