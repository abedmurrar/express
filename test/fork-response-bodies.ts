// Not from upstream. Edge cases for the fork's fixes to res.send's binary
// bodies, res.set's unknown Content-Type, res.cookie's `expires: 0`,
// res.redirect and files with Transfer-Encoding, and res.jsonp's sanitised callback.
// Also a server that refuses a body where HTTP allows none.
// The bug tests themselves are in test/regressions/response.js.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import path from 'node:path'
import vm from 'node:vm'
import express from '..'
import send from '../lib/send'
import request from 'supertest'
import * as utils from './support/utils'

// the bytes a view covers, in the host's byte order
function bytesOf(view) {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength)
}

function detach(arrayBuffer) {
  structuredClone(arrayBuffer, { transfer: [arrayBuffer] })
  assert.strictEqual(arrayBuffer.byteLength, 0)
}

function appSending(body, etag?) {
  const app = express()
  if (etag !== undefined) app.set('etag', etag)
  app.use(function (req, res) {
    res.send(typeof body === 'function' ? body() : body)
  })
  return app
}

// supertest buffers application/octet-stream bodies into res.body
function expectBytes(expected) {
  return function (res) {
    assert.deepStrictEqual(Buffer.from(res.body), expected)
  }
}

describe('res.send with binary bodies (fork)', function () {
  const TYPED = [
    'Int8Array',
    'Uint8Array',
    'Uint8ClampedArray',
    'Int16Array',
    'Uint16Array',
    'Int32Array',
    'Uint32Array',
    'Float16Array',
    'Float32Array',
    'Float64Array',
    'BigInt64Array',
    'BigUint64Array'
  ].filter(function (name) {
    // Float16Array is new in Node 24
    return typeof globalThis[name] === 'function'
  })

  // 6 elements, every byte distinct, so a lost or reordered byte shows
  function fill(Ctor) {
    const bytes = new Uint8Array(6 * Ctor.BYTES_PER_ELEMENT)
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + 11) & 0xff
    return new Ctor(bytes.buffer)
  }

  TYPED.forEach(function (name) {
    const Ctor = globalThis[name]

    ;[true, false].forEach(function (etag) {
      it('sends the bytes of a whole ' + name + ' with etag ' + etag, function (done) {
        const body = fill(Ctor)
        const app = appSending(body, etag)
        const expected = bytesOf(body)
        const req = request(app)
          .get('/')
          .expect('Content-Type', 'application/octet-stream')
          .expect('Content-Length', String(expected.length))
          .expect(expectBytes(expected))

        if (etag) req.expect('ETag', app.get('etag fn')(expected))
        else req.expect(utils.shouldNotHaveHeader('ETag'))

        req.expect(200, done)
      })

      it('sends only the byteOffset and byteLength window of a ' + name + ' with etag ' + etag, function (done) {
        const body = fill(Ctor).subarray(2, 5)
        assert.ok(body.byteOffset > 0)
        const app = appSending(body, etag)
        const expected = bytesOf(body)
        const req = request(app)
          .get('/')
          .expect('Content-Length', String(3 * Ctor.BYTES_PER_ELEMENT))
          .expect(expectBytes(expected))

        if (etag) req.expect('ETag', app.get('etag fn')(expected))

        req.expect(200, done)
      })
    })
  })

  ;[true, false].forEach(function (etag) {
    it('sends the bytes of a DataView with etag ' + etag, function (done) {
      request(appSending(new DataView(new Uint8Array([1, 2, 3]).buffer), etag))
        .get('/')
        .expect('Content-Length', '3')
        .expect(expectBytes(Buffer.from([1, 2, 3])))
        .expect(200, done)
    })

    it('sends only the window of a DataView with etag ' + etag, function (done) {
      request(appSending(new DataView(new Uint8Array([0xaa, 0, 0xff, 0x80, 0xbb]).buffer, 1, 3), etag))
        .get('/')
        .expect('Content-Length', '3')
        .expect(expectBytes(Buffer.from([0, 0xff, 0x80])))
        .expect(200, done)
    })

    it('sends a large Uint16Array (the Buffer.from path) with etag ' + etag, function (done) {
      const body = new Uint16Array(1001).fill(0x0102)
      request(appSending(body, etag))
        .get('/')
        .expect('Content-Length', '2002')
        .expect(expectBytes(bytesOf(body)))
        .expect(200, done)
    })
  })

  it('sends an empty view as an empty body', function (done) {
    request(appSending(new DataView(new ArrayBuffer(3), 1, 0)))
      .get('/')
      .expect('Content-Length', '0')
      .expect(200, done)
  })

  it('sends a view of a detached buffer as an empty body, as before', function (done) {
    request(
      appSending(function () {
        const view = new Uint16Array(4)
        detach(view.buffer)
        return view
      })
    )
      .get('/')
      .expect('Content-Type', 'application/octet-stream')
      .expect('Content-Length', '0')
      .expect(200, done)
  })

  it('sends a view from another realm', function (done) {
    request(appSending(vm.runInNewContext('new Uint16Array([0x0102, 0x0304]).subarray(1)')))
      .get('/')
      .expect('Content-Length', '2')
      .expect(expectBytes(bytesOf(new Uint16Array([0x0304]))))
      .expect(200, done)
  })

  it('keeps a Content-Type set before the view is sent', function (done) {
    const app = express()
    app.use(function (req, res) {
      res.type('text/plain').send(new Uint16Array(new Uint8Array([104, 101, 121, 33]).buffer))
    })

    request(app).get('/').expect('Content-Type', 'text/plain; charset=utf-8').expect(200, 'hey!', done)
  })

  it('gives HEAD the length and ETag of the bytes, with no body', function (done) {
    const body = new Uint16Array([0xffff, 0x0102, 0x0304, 0xeeee]).subarray(1, 3)
    const app = appSending(body)
    request(app)
      .head('/')
      .expect('Content-Length', '4')
      .expect('ETag', app.get('etag fn')(bytesOf(body)))
      .expect(utils.shouldNotHaveBody())
      .expect(200, done)
  })

  it('answers 304 to an If-None-Match of the bytes ETag', function (done) {
    const body = new Uint16Array([0x0102, 0x0304])
    const app = appSending(body)
    request(app)
      .get('/')
      .set('If-None-Match', app.get('etag fn')(bytesOf(body)))
      .expect(304, done)
  })

  describe('an ArrayBuffer or SharedArrayBuffer', function () {
    function shared(bytes) {
      const sab = new SharedArrayBuffer(bytes.length)
      new Uint8Array(sab).set(bytes)
      return sab
    }

    ;[
      ['ArrayBuffer', (bytes) => new Uint8Array(bytes).buffer],
      ['SharedArrayBuffer', shared],
      ['ArrayBuffer from another realm', (bytes) => vm.runInNewContext('new Uint8Array(b).buffer', { b: bytes })]
    ].forEach(function (kind: [string, (bytes) => any]) {
      ;[true, false].forEach(function (etag) {
        it('sends the bytes of an ' + kind[0] + ' as octet-stream, with etag ' + etag, function (done) {
          const app = appSending(kind[1]([0, 1, 254, 255]), etag)
          const req = request(app)
            .get('/')
            .expect('Content-Type', 'application/octet-stream')
            .expect('Content-Length', '4')
            .expect(expectBytes(Buffer.from([0, 1, 254, 255])))

          if (etag) req.expect('ETag', app.get('etag fn')(Buffer.from([0, 1, 254, 255])))

          req.expect(200, done)
        })
      })
    })

    it('keeps a Content-Type set before it is sent', function (done) {
      const app = express()
      app.use(function (req, res) {
        res.set('Content-Type', 'text/plain').send(shared([104, 101, 121]))
      })

      // 6.x: res.set adds no charset, and a binary body gets none (MIGRATING-6.md)
      request(app).get('/').expect('Content-Type', 'text/plain').expect(200, 'hey', done)
    })

    it('sends a detached ArrayBuffer as an empty body', function (done) {
      request(
        appSending(function () {
          const ab = new ArrayBuffer(8)
          detach(ab)
          return ab
        })
      )
        .get('/')
        .expect('Content-Type', 'application/octet-stream')
        .expect('Content-Length', '0')
        .expect(200, done)
    })

    it('still sends a plain object as JSON', function (done) {
      request(appSending({ byteLength: 3 }))
        .get('/')
        .expect('Content-Type', 'application/json; charset=utf-8')
        .expect(200, '{"byteLength":3}', done)
    })
  })

  it('still sends a Buffer as it is', function (done) {
    const app = appSending(Buffer.from('hello'))
    request(app)
      .get('/')
      .expect('ETag', app.get('etag fn')(Buffer.from('hello')))
      .expect(expectBytes(Buffer.from('hello')))
      .expect(200, done)
  })
})

