// raw-body 3.0.2's test suite (test/index.js, flowing.js, http.js, http2.js
// and native.js), on node:test. The streams are Node.js's own: 3.0.2's
// tests used readable-stream 2.3.7, safe-buffer and bluebird, for engines
// without them. AsyncLocalStorage and http2 are on every Node.js the fork
// runs on, so their tests always run. Servers, raw sockets and the
// infinite streams are closed after each test, so a failed assertion ends
// the run instead of leaving it waiting.

import assert from 'node:assert'
import asyncHooks from 'node:async_hooks'
import { Buffer } from 'node:buffer'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import http2 from 'node:http2'
import net from 'node:net'
import { Readable, Stream, Writable } from 'node:stream'
import getRawBody from '../../lib/raw-body'
import type { AddressInfo } from 'node:net'

const file = __filename
const length = fs.statSync(file).size
const string = fs.readFileSync(file, 'utf8')

const defaultLimit = 1024 * 1024

const servers = new Set<any>()
const sockets = new Set<net.Socket>()
const infinite = new Set<Readable>()

afterEach(function () {
  for (const socket of sockets) socket.destroy()
  sockets.clear()
  // an infinite stream that was not paused would keep the run going
  for (const stream of infinite) stream.destroy()
  infinite.clear()
  for (const server of servers) {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
    if (server.listening) server.close()
  }
  servers.clear()
})

