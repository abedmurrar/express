import express from '../'
import assert from 'node:assert'
import crypto from 'node:crypto'
import http from 'node:http'
import http2 from 'node:http2'
import https from 'node:https'
import stream from 'node:stream'
import request from 'supertest'
import type { AddressInfo } from 'node:net'

describe('app.listen()', function () {
  it('should wrap with an HTTP server', function (done) {
    const app = express()

    const server = app.listen(0, function () {
      server.close(done)
    })
  })
  it('should callback on HTTP server errors', function (done) {
    const app1 = express()
    const app2 = express()

    const server1 = app1.listen(0, function (err) {
      assert(!err)
      app2.listen((server1.address() as AddressInfo).port, function (err) {
        assert(err.code === 'EADDRINUSE')
        server1.close()
        done()
      })
    })
  })
  it('accepts port + hostname + backlog + callback', function (done) {
    const app = express()
    const server = app.listen(0, '127.0.0.1', 5, function () {
      const { address, port } = server.address() as AddressInfo
      assert.strictEqual(address, '127.0.0.1')
      assert(Number.isInteger(port) && port > 0)
      // backlog isn’t directly inspectable, but if no error was thrown
      // we know it was accepted.
      server.close(done)
    })
  })
  it('accepts just a callback (no args)', function (done) {
    const app = express()
    // same as app.listen(0, done)
    const server = app.listen()
    server.close(done)
  })

  it('should not invoke callback more than once', function (done) {
    const app = express()
    let count = 0
    const seen = []
    const server = app.listen(0, function () {
      count++
    })

    server.on('error', function (err) {
      seen.push(err.message)
    })
    server.once('listening', function () {
      server.emit('error', new Error('boom'))
      server.emit('listening')
      server.close(function (err) {
        assert.ifError(err)
        assert.strictEqual(count, 1)
        assert.deepStrictEqual(seen, ['boom'])
        done()
      })
    })
  })

  describe('the startup error listener', function () {
    // Node's own http.Server has 'listening' listeners of its own
    const NODE_LISTENING = http.createServer().listenerCount('listening')

    it('should be removed once the server is listening', function (done) {
      const app = express()
      const server = app.listen(0, '127.0.0.1', function () {
        const errors = server.listenerCount('error')
        const listening = server.listenerCount('listening')
        server.close(function (err) {
          assert.ifError(err)
          assert.strictEqual(errors, 0)
          assert.strictEqual(listening, NODE_LISTENING)
          done()
        })
      })
    })

    it('should not be added without a callback', function (done) {
      const app = express()
      const server = app.listen(0, '127.0.0.1')
      assert.strictEqual(server.listenerCount('error'), 0)
      server.on('listening', function () {
        server.close(done)
      })
    })

    it('should leave a later error to the server error listeners', function (done) {
      const app = express()
      const calls = []
      const server = app.listen(0, '127.0.0.1', function (err) {
        calls.push(err)
        server.on('error', function (err) {
          server.close(function () {
            assert.strictEqual(err.message, 'later failure')
            assert.deepStrictEqual(calls, [undefined])
            done()
          })
        })
        server.emit('error', new Error('later failure'))
      })
    })

    it('should not swallow a later error when the app has no error listener', function (done) {
      const app = express()
      const server = app.listen(0, '127.0.0.1', function () {
        const later = new Error('later failure')
        assert.throws(function () {
          server.emit('error', later)
        }, later)
        server.close(done)
      })
    })

    it('should not catch an EADDRINUSE from listening again', function (done) {
      const app = express()
      const server = app.listen(0, '127.0.0.1', function (err) {
        if (err) return done(err)
        server.close(function (err) {
          if (err) return done(err)
          const blocker = app.listen(0, '127.0.0.1', function (err) {
            if (err) return done(err)
            // first in line, so it counts the listeners before any other runs
            server.prependOnceListener('error', function (err) {
              const left = server.listenerCount('error')
              blocker.close(function (closeErr) {
                assert.ifError(closeErr)
                assert.strictEqual(err.code, 'EADDRINUSE')
                assert.strictEqual(left, 0)
                done()
              })
            })
            server.listen((blocker.address() as AddressInfo).port, '127.0.0.1')
          })
        })
      })
    })

    it('should pass a failed start to the callback and remove both listeners', function (done) {
      const app = express()
      const blocker = app.listen(0, '127.0.0.1', function () {
        const server = app.listen((blocker.address() as AddressInfo).port, '127.0.0.1', function (err) {
          const errors = server.listenerCount('error')
          const listening = server.listenerCount('listening')
          blocker.close(function () {
            assert.strictEqual(err.code, 'EADDRINUSE')
            assert.strictEqual(errors, 0)
            assert.strictEqual(listening, NODE_LISTENING)
            done()
          })
        })
      })
    })
  })

  it('server.address() gives a { address, port, family } object', function (done) {
    const app = express()
    const server = app.listen(0, () => {
      const addr = server.address() as AddressInfo
      assert(addr && typeof addr === 'object')
      assert.strictEqual(typeof addr.address, 'string')
      assert(Number.isInteger(addr.port) && addr.port > 0)
      assert(typeof addr.family === 'string')
      server.close(done)
    })
  })

  describe('req and res prototypes', function () {
    it('should make req and res with the app prototypes, with no swap', function (done) {
      const app = express()
      const setPrototypeOf = Object.setPrototypeOf
      let swaps = 0
      let made

      Object.setPrototypeOf = function (obj, proto) {
        if (proto === app.request || proto === app.response) swaps++
        return setPrototypeOf(obj, proto)
      }

      app.use(function (req, res) {
        Object.setPrototypeOf = setPrototypeOf
        res.json({
          made: made,
          swaps: swaps,
          req: Object.getPrototypeOf(req) === app.request,
          res: Object.getPrototypeOf(res) === app.response,
          reqInstance: req instanceof http.IncomingMessage,
          resInstance: res instanceof http.ServerResponse,
          reqConstructor: req.constructor === http.IncomingMessage,
          resConstructor: res.constructor === http.ServerResponse,
          app: req.app === app && res.app === app
        })
      })

      const server = app.listen(0, function () {
        // runs before the app, so it sees req and res as they were made
        server.prependListener('request', function (req, res) {
          made = Object.getPrototypeOf(req) === app.request && Object.getPrototypeOf(res) === app.response
        })

        request(server)
          .get('/')
          .expect(
            200,
            {
              made: true,
              swaps: 0,
              req: true,
              res: true,
              reqInstance: true,
              resInstance: true,
              reqConstructor: true,
              resConstructor: true,
              app: true
            },
            function (err) {
              Object.setPrototypeOf = setPrototypeOf
              server.close(function () {
                done(err)
              })
            }
          )
      })
    })

    it('should swap to a mounted app that adds to its request, and back to the parent', function (done) {
      const app = express()
      const blog = express()
      // 6.x: one that adds nothing keeps the parent's (test/fork-mounted-app.ts)
      Object.assign(blog.request, { mine: true })
      let seen = []

      function record(name, owner) {
        return function (req, res) {
          seen.push(
            name +
              ' ' +
              (Object.getPrototypeOf(req) === owner.request) +
              ' ' +
              (Object.getPrototypeOf(res) === owner.response) +
              ' ' +
              (req instanceof http.IncomingMessage && res instanceof http.ServerResponse)
          )
        }
      }

      blog.get('/', function (req, res, next) {
        record('blog', blog)(req, res)
        next()
      })
      blog.get('/fail', function (req, res, next) {
        record('blog', blog)(req, res)
        next(new Error('boom'))
      })

      app.use('/blog', blog)

      app.use(function (req, res) {
        record('app', app)(req, res)
        res.send(seen.join(', '))
      })

      app.use(function (err, req, res, next) {
        record('app error', app)(req, res)
        res.status(500).send(err.message + ': ' + seen.join(', '))
      })

      const server = app.listen(0, function () {
        request(server)
          .get('/blog')
          .expect(200, 'blog true true true, app true true true', function (err) {
            if (err) return server.close(() => done(err))
            seen = []
            request(server)
              .get('/blog/fail')
              .expect(500, 'boom: blog true true true, app error true true true', function (err) {
                server.close(function () {
                  done(err)
                })
              })
          })
      })
    })

    it('should see properties added to app.request and app.response after listen()', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.send(req.greeting() + ' ' + res.farewell())
      })

      const server = app.listen(0, function () {
        app.request.greeting = function () {
          return 'hello'
        }
        app.response.farewell = function () {
          return 'bye'
        }

        request(server)
          .get('/')
          .expect(200, 'hello bye', function (err) {
            server.close(function () {
              done(err)
            })
          })
      })
    })

    it('should use app.request and app.response replaced after listen()', function (done) {
      const app = express()
      const replacedRequest = Object.create(express.request, {
        app: { configurable: true, enumerable: true, writable: true, value: app },
        greeting: { value: 'hello' }
      })
      const replacedResponse = Object.create(express.response, {
        app: { configurable: true, enumerable: true, writable: true, value: app },
        farewell: { value: 'bye' }
      })

      app.use(function (req, res) {
        res.json({
          req: Object.getPrototypeOf(req) === replacedRequest,
          res: Object.getPrototypeOf(res) === replacedResponse,
          instances: req instanceof http.IncomingMessage && res instanceof http.ServerResponse,
          values: req.greeting + ' ' + res.farewell
        })
      })

      const server = app.listen(0, function () {
        app.request = replacedRequest
        app.response = replacedResponse

        request(server)
          .get('/')
          .expect(200, { req: true, res: true, instances: true, values: 'hello bye' }, function (err) {
            server.close(function () {
              done(err)
            })
          })
      })
    })

    it('should swap as before when app.request and app.response are not http objects at listen()', function (done) {
      const app = express()
      const request0 = app.request
      const response0 = app.response
      let made

      // @ts-expect-error not an http request, to test the swap
      app.request = {}
      // @ts-expect-error not an http response, to test the swap
      app.response = {}

      app.use(function (req, res) {
        res.json({
          made: made,
          req: Object.getPrototypeOf(req) === app.request,
          res: Object.getPrototypeOf(res) === app.response
        })
      })

      const server = app.listen(0, function () {
        app.request = request0
        app.response = response0

        server.prependListener('request', function (req, res) {
          made =
            Object.getPrototypeOf(req) === http.IncomingMessage.prototype &&
            Object.getPrototypeOf(res) === http.ServerResponse.prototype
        })

        request(server)
          .get('/')
          .expect(200, { made: true, req: true, res: true }, function (err) {
            server.close(function () {
              done(err)
            })
          })
      })
    })

    it('should swap as before when the app.request and app.response chains change after listen()', function (done) {
      const app = express()

      // The "Prototype" section of the overriding guide: stand-ins for
      // http.IncomingMessage and http.ServerResponse that work the same but
      // are other classes. Here they're set on this app's chains only.
      function copy(sources, base, extra?) {
        const obj = Object.create(base)
        sources.forEach(function (source) {
          Reflect.ownKeys(source).forEach(function (key) {
            if (key !== 'constructor' && !Object.hasOwn(obj, key)) {
              Object.defineProperty(obj, key, Object.getOwnPropertyDescriptor(source, key))
            }
          })
        })
        return Object.assign(obj, extra)
      }
      const fakeIncoming = copy([http.IncomingMessage.prototype], stream.Readable.prototype, { fake: 'req' })
      const fakeOutgoing = copy(
        [http.ServerResponse.prototype, http.OutgoingMessage.prototype],
        stream.Stream.prototype,
        {
          fake: 'res'
        }
      )

      app.use(function (req, res) {
        res.json({
          fakes: req.fake + ' ' + res.fake,
          req: Object.getPrototypeOf(req) === app.request,
          res: Object.getPrototypeOf(res) === app.response,
          instances: req instanceof http.IncomingMessage || res instanceof http.ServerResponse
        })
      })

      const server = app.listen(0, function () {
        Object.setPrototypeOf(app.request, copy([express.request], fakeIncoming))
        Object.setPrototypeOf(app.response, copy([express.response], fakeOutgoing))

        request(server)
          .get('/')
          .expect(200, { fakes: 'req res', req: true, res: true, instances: false }, function (err) {
            server.close(function () {
              done(err)
            })
          })
      })
    })

    it('should leave upgrade requests to the upgrade listener', function (done) {
      const app = express()

      app.get('/', function (req, res) {
        res.send('plain')
      })

      const server = app.listen(0, '127.0.0.1', function () {
        server.on('upgrade', function (req, socket) {
          assert.ok(req instanceof http.IncomingMessage)
          assert.strictEqual(req.headers.upgrade, 'test')
          socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: test\r\n\r\n')
        })

        http
          .request({
            port: (server.address() as AddressInfo).port,
            host: '127.0.0.1',
            headers: { connection: 'upgrade', upgrade: 'test' }
          })
          .on('upgrade', function (res, socket) {
            socket.destroy()
            assert.strictEqual(res.statusCode, 101)
            request(server)
              .get('/')
              .expect(200, 'plain', function (err) {
                server.close(function () {
                  done(err)
                })
              })
          })
          .on('error', done)
          .end()
      })
    })
  })

  describe('req and res prototypes on servers it did not make', function () {
    function checks(app) {
      return function (req, res) {
        res.json({
          req: Object.getPrototypeOf(req) === app.request,
          res: Object.getPrototypeOf(res) === app.response,
          reqInstance: req instanceof http.IncomingMessage,
          resInstance: res instanceof http.ServerResponse
        })
      }
    }

    const expected = { req: true, res: true, reqInstance: true, resInstance: true }

    it('should swap for http.createServer(app)', function (done) {
      const app = express()
      let made
      app.use(checks(app))

      const server = http.createServer(app)
      server.prependListener('request', function (req, res) {
        made =
          Object.getPrototypeOf(req) === http.IncomingMessage.prototype &&
          Object.getPrototypeOf(res) === http.ServerResponse.prototype
      })

      server.listen(0, function () {
        request(server)
          .get('/')
          .expect(200, expected, function (err) {
            server.close(function () {
              if (!err) assert.strictEqual(made, true)
              done(err)
            })
          })
      })
    })

    it('should swap for request(app) in supertest', function (done) {
      const app = express()
      app.use(checks(app))

      request(app).get('/').expect(200, expected, done)
    })

    it('should swap for https.createServer(options, app)', function (done) {
      const app = express()
      let made
      app.use(checks(app))

      // TLS with a pre-shared key needs no certificate
      const psk = crypto.randomBytes(32)
      const tls = { ciphers: 'PSK-AES128-GCM-SHA256', maxVersion: 'TLSv1.2' as const }
      const server = https.createServer(
        Object.assign(
          {
            pskCallback: function () {
              return psk
            }
          },
          tls
        ),
        app
      )
      server.prependListener('request', function (req, res) {
        made =
          Object.getPrototypeOf(req) === http.IncomingMessage.prototype &&
          Object.getPrototypeOf(res) === http.ServerResponse.prototype
      })

      server.listen(0, '127.0.0.1', function () {
        https
          .get(
            Object.assign(
              {
                host: '127.0.0.1',
                port: (server.address() as AddressInfo).port,
                pskCallback: function () {
                  return { psk: psk, identity: 'test' }
                },
                checkServerIdentity: function (): undefined {}
              },
              tls
            ),
            function (res) {
              let body = ''
              res.setEncoding('utf8')
              res.on('data', function (chunk) {
                body += chunk
              })
              res.on('end', function () {
                server.close(function () {
                  assert.strictEqual(res.statusCode, 200)
                  assert.deepStrictEqual(JSON.parse(body), expected)
                  assert.strictEqual(made, true)
                  done()
                })
              })
            }
          )
          .on('error', done)
      })
    })

    it('should give an http2 compatibility request prototypes made from the app ones (6.x)', function (done) {
      const app = express()
      let made

      // Express 5.3.0 swapped in app.request and app.response, which lost the
      // request's url and the response's methods (Http2ServerRequest and
      // Http2ServerResponse keep them on their prototypes). 6.x puts a
      // prototype with those members between them (src/http2.ts).
      app.use(function (req, res) {
        res.json({
          req: Object.getPrototypeOf(Object.getPrototypeOf(req)) === app.request,
          res: Object.getPrototypeOf(Object.getPrototypeOf(res)) === app.response,
          reqInstance: req instanceof http.IncomingMessage,
          resInstance: res instanceof http.ServerResponse
        })
      })
      const server = http2.createServer(app)
      server.prependListener('request', function (req) {
        made = Object.getPrototypeOf(req) === http2.Http2ServerRequest.prototype
      })

      server.listen(0, '127.0.0.1', function () {
        const client = http2.connect('http://127.0.0.1:' + (server.address() as AddressInfo).port)
        const stream = client.request({ ':path': '/' })
        let body = ''
        stream.setEncoding('utf8')
        stream.on('data', function (chunk) {
          body += chunk
        })
        stream.on('end', function () {
          client.close()
          server.close(function () {
            assert.deepStrictEqual(
              Object.assign({ made: made }, JSON.parse(body)),
              Object.assign({ made: true }, expected)
            )
            done()
          })
        })
        stream.end()
      })
    })
  })
})