describe('res.type with a String object (fork)', function () {
  it('sets a type that has a slash, as Express 5.3.0 does', function (done) {
    const app = express()
    app.use(function (req, res) {
      // the types take a string only
      res.type(new String('text/html') as unknown as string).end('<p>hello</p>')
    })
    request(app).get('/').expect('Content-Type', 'text/html; charset=utf-8').expect(200, done)
  })
})

describe('res.set with an unknown Content-Type (fork)', function () {
  function appWith(fn) {
    const app = express()
    app.use(fn)
    return app
  }

  it('keeps the value as given for res.end', function (done) {
    request(
      appWith(function (req, res) {
        res.set('Content-Type', 'not-a-known-type').end('x')
      })
    )
      .get('/')
      .expect('Content-Type', 'not-a-known-type')
      .expect(200, 'x', done)
  })

  it('keeps it through the object form', function (done) {
    request(
      appWith(function (req, res) {
        res.set({ 'content-type': 'not-a-known-type' }).end('x')
      })
    )
      .get('/')
      .expect('Content-Type', 'not-a-known-type')
      .expect(200, done)
  })

  // such as a header another server didn't send, or mime.contentType()'s false
  for (const none of [undefined, null, false, '']) {
    it('uses the default type for ' + JSON.stringify(none) + ', as Express 5.3.0 does', async function () {
      const app = express()
      app.use(function (req, res, next) {
        res.type('image/png').set('Content-Type', none as unknown as string)
        next()
      })
      app.get('/text', (req, res) => res.send('x'))
      app.get('/json', (req, res) => res.json({}))
      app.get('/object', (req, res) => res.set({ 'content-type': none as unknown as string }).json({}))
      app.get('/end', (req, res) => res.end('x'))
      await request(app).get('/text').expect('Content-Type', 'text/html; charset=utf-8').expect(200)
      await request(app).get('/json').expect('Content-Type', 'application/json; charset=utf-8').expect(200)
      await request(app).get('/object').expect('Content-Type', 'application/json; charset=utf-8').expect(200)
      const { headers } = await request(app).get('/end').expect(200)
      assert.ok(!('content-type' in headers))
    })
  }

  it('sends a string body with the value as given, adding no charset', function (done) {
    request(
      appWith(function (req, res) {
        res.set('Content-Type', 'not-a-known-type').send('hello')
      })
    )
      .get('/')
      .expect('Content-Type', 'not-a-known-type')
      .expect(200, 'hello', done)
  })

  it('sends JSON with the value as given', function (done) {
    request(
      appWith(function (req, res) {
        res.set('Content-Type', 'not-a-known-type').json({ a: 1 })
      })
    )
      .get('/')
      .expect('Content-Type', 'not-a-known-type')
      .expect(200, '{"a":1}', done)
  })

  // 6.x: res.set doesn't look a shorthand up (MIGRATING-6.md); res.type does
  it('sets a known shorthand as given', function (done) {
    request(
      appWith(function (req, res) {
        res.set('Content-Type', 'html').end()
      })
    )
      .get('/')
      .expect('Content-Type', 'html')
      .expect(200, done)
  })

  it('still rejects an invalid type with a "/" in res.send, as before', function (done) {
    const app = appWith(function (req, res) {
      res.set('Content-Type', 'foo/bar baz').send('x')
    })
    app.use(function (err, req, res, next) {
      res.status(500).end(err.message)
    })

    request(app).get('/').expect(500, 'Invalid type: foo/bar baz', done)
  })
})