describe('Raw Body', function () {
  it('should validate stream', function () {
    assert.throws(function () {
      getRawBody()
    }, /argument stream is required/)
    assert.throws(function () {
      getRawBody(null)
    }, /argument stream must be a stream/)
    assert.throws(function () {
      getRawBody(42)
    }, /argument stream must be a stream/)
    assert.throws(function () {
      getRawBody('str')
    }, /argument stream must be a stream/)
    assert.throws(function () {
      getRawBody({})
    }, /argument stream must be a stream/)
  })

  it('should work without any options', function (done) {
    getRawBody(createStream(), function (err, buf) {
      assert.ifError(err)
      checkBuffer(buf)
      done()
    })
  })

  it('should work with `true` as an option', function (done) {
    getRawBody(createStream(), true, function (err, buf) {
      assert.ifError(err)
      assert.strictEqual(typeof buf, 'string')
      done()
    })
  })

  it('should error for bad callback', function () {
    assert.throws(function () {
      getRawBody(createStream(), true, 'silly')
    }, /argument callback.*function/)
  })

  it('should work with length', function (done) {
    getRawBody(
      createStream(),
      {
        length: length
      },
      function (err, buf) {
        assert.ifError(err)
        checkBuffer(buf)
        done()
      }
    )
  })

  it('should work when length=0', function (done) {
    const stream = new EventEmitter()

    getRawBody(
      stream,
      {
        length: 0,
        encoding: true
      },
      function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, '')
        done()
      }
    )

    process.nextTick(function () {
      stream.emit('end')
    })
  })

  it('should work with limit', function (done) {
    getRawBody(
      createStream(),
      {
        limit: length + 1
      },
      function (err, buf) {
        assert.ifError(err)
        checkBuffer(buf)
        done()
      }
    )
  })

  it('should work with limit as a string', function (done) {
    getRawBody(
      createStream(),
      {
        limit: '1gb'
      },
      function (err, buf) {
        assert.ifError(err)
        checkBuffer(buf)
        done()
      }
    )
  })

  it('should work with limit and length', function (done) {
    getRawBody(
      createStream(),
      {
        length: length,
        limit: length + 1
      },
      function (err, buf) {
        assert.ifError(err)
        checkBuffer(buf)
        done()
      }
    )
  })

  it('should check options for limit and length', function (done) {
    getRawBody(
      createStream(),
      {
        length: length,
        limit: length - 1
      },
      function (err) {
        assert.strictEqual(err.status, 413)
        assert.strictEqual(err.statusCode, 413)
        assert.strictEqual(err.expected, length)
        assert.strictEqual(err.length, length)
        assert.strictEqual(err.limit, length - 1)
        assert.strictEqual(err.type, 'entity.too.large')
        assert.strictEqual(err.message, 'request entity too large')
        done()
      }
    )
  })

  it('should work with an empty stream', function (done) {
    const stream = new Readable()
    stream.push(null)

    getRawBody(
      stream,
      {
        length: 0,
        limit: 1
      },
      function (err, buf) {
        assert.ifError(err)
        assert.strictEqual(buf.length, 0)
        done()
      }
    )

    stream.emit('end')
  })

  it('should throw on empty string and incorrect length', function (done) {
    const stream = new Readable()
    stream.push(null)

    getRawBody(
      stream,
      {
        length: 1,
        limit: 2
      },
      function (err) {
        assert.strictEqual(err.status, 400)
        done()
      }
    )

    stream.emit('end')
  })

  it('should throw if length > limit', function (done) {
    getRawBody(
      createStream(),
      {
        limit: length - 1
      },
      function (err) {
        assert.strictEqual(err.status, 413)
        done()
      }
    )
  })

  it('should throw if incorrect length supplied', function (done) {
    getRawBody(
      createStream(),
      {
        length: length - 1
      },
      function (err) {
        assert.strictEqual(err.status, 400)
        done()
      }
    )
  })

  it('should work with if length is null', function (done) {
    getRawBody(
      createStream(),
      {
        length: null,
        limit: length + 1
      },
      function (err, buf) {
        assert.ifError(err)
        checkBuffer(buf)
        done()
      }
    )
  })

  it('should work with {"test":"å"}', function (done) {
    // https://github.com/visionmedia/express/issues/1816

    const stream = new Readable()
    stream.push('{"test":"å"}')
    stream.push(null)

    getRawBody(
      stream,
      {
        length: 13
      },
      function (err, buf) {
        if (err) return done(err)
        assert.ok(buf)
        assert.strictEqual(buf.length, 13)
        done()
      }
    )
  })

  it('should throw if stream encoding is set', function (done) {
    const stream = new Readable()
    stream.push('akl;sdjfklajsdfkljasdf')
    stream.push(null)
    stream.setEncoding('utf8')

    getRawBody(stream, function (err) {
      assert.strictEqual(err.status, 500)
      done()
    })
  })

  it('should throw when given an invalid encoding', function (done) {
    const stream = new Readable()
    stream.push('akl;sdjfklajsdfkljasdf')
    stream.push(null)

    getRawBody(stream, 'akljsdflkajsdf', function (err) {
      assert.ok(err)
      assert.strictEqual(err.message, 'specified encoding unsupported')
      assert.strictEqual(err.status, 415)
      assert.strictEqual(err.type, 'encoding.unsupported')
      done()
    })
  })

  describe('with global Promise', function () {
    it('should work as a promise', function () {
      return getRawBody(createStream()).then(checkBuffer)
    })

    it('should work as a promise when length > limit', function () {
      return getRawBody(createStream(), {
        length: length,
        limit: length - 1
      }).then(throwExpectedError, function (err) {
        assert.strictEqual(err.status, 413)
      })
    })
  })

  describe('without global Promise', function () {
    const NativePromise = global.Promise

    // Express's copy: Vitest itself needs Promise between tests, so it is
    // removed only around each getRawBody() call (raw-body reads it when it
    // is called), where the fork removes it for the whole block
    function withoutPromise(fn) {
      global.Promise = undefined
      try {
        return fn()
      } finally {
        global.Promise = NativePromise
      }
    }

    it('should error without callback', function () {
      assert.throws(function () {
        withoutPromise(function () {
          getRawBody(createStream())
        })
      }, /argument callback.*required/)
    })

    it('should work with callback as second argument', function (done) {
      withoutPromise(function () {
        getRawBody(createStream(), function (err, buf) {
          assert.ifError(err)
          checkBuffer(buf)
          done()
        })
      })
    })

    it('should work with callback as third argument', function (done) {
      withoutPromise(function () {
        getRawBody(createStream(), true, function (err, str) {
          assert.ifError(err)
          checkString(str)
          done()
        })
      })
    })
  })

  describe('with async local storage', function () {
    it('should presist store in callback', function (done) {
      const asyncLocalStorage = new asyncHooks.AsyncLocalStorage<{ foo: string }>()
      const store = { foo: 'bar' }
      const stream = createStream()

      asyncLocalStorage.run(store, function () {
        getRawBody(stream, function (err, buf) {
          if (err) return done(err)
          assert.ok(buf.length > 0)
          assert.strictEqual(asyncLocalStorage.getStore().foo, 'bar')
          done()
        })
      })
    })

    it('should presist store in promise', function (done) {
      const asyncLocalStorage = new asyncHooks.AsyncLocalStorage<{ foo: string }>()
      const store = { foo: 'bar' }
      const stream = createStream()

      asyncLocalStorage.run(store, function () {
        getRawBody(stream).then(function (buf) {
          assert.ok(buf.length > 0)
          assert.strictEqual(asyncLocalStorage.getStore().foo, 'bar')
          done()
        }, done)
      })
    })
  })

  describe('when an encoding is set', function () {
    it('should return a string', function (done) {
      getRawBody(
        createStream(),
        {
          encoding: 'utf-8'
        },
        function (err, str) {
          assert.ifError(err)
          assert.strictEqual(str, string)
          done()
        }
      )
    })

    it('should handle encoding true as utf-8', function (done) {
      getRawBody(
        createStream(),
        {
          encoding: true
        },
        function (err, str) {
          assert.ifError(err)
          assert.strictEqual(str, string)
          done()
        }
      )
    })

    it('should handle encoding as options string', function (done) {
      getRawBody(createStream(), 'utf-8', function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, string)
        done()
      })
    })

    it('should decode codepage string', function (done) {
      const stream = createStream(Buffer.from('bf43f36d6f20657374e1733f', 'hex'))
      const string = '¿Cómo estás?'
      getRawBody(stream, 'iso-8859-1', function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, string)
        done()
      })
    })

    it('should decode UTF-8 string', function (done) {
      const stream = createStream(Buffer.from('c2bf43c3b36d6f20657374c3a1733f', 'hex'))
      const string = '¿Cómo estás?'
      getRawBody(stream, 'utf-8', function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, string)
        done()
      })
    })

    it('should decode UTF-16 string (LE BOM)', function (done) {
      // BOM makes this LE
      const stream = createStream(Buffer.from('fffebf004300f3006d006f002000650073007400e10073003f00', 'hex'))
      const string = '¿Cómo estás?'
      getRawBody(stream, 'utf-16', function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, string)
        done()
      })
    })

    it('should decode UTF-16 string (BE BOM)', function (done) {
      // BOM makes this BE
      const stream = createStream(Buffer.from('feff00bf004300f3006d006f002000650073007400e10073003f', 'hex'))
      const string = '¿Cómo estás?'
      getRawBody(stream, 'utf-16', function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, string)
        done()
      })
    })

    it('should decode UTF-16LE string', function (done) {
      // UTF-16LE is different from UTF-16 due to BOM behavior
      const stream = createStream(Buffer.from('bf004300f3006d006f002000650073007400e10073003f00', 'hex'))
      const string = '¿Cómo estás?'
      getRawBody(stream, 'utf-16le', function (err, str) {
        assert.ifError(err)
        assert.strictEqual(str, string)
        done()
      })
    })

    // Not upstream's: raw-body 3.0.2 decodes this with iconv-lite. Express
    // decodes with Node.js's TextDecoder (src/charset.ts), which has no utf-32
    it('should not decode UTF-32 string (LE BOM)', function (done) {
      // BOM makes this LE
      const stream = createStream(
        Buffer.from(
          'fffe0000bf00000043000000f30000006d0000006f00000020000000650000007300000074000000e1000000730000003f000000',
          'hex'
        )
      )
      getRawBody(stream, 'utf-32', function (err) {
        assert.ok(err)
        assert.strictEqual(err.status, 415)
        assert.strictEqual(err.type, 'encoding.unsupported')
        done()
      })
    })

    // Not upstream's: raw-body 3.0.2 decodes this with iconv-lite. Express
    // decodes with Node.js's TextDecoder (src/charset.ts), which has no utf-32
    it('should not decode UTF-32 string (BE BOM)', function (done) {
      // BOM makes this BE
      const stream = createStream(
        Buffer.from(
          '0000feff000000bf00000043000000f30000006d0000006f00000020000000650000007300000074000000e1000000730000003f',
          'hex'
        )
      )
      getRawBody(stream, 'utf-32', function (err) {
        assert.ok(err)
        assert.strictEqual(err.status, 415)
        assert.strictEqual(err.type, 'encoding.unsupported')
        done()
      })
    })

    it('should correctly calculate the expected length', function (done) {
      const stream = createStream(Buffer.from('{"test":"å"}'))

      getRawBody(
        stream,
        {
          encoding: 'utf-8',
          length: 13
        },
        done
      )
    })
  })

  it('should work on streams1 stream', function (done) {
    const stream = new EventEmitter()

    getRawBody(
      stream,
      {
        encoding: true,
        length: 19
      },
      function (err, value) {
        assert.ifError(err)
        assert.strictEqual(value, 'foobar,foobaz,yay!!')
        done()
      }
    )

    process.nextTick(function () {
      stream.emit('data', 'foobar,')
      stream.emit('data', 'foobaz,')
      stream.emit('data', 'yay!!')
      stream.emit('end')
    })
  })
})

