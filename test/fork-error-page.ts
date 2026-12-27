// Not from upstream. The page for an error or a 404 that no handler took is
// sent whatever headers the app or the error set before. On Express 5.3.0
// (finalhandler 2.1.1) a header Node refuses there threw where nothing catches
// it: the client got no answer and the process ended.

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import request from 'supertest'
import express from '..'

function appWith(handler: import('..').RequestHandler) {
  const app = express()
  app.set('env', 'test')
  app.get('/', handler)
  return app
}

function assertWholePage(res: import('supertest').Response) {
  assert.strictEqual(res.headers['content-length'], String(res.text.length))
  assert.ok(!('trailer' in res.headers))
  assert.ok(!('transfer-encoding' in res.headers))
}

describe('the default error page', function () {
  it('is sent when a handler fails before it streams', async function () {
    const app = appWith(function (_req, res, next) {
      res.setHeader('Transfer-Encoding', 'chunked')
      res.setHeader('Trailer', 'X-Checksum')
      next(Object.assign(new Error('oops'), { status: 503 }))
    })
    const res = await request(app).get('/').expect(503, /oops/)
    assertWholePage(res)
  })

  it('is sent for a 404 with those headers', async function () {
    const app = appWith(function (_req, res, next) {
      res.setHeader('Transfer-Encoding', 'chunked')
      res.setHeader('Trailer', 'X-Checksum')
      next()
    })
    const res = await request(app)
      .get('/')
      .expect(404, /Cannot GET/)
    assertWholePage(res)
  })

  it('is sent without a header in err.headers that Node refuses', async function () {
    const app = appWith(function (_req, _res, next) {
      const headers = { 'X-Line-Break': 'a\nb', 'X-None': undefined, 'Retry-After': '5' }
      next(Object.assign(new Error('busy'), { status: 503, headers }))
    })
    const res = await request(app).get('/').expect('Retry-After', '5').expect(503, /busy/)
    assert.ok(!('x-line-break' in res.headers))
    assert.ok(!('x-none' in res.headers))
  })

  it('is sent when res.send() fails on a Trailer', async function () {
    const app = appWith(function (_req, res) {
      res.setHeader('Trailer', 'X-Checksum')
      res.send('hi')
    })
    await request(app)
      .get('/')
      .expect(500, /Trailers are invalid/)
  })

  // The page waits for the request's body. When something else answered in the
  // meantime, writing it threw where nothing catches it (finalhandler 2.1.1)
  describe('when the app answers while the body arrives', function () {
    // the status a client gets that sends the end of its body after the answer
    function slowPost(timeout: import('..').RequestHandler): Promise<number | undefined> {
      const app = express()
      app.set('env', 'test')
      app.use(timeout)
      return new Promise(function (resolve, reject) {
        const server = app.listen(0, function () {
          const { port } = server.address() as AddressInfo
          const req = http.request({ port, method: 'POST', path: '/nope', headers: { 'Content-Length': 2 } })
          req.on('error', reject)
          req.on('response', function (res) {
            res.resume()
            res.on('end', () => server.close(() => resolve(res.statusCode)))
          })
          req.write('a')
          app.once('timed out', () => req.end('b'))
        })
      })
    }

    it('leaves the answer of a timeout alone', async function () {
      const status = await slowPost(function (req, res, next) {
        next()
        setImmediate(function () {
          res.status(503).end('too slow')
          req.app.emit('timed out')
        })
      })
      assert.strictEqual(status, 503)
    })

    it('sends one page when the timeout calls next(err)', async function () {
      const status = await slowPost(function (req, _res, next) {
        next()
        setImmediate(function () {
          next(Object.assign(new Error('too slow'), { status: 503 }))
          req.app.emit('timed out')
        })
      })
      assert.strictEqual(status, 404)
    })
  })

  // finalhandler 2.1.1 closed the connection, which cut the rest of it
  it('lets a response that was ended finish when an error comes after it', async function () {
    const body = 'a'.repeat(8 * 1024 * 1024)
    const app = appWith(function (_req, res, next) {
      res.send(body)
      next(new Error('too late'))
    })
    const res = await request(app).get('/').expect(200)
    assert.strictEqual(res.text.length, body.length)
  })
})