describe('res.cookie with expires: 0 (fork)', function () {
  function cookieFor(options, done) {
    const app = express()
    app.use(function (req, res) {
      res.cookie('name', 'tobi', options).end()
    })
    request(app)
      .get('/')
      .expect(200)
      .end(function (err, res) {
        if (err) return done(err)
        done(null, res.headers['set-cookie'][0])
      })
  }

  it('sets Max-Age without Expires', function (done) {
    cookieFor({ maxAge: 60000, expires: 0 }, function (err, cookie) {
      if (err) return done(err)
      assert.strictEqual(cookie, 'name=tobi; Max-Age=60; Path=/')
      done()
    })
  })

  it('sets Max-Age=0 without Expires', function (done) {
    cookieFor({ maxAge: 0, expires: 0 }, function (err, cookie) {
      if (err) return done(err)
      assert.strictEqual(cookie, 'name=tobi; Max-Age=0; Path=/')
      done()
    })
  })

  it('does not change the options object', function (done) {
    const options = { maxAge: 60000, expires: 0 }
    cookieFor(options, function (err) {
      if (err) return done(err)
      assert.deepStrictEqual(options, { maxAge: 60000, expires: 0 })
      done()
    })
  })

  it('still adds Expires for an expires of undefined or null', function (done) {
    cookieFor({ maxAge: 60000, expires: undefined }, function (err, a) {
      if (err) return done(err)
      cookieFor({ maxAge: 60000, expires: null }, function (err, b) {
        if (err) return done(err)
        assert.match(a, /^name=tobi; Max-Age=60; Path=\/; Expires=/)
        assert.match(b, /^name=tobi; Max-Age=60; Path=\/; Expires=/)
        done()
      })
    })
  })

  it('still replaces a Date expires with the maxAge one', function (done) {
    const before = Date.now()
    cookieFor({ maxAge: 3600000, expires: new Date(0) }, function (err, cookie) {
      if (err) return done(err)
      const expires = Date.parse(/Expires=([^;]+)/.exec(cookie)[1])
      assert.ok(expires >= before + 3600000 - 1000, cookie)
      done()
    })
  })
})