describe('stream flowing', function () {
  describe('when limit lower then length', function () {
    it('should stop the steam flow', function (done) {
      const stream = createInfiniteStream()

      getRawBody(
        stream,
        {
          limit: defaultLimit,
          length: defaultLimit * 2
        },
        function (err, body) {
          assert.ok(err)
          assert.strictEqual(err.type, 'entity.too.large')
          assert.strictEqual(err.message, 'request entity too large')
          assert.strictEqual(err.statusCode, 413)
          assert.strictEqual(err.length, defaultLimit * 2)
          assert.strictEqual(err.limit, defaultLimit)
          assert.strictEqual(body, undefined)
          assert.ok(stream.isPaused)

          done()
        }
      )
    })

    it('should halt flowing stream', function (done) {
      const stream = createInfiniteStream(true)
      const dest = createBlackholeStream()

      // pipe the stream
      stream.pipe(dest)

      getRawBody(
        stream,
        {
          limit: defaultLimit * 2,
          length: defaultLimit
        },
        function (err, body) {
          assert.ok(err)
          assert.strictEqual(err.type, 'entity.too.large')
          assert.strictEqual(err.message, 'request entity too large')
          assert.strictEqual(err.statusCode, 413)
          assert.strictEqual(body, undefined)
          assert.ok(stream.isPaused)
          done()
        }
      )
    })
  })

  describe('when stream has encoding set', function () {
    it('should stop the steam flow', function (done) {
      const stream = createInfiniteStream()
      stream.setEncoding('utf8')

      getRawBody(
        stream,
        {
          limit: defaultLimit
        },
        function (err) {
          assert.ok(err)
          assert.strictEqual(err.type, 'stream.encoding.set')
          assert.strictEqual(err.message, 'stream encoding should not be set')
          assert.strictEqual(err.statusCode, 500)
          assert.ok(stream.isPaused)

          done()
        }
      )
    })
  })

  describe('when stream has limit', function () {
    it('should stop the steam flow', function (done) {
      const stream = createInfiniteStream()

      getRawBody(
        stream,
        {
          limit: defaultLimit
        },
        function (err) {
          assert.ok(err)
          assert.strictEqual(err.type, 'entity.too.large')
          assert.strictEqual(err.statusCode, 413)
          assert.ok(err.received > defaultLimit)
          assert.strictEqual(err.limit, defaultLimit)
          assert.ok(stream.isPaused)

          done()
        }
      )
    })
  })

  describe('when stream has limit', function () {
    it('should stop the steam flow', function (done) {
      const stream = createInfiniteStream()

      getRawBody(stream, function (err) {
        assert.ok(err)
        assert.strictEqual(err.message, 'BOOM')
        assert.ok(stream.isPaused)

        done()
      })

      setTimeout(function () {
        stream.emit('error', new Error('BOOM'))
      }, 500)
    })
  })
})

describe('using http streams', function () {
  it('should read body streams', function (done) {
    const server = createServer(function onRequest(req, res) {
      getRawBody(req, { length: req.headers['content-length'] }, function (err, body) {
        if (err) {
          req.resume()
          res.statusCode = 500
          return res.end(err.message)
        }

        res.end(body)
      })
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const client = http.request({ method: 'POST', port: addr.port })

      client.end('hello, world!')

      client.on('response', function onResponse(res) {
        getRawBody(res, { encoding: true }, function (err, str) {
          server.close(function onClose() {
            assert.ifError(err)
            assert.strictEqual(str, 'hello, world!')
            done()
          })
        })
      })
    })
  })

  it('should throw if stream encoding is set', function (done) {
    const server = createServer(function onRequest(req, res) {
      req.setEncoding('utf8')
      getRawBody(req, { length: req.headers['content-length'] }, function (err, body) {
        if (err) {
          req.resume()
          res.statusCode = 500
          return res.end(err.message)
        }

        res.end(body)
      })
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const client = http.request({ method: 'POST', port: addr.port })

      client.end('hello, world!')

      client.on('response', function onResponse(res) {
        getRawBody(res, { encoding: true }, function (err, str) {
          server.close(function onClose() {
            assert.ifError(err)
            assert.strictEqual(str, 'stream encoding should not be set')
            done()
          })
        })
      })
    })
  })

  it('should throw if stream is not readable', function (done) {
    const server = createServer(function onRequest(req, res) {
      getRawBody(req, { length: req.headers['content-length'] }, function (err) {
        if (err) {
          req.resume()
          res.statusCode = 500
          res.end(err.message)
          return
        }

        getRawBody(req, { length: req.headers['content-length'] }, function (err) {
          if (err) {
            res.statusCode = 500
            res.end(`[${err.type}] ${err.message}`)
          } else {
            res.statusCode = 200
            res.end()
          }
        })
      })
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const client = http.request({ method: 'POST', port: addr.port })

      client.end('hello, world!')

      client.on('response', function onResponse(res) {
        getRawBody(res, { encoding: true }, function (err, str) {
          server.close(function onClose() {
            assert.ifError(err)
            assert.strictEqual(str, '[stream.not.readable] stream is not readable')
            done()
          })
        })
      })
    })
  })

  it('should throw if connection ends', function (done) {
    let socket
    const server = createServer(function onRequest(req) {
      getRawBody(req, { length: req.headers['content-length'] }, function (err) {
        server.close()
        assert.ok(err)
        assert.strictEqual(err.code, 'ECONNABORTED')
        assert.strictEqual(err.expected, 50)
        assert.strictEqual(err.message, 'request aborted')
        assert.strictEqual(err.received, 10)
        assert.strictEqual(err.status, 400)
        assert.strictEqual(err.type, 'request.aborted')
        done()
      })

      setTimeout(socket.destroy.bind(socket), 10)
    })

    server.listen(function onListen() {
      socket = connect((server.address() as AddressInfo).port, function () {
        socket.write('POST / HTTP/1.0\r\n')
        socket.write('Connection: keep-alive\r\n')
        socket.write('Content-Length: 50\r\n')
        socket.write('\r\n')
        socket.write('testing...')
      })
    })
  })
})