describe('res.redirect with Transfer-Encoding (fork)', function () {
  function appRedirecting() {
    const app = express()
    app.use(function (req, res) {
      res.set('Transfer-Encoding', 'chunked')
      res.redirect(301, 'http://example.com/')
    })
    return app
  }

  it('sends the body without Content-Length', function (done) {
    request(appRedirecting())
      .get('/')
      .set('Accept', 'text/plain')
      .expect(utils.shouldNotHaveHeader('Content-Length'))
      .expect('Transfer-Encoding', 'chunked')
      .expect('Location', 'http://example.com/')
      .expect(301, 'Moved Permanently. Redirecting to http://example.com/', done)
  })

  it('sends no Content-Length to HEAD', function (done) {
    request(appRedirecting())
      .head('/')
      .expect(utils.shouldNotHaveHeader('Content-Length'))
      .expect('Location', 'http://example.com/')
      .expect(301, done)
  })

  it('still sends Content-Length without Transfer-Encoding', function (done) {
    const app = express()
    app.use(function (req, res) {
      res.redirect('http://example.com/')
    })

    request(app)
      .get('/')
      .set('Accept', 'text/plain')
      .expect('Content-Length', '41')
      .expect(302, 'Found. Redirecting to http://example.com/', done)
  })
})

describe('files with Transfer-Encoding (fork)', function () {
  const FIXTURES = path.join(__dirname, 'fixtures')

  function chunked(handler: express.Handler) {
    const app = express()
    app.use(function (_req, res, next) {
      res.set('Transfer-Encoding', 'chunked')
      next()
    })
    return app.use(handler)
  }

  for (const [name, handler] of [
    ['res.sendFile()', (_req, res) => void res.sendFile(path.join(FIXTURES, 'name.txt'))],
    ['res.download()', (_req, res) => void res.download(path.join(FIXTURES, 'name.txt'))],
    ['express.static()', express.static(FIXTURES)]
  ] as [string, express.Handler][]) {
    // Express 5.3.0 sent both, which Node's client refuses with a parse error
    it(`${name} sends the file without Content-Length`, function (done) {
      request(chunked(handler))
        .get('/name.txt')
        .expect(utils.shouldNotHaveHeader('Content-Length'))
        .expect('Transfer-Encoding', 'chunked')
        .expect(200, 'tobi', done)
    })

    it(`${name} sends a part of it too`, function (done) {
      request(chunked(handler))
        .get('/name.txt')
        .set('Range', 'bytes=1-2')
        .expect(utils.shouldNotHaveHeader('Content-Length'))
        .expect('Content-Range', 'bytes 1-2/4')
        .expect(206, 'ob', done)
    })
  }

  it('express.static() redirects to a folder without Content-Length', function (done) {
    request(chunked(express.static(FIXTURES)))
      .get('/blog')
      .expect(utils.shouldNotHaveHeader('Content-Length'))
      .expect('Location', '/blog/')
      .expect(301, /Redirecting to \/blog\//, done)
  })

  it("send's own redirect to a folder has no Content-Length", function (done) {
    const redirect: express.Handler = (req, res) => void send(req, req.path, { root: FIXTURES }).pipe(res)
    request(chunked(redirect))
      .get('/blog')
      .expect(utils.shouldNotHaveHeader('Content-Length'))
      .expect('Location', '/blog/')
      .expect(301, /Redirecting to \/blog\//, done)
  })

  it('express.static() refuses another method without Content-Length', function (done) {
    request(chunked(express.static(FIXTURES, { fallthrough: false })))
      .post('/name.txt')
      .expect(utils.shouldNotHaveHeader('Content-Length'))
      .expect('Allow', 'GET, HEAD')
      .expect(405, '', done)
  })

  it('the answer to OPTIONS has no Content-Length', function (done) {
    const router = express.Router()
    router.get('/name.txt', (_req, res) => void res.end())
    request(chunked(router))
      .options('/name.txt')
      .expect(utils.shouldNotHaveHeader('Content-Length'))
      .expect('Allow', 'GET, HEAD')
      .expect(200, 'GET, HEAD', done)
  })
})

describe('res.jsonp with a callback that sanitises to nothing (fork)', function () {
  function appJsonp() {
    const app = express()
    app.use(function (req, res) {
      res.jsonp({ count: 1 })
    })
    return app
  }

  it('sends plain JSON', function (done) {
    request(appJsonp())
      .get('/?callback=!!!')
      .expect('Content-Type', 'application/json; charset=utf-8')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect(200, '{"count":1}', done)
  })

  it('sends plain JSON when the first of several callbacks sanitises to nothing', function (done) {
    request(appJsonp())
      .get('/?callback=%3C%3E&callback=ok')
      .expect('Content-Type', 'application/json; charset=utf-8')
      .expect(200, '{"count":1}', done)
  })

  it('still sends JSONP when some characters are left', function (done) {
    request(appJsonp())
      .get('/?callback=!ok!')
      .expect('Content-Type', 'text/javascript; charset=utf-8')
      .expect(200, '/**/ typeof ok === \'function\' && ok({"count":1});', done)
  })
})

// Node drops a body written to a HEAD request or a 204, and throws for it with
// this server option, so the option shows that Express writes none
describe('a server with rejectNonStandardBodyWrites (fork)', function () {
  function serverFor(handler) {
    const app = express()
    app.use(handler)
    return http.createServer({ rejectNonStandardBodyWrites: true }, app)
  }

  it('takes res.send with a body and a 204 status', function (done) {
    const server = serverFor(function (req, res) {
      res.status(204).send('dropped')
    })
    request(server).get('/').expect(204, '', done)
  })

  it('takes res.send with a body for a HEAD request', function (done) {
    const server = serverFor(function (req, res) {
      res.send('dropped')
    })
    request(server).head('/').expect('Content-Length', '7').expect(200, done)
  })

  it('takes res.redirect for a HEAD request', function (done) {
    const server = serverFor(function (req, res) {
      res.redirect('/next')
    })
    request(server).head('/').expect('Location', '/next').expect(302, done)
  })
})