describe('using http2 streams', function () {
  it('should read from compatibility api', function (done) {
    const server = createHttp2Server(function onRequest(req, res) {
      getRawBody(req, { length: req.headers['content-length'] }, function (err, body) {
        if (err) {
          req.resume()
          res.statusCode = 500
          return res.end(err.message)
        }

        res.end(body)
      })
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const session = http2.connect(`http://localhost:${addr.port}`)
      const request = session.request({ ':method': 'POST', ':path': '/' })

      request.end('hello, world!')

      request.on('response', function onResponse(headers) {
        getRawBody(request, { encoding: true }, function (err, str) {
          http2close(server, session, function onClose() {
            assert.ifError(err)
            assert.strictEqual(headers[':status'], 200)
            assert.strictEqual(str, 'hello, world!')
            done()
          })
        })
      })
    })
  })

  it('should read body streams', function (done) {
    const server = createHttp2Server()

    server.on('stream', function onStream(stream, headers) {
      getRawBody(stream, { length: headers['content-length'] }, function (err, body) {
        if (err) {
          stream.resume()
          stream.respond({ ':status': 500 })
          stream.end(err.message)
          return
        }

        stream.end(body)
      })
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const session = http2.connect(`http://localhost:${addr.port}`)
      const request = session.request({ ':method': 'POST', ':path': '/' })

      request.end('hello, world!')

      request.on('response', function onResponse(headers) {
        getRawBody(request, { encoding: true }, function (err, str) {
          http2close(server, session, function onClose() {
            assert.ifError(err)
            assert.strictEqual(headers[':status'], 200)
            assert.strictEqual(str, 'hello, world!')
            done()
          })
        })
      })
    })
  })

  it('should throw if stream encoding is set', function (done) {
    const server = createHttp2Server(function onRequest(req, res) {
      req.setEncoding('utf8')
      getRawBody(req, { length: req.headers['content-length'] }, function (err, body) {
        if (err) {
          req.resume()
          res.statusCode = 500
          return res.end(err.message)
        }

        res.end(body)
      })
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const session = http2.connect(`http://localhost:${addr.port}`)
      const request = session.request({ ':method': 'POST', ':path': '/' })

      request.end('hello, world!')

      request.on('response', function onResponse(headers) {
        getRawBody(request, { encoding: true }, function (err, str) {
          http2close(server, session, function onClose() {
            assert.ifError(err)
            assert.strictEqual(headers[':status'], 500)
            assert.strictEqual(str, 'stream encoding should not be set')
            done()
          })
        })
      })
    })
  })

  it('should throw if connection ends', function (done) {
    let socket
    const server = createHttp2Server(function onRequest(req) {
      getRawBody(req, { length: req.headers['content-length'] }, function (err) {
        server.close()
        assert.ok(err)
        assert.strictEqual(err.code, 'ECONNABORTED')
        assert.strictEqual(err.expected, 50)
        assert.strictEqual(err.message, 'request aborted')
        assert.strictEqual(err.received, 10)
        assert.strictEqual(err.status, 400)
        assert.strictEqual(err.type, 'request.aborted')
        done()
      })

      setTimeout(socket.destroy.bind(socket), 10)
    })

    server.listen(function onListen() {
      const addr = server.address() as AddressInfo
      const session = http2.connect(`http://localhost:${addr.port}`, {
        createConnection: function (authority) {
          socket = connect(authority.port, authority.hostname)
          return socket
        }
      })
      // the session errors when its socket is destroyed
      session.on('error', function () {})

      const request = session.request({
        ':method': 'POST',
        ':path': '/',
        'content-length': '50'
      })
      request.on('error', function () {})

      request.write('testing...')
    })
  })
})

describe('using native streams', function () {
  it('should read contents', function (done) {
    const stream = createStream(Buffer.from('hello, streams!'))

    getRawBody(stream, function (err, buf) {
      assert.ifError(err)
      assert.strictEqual(buf.toString(), 'hello, streams!')
      done()
    })
  })

  it('should read pre-buffered contents', function (done) {
    const stream = createStream(Buffer.from('hello, streams!'))
    stream.push('oh, ')

    getRawBody(stream, function (err, buf) {
      assert.ifError(err)
      assert.strictEqual(buf.toString(), 'oh, hello, streams!')
      done()
    })
  })

  it('should stop the stream on limit', function (done) {
    const stream = createStream(Buffer.from('hello, streams!'))

    getRawBody(stream, { limit: 2 }, function (err) {
      assert.ok(err)
      assert.strictEqual(err.status, 413)
      assert.strictEqual(err.limit, 2)
      process.nextTick(done)
    })
  })

  it('should throw if stream is not readable', function (done) {
    const stream = createStream(Buffer.from('hello, streams!'))

    stream.resume()
    stream.on('end', function () {
      getRawBody(stream, function (err) {
        assert.ok(err)
        assert.strictEqual(err.status, 500)
        assert.strictEqual(err.type, 'stream.not.readable')
        assert.strictEqual(err.message, 'stream is not readable')
        process.nextTick(done)
      })
    })
  })
})

describe("cases 3.0.2's tests leave out", function () {
  it('should pass on an error thrown while reading the encoding', function (done) {
    const boom = new Error('boom')
    const encoding = {
      toString: function () {
        throw boom
      }
    }

    getRawBody(createStream(Buffer.from('x')), { encoding: encoding }, function (err) {
      assert.strictEqual(err, boom)
      done()
    })
  })

  it('should call back after returning, for an error found before reading', function (done) {
    const stream: any = new EventEmitter()
    stream.readable = false
    let returned = false

    getRawBody(stream, function (err) {
      assert.strictEqual(err.type, 'stream.not.readable')
      assert.strictEqual(returned, true)
      done()
    })
    returned = true
  })

  it('should ignore data emitted to a listener after the end', function (done) {
    // the first 'data' listener ends the stream, before raw-body's runs
    const stream = new EventEmitter()
    stream.on('data', function () {
      stream.emit('end')
    })

    getRawBody(stream, function (err, buf) {
      assert.ifError(err)
      assert.strictEqual(buf.length, 0)
      done()
    })

    stream.emit('data', Buffer.from('ignored'))
  })

  it('should ignore an abort after the end', function (done) {
    const stream = new EventEmitter()
    stream.on('aborted', function () {
      stream.emit('end')
    })

    getRawBody(stream, { encoding: true }, function (err, str) {
      assert.ifError(err)
      assert.strictEqual(str, '')
      done()
    })

    stream.emit('aborted')
  })

  it('should ignore an end after an abort', function (done) {
    const stream = new EventEmitter()
    stream.on('end', function () {
      stream.emit('aborted')
    })

    getRawBody(stream, function (err, buf) {
      assert.strictEqual(err.type, 'request.aborted')
      assert.strictEqual(buf, undefined)
      done()
    })

    stream.emit('end')
  })
})

describe('unpiping a stream without unpipe()', function () {
  // as unpipe 1.0.0 does: the 'close' listeners named cleanup or onclose
  // are called, if a 'data' listener is named ondata

  it('should undo a legacy pipe() on error', function (done) {
    const stream = new Stream()
    const dest = createBlackholeStream()
    stream.pipe(dest)
    assert.deepStrictEqual(
      stream.listeners('close').map((fn) => fn.name),
      ['onclose', 'cleanup']
    )

    getRawBody(stream, { limit: 1 }, function (err) {
      assert.strictEqual(err.type, 'entity.too.large')
      // legacy pipe()'s onclose destroys the destination, and its cleanup
      // removes its listeners
      assert.strictEqual(dest.destroyed, true)
      assert.deepStrictEqual(stream.listeners('data'), [])
      assert.deepStrictEqual(stream.listeners('close'), [])
      done()
    })

    stream.emit('data', Buffer.from('ab'))
  })

  it('should call only the listeners named cleanup or onclose', function (done) {
    const stream = new EventEmitter()
    const calls = []
    stream.on('data', function ondata() {})
    stream.on('close', function other() {
      calls.push('other')
    })
    stream.on('close', function cleanup() {
      calls.push(['cleanup', this === stream])
    })
    stream.on('close', function onclose() {
      calls.push(['onclose', this === stream])
    })

    getRawBody(stream, function (err) {
      assert.strictEqual(err.message, 'boom')
      assert.deepStrictEqual(calls, [
        ['cleanup', true],
        ['onclose', true]
      ])
      done()
    })

    stream.emit('error', new Error('boom'))
  })

  it('should call no listener without one named ondata', function (done) {
    const stream = new EventEmitter()
    const calls = []
    stream.on('data', function other() {})
    stream.on('close', function cleanup() {
      calls.push('cleanup')
    })

    getRawBody(stream, function (err) {
      assert.strictEqual(err.message, 'boom')
      assert.deepStrictEqual(calls, [])
      done()
    })

    stream.emit('error', new Error('boom'))
  })

  it('should call unpipe() where there is one', function (done) {
    const stream: any = new EventEmitter()
    const calls = []
    stream.on('data', function ondata() {})
    stream.on('close', function cleanup() {
      calls.push('cleanup')
    })
    stream.unpipe = function (...args) {
      calls.push(['unpipe', args.length, this === stream])
    }

    getRawBody(stream, function (err) {
      assert.strictEqual(err.message, 'boom')
      assert.deepStrictEqual(calls, [['unpipe', 0, true]])
      done()
    })

    stream.emit('error', new Error('boom'))
  })
})

function checkBuffer(buf) {
  assert.ok(Buffer.isBuffer(buf))
  assert.strictEqual(buf.length, length)
  assert.strictEqual(buf.toString('utf8'), string)
}

function checkString(str) {
  assert.ok(typeof str === 'string')
  assert.strictEqual(str, string)
}

function createStream(buf?) {
  if (!buf) return fs.createReadStream(file)

  const stream = new Readable()
  stream._read = function () {
    stream.push(buf)
    stream.push(null)
  }

  return stream
}

function throwExpectedError() {
  throw new Error('expected error')
}

function createChunk() {
  const base = Math.random().toString(32)
  const KB_4 = 32 * 4
  const KB_8 = KB_4 * 2
  const KB_16 = KB_8 * 2
  const KB_64 = KB_16 * 4

  const rand = Math.random()
  if (rand < 0.25) {
    return base.repeat(KB_4)
  } else if (rand < 0.5) {
    return base.repeat(KB_8)
  } else if (rand < 0.75) {
    return base.repeat(KB_16)
  } else {
    return base.repeat(KB_64)
  }
}

function createBlackholeStream() {
  const stream = new Writable()
  stream._write = function (chunk, encoding, cb) {
    cb()
  }

  return stream
}

function createInfiniteStream(paused?) {
  const stream = new Readable()
  infinite.add(stream)
  stream._read = function () {
    const rand = 2 + Math.floor(Math.random() * 10)

    setTimeout(function () {
      for (let i = 0; i < rand; i++) {
        stream.push(createChunk())
      }
    }, 100)
  }

  // track paused state for tests
  ;(stream as any).isPaused = false
  stream.on('pause', function () {
    this.isPaused = true
  })
  stream.on('resume', function () {
    this.isPaused = false
  })

  // immediately put the stream in flowing mode
  if (!paused) {
    stream.resume()
  }

  return stream
}

function createServer(listener) {
  const server = http.createServer(listener)
  servers.add(server)
  return server
}

function createHttp2Server(listener?) {
  const server = http2.createServer(listener)
  servers.add(server)
  return server
}

function connect(...args: [any, any?]) {
  const socket = net.connect(...args)
  sockets.add(socket)
  return socket
}

function http2close(server, session, callback) {
  session.close(onSessionClose)

  function onServerClose() {
    callback()
  }

  function onSessionClose() {
    server.close(onServerClose)
  }
}
