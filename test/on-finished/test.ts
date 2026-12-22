// on-finished 2.4.2's test suite, on node:test. AsyncLocalStorage is on
// every Node.js the fork runs on, so its tests always run. Servers are
// made with createServer() and raw client sockets with connect(), and
// after each test the client sockets are destroyed (one that never reads
// would otherwise stay open after the server closes), and, if the test
// failed, the servers are closed (a failed assertion would otherwise leave
// its server listening, and the run waiting for it).

import assert from 'node:assert'
import asyncHooks from 'node:async_hooks'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import net from 'node:net'
import onFinished from '../../lib/on-finished'

const servers = new Set<http.Server>()
const sockets = new Set<net.Socket>()
const accepted = new Set<net.Socket>()

// Express's copy: mocha's `this.currentTest.state` (test/support/vitest-setup.js)
// where the fork reads node:test's `t.passed`
afterEach(function () {
  for (const socket of sockets) socket.destroy()
  sockets.clear()
  // a test that passed has closed its server
  if (this.currentTest.state !== 'passed') {
    for (const server of servers) {
      server.closeAllConnections()
      if (server.listening) server.close()
    }
    // the sockets of CONNECT and Upgrade requests, which the server no
    // longer tracks
    for (const socket of accepted) socket.destroy()
  }
  servers.clear()
  accepted.clear()
})

describe('onFinished(res, listener)', function () {
  it('should invoke listener given an unknown object', function (done) {
    onFinished({}, done)
  })

  describe('when the response finishes', function () {
    it('should fire the callback', function (done) {
      const server = createServer(function (req, res) {
        onFinished(res, done)
        setTimeout(res.end.bind(res), 0)
      })

      sendGet(server)
    })

    it('should include the response object', function (done) {
      const server = createServer(function (req, res) {
        onFinished(res, function (err, msg) {
          assert.ok(!err)
          assert.strictEqual(msg, res)
          done()
        })
        setTimeout(res.end.bind(res), 0)
      })

      sendGet(server)
    })

    describe('when called after finish', function () {
      it('should fire when called after finish', function (done) {
        const server = createServer(function (req, res) {
          onFinished(res, function () {
            onFinished(res, done)
          })
          setTimeout(res.end.bind(res), 0)
        })

        sendGet(server)
      })

      describe('when async local storage', function () {
        it('should presist store in callback', function (done) {
          const asyncLocalStorage = new asyncHooks.AsyncLocalStorage<any>()
          const store = { foo: 'bar' }

          const server = createServer(function (req, res) {
            onFinished(res, function () {
              asyncLocalStorage.run(store, function () {
                onFinished(res, function () {
                  assert.strictEqual(asyncLocalStorage.getStore().foo, 'bar')
                  done()
                })
              })
            })
            setTimeout(res.end.bind(res), 0)
          })

          sendGet(server)
        })
      })
    })

    describe('when async local storage', function () {
      it('should presist store in callback', function (done) {
        const asyncLocalStorage = new asyncHooks.AsyncLocalStorage<any>()
        const store = { foo: 'bar' }

        const server = createServer(function (req, res) {
          asyncLocalStorage.run(store, function () {
            onFinished(res, function () {
              assert.strictEqual(asyncLocalStorage.getStore().foo, 'bar')
              done()
            })
          })
          setTimeout(res.end.bind(res), 0)
        })

        sendGet(server)
      })
    })
  })

  describe('when using keep-alive', function () {
    it('should fire for each response', function (done) {
      let called = false
      const server = createServer(function (req, res) {
        onFinished(res, function () {
          if (called) {
            socket.end()
            server.close()
            done(called !== req ? null : new Error('fired twice on same req'))
            return
          }

          called = req

          writeRequest(socket)
        })

        res.end()
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this)
        })
      })
    })
  })

  describe('when requests pipelined', function () {
    it('should fire for each request', function (done) {
      let count = 0
      const responses = []
      const server = createServer(function (req, res) {
        responses.push(res)

        onFinished(res, function (err) {
          assert.ifError(err)
          assert.strictEqual(responses[0], res)
          responses.shift()

          if (responses.length === 0) {
            socket.end()
            return
          }

          responses[0].end('response b')
        })

        onFinished(req, function (err) {
          assert.ifError(err)

          if (++count !== 2) {
            return
          }

          assert.strictEqual(responses.length, 2)
          responses[0].end('response a')
        })

        if (responses.length === 1) {
          // second request
          writeRequest(socket)
        }

        req.resume()
      })
      let socket

      server.listen(function () {
        let data = ''
        socket = connect(this.address().port, function () {
          writeRequest(this)
        })

        socket.on('data', function (chunk) {
          data += chunk.toString('binary')
        })
        socket.on('end', function () {
          assert.ok(/response a/.test(data))
          assert.ok(/response b/.test(data))
          server.close(done)
        })
      })
    })
  })

  describe('when response errors', function () {
    it('should fire with error', function (done) {
      const server = createServer(function (req, res) {
        onFinished(res, function (err) {
          assert.ok(err)
          server.close(done)
        })

        socket.on('error', noop)
        socket.write('W')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })

    it('should include the response object', function (done) {
      const server = createServer(function (req, res) {
        onFinished(res, function (err, msg) {
          assert.ok(err)
          assert.strictEqual(msg, res)
          server.close(done)
        })

        socket.on('error', noop)
        socket.write('W')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })
  })

  describe('when the response aborts', function () {
    it('should execute the callback', function (done) {
      let client
      const server = createServer(function (req, res) {
        onFinished(res, close(server, done))
        setTimeout(client.abort.bind(client), 0)
      })
      server.listen(function () {
        const port = this.address().port
        client = http.get('http://127.0.0.1:' + port)
        client.on('error', noop)
      })
    })
  })

  describe('when calling many times on same response', function () {
    it('should not print warnings', function (done) {
      const server = createServer(function (req, res) {
        const stderr = captureStderr(function () {
          for (let i = 0; i < 400; i++) {
            onFinished(res, noop)
          }
        })

        onFinished(res, done)
        assert.strictEqual(stderr, '')
        res.end()
      })

      server.listen(function () {
        const port = this.address().port
        http.get('http://127.0.0.1:' + port, function (res) {
          res.resume()
          res.on('end', server.close.bind(server))
        })
      })
    })
  })
})

describe('isFinished(res)', function () {
  describe('when response is invalid', function () {
    it('should throw TypeError for null and undefined', function () {
      ;[null, undefined].forEach(function (value) {
        assert.throws(function () {
          onFinished.isFinished(value)
        }, TypeError)
      })
    })

    it('should return undefined for unknown object, number, string, and boolean', function () {
      ;[{}, 123, 'string', true, false].forEach(function (value) {
        assert.strictEqual(onFinished.isFinished(value), undefined)
      })
    })
  })

  it('should be false before response finishes', function (done) {
    const server = createServer(function (req, res) {
      assert.ok(!onFinished.isFinished(res))
      res.end()
      done()
    })

    sendGet(server)
  })

  it('should be true after response finishes', function (done) {
    const server = createServer(function (req, res) {
      onFinished(res, function (err) {
        assert.ifError(err)
        assert.ok(onFinished.isFinished(res))
        done()
      })

      res.end()
    })

    sendGet(server)
  })

  describe('when requests pipelined', function () {
    it('should have correct state when socket shared', function (done) {
      let count = 0
      const responses = []
      const server = createServer(function (req, res) {
        responses.push(res)

        onFinished(req, function (err) {
          assert.ifError(err)

          if (++count !== 2) {
            return
          }

          assert.ok(!onFinished.isFinished(responses[0]))
          assert.ok(!onFinished.isFinished(responses[1]))

          responses[0].end()
          responses[1].end()
          socket.end()
          server.close(done)
        })

        if (responses.length === 1) {
          // second request
          writeRequest(socket)
        }

        req.resume()
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this)
        })
      })
    })

    it('should handle aborted requests', function (done) {
      let count = 0
      let requests = 0
      const server = createServer(function (req, res) {
        requests++

        onFinished(req, function (err) {
          switch (++count) {
            case 1:
              assert.ifError(err)
              // abort the socket
              socket.on('error', noop)
              socket.destroy()
              break
            case 2:
              server.close(done)
              break
          }
        })

        req.resume()

        if (requests === 1) {
          // second request
          writeRequest(socket, true)
        }
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this)
        })
      })
    })
  })

  describe('when response errors', function () {
    it('should return true', function (done) {
      const server = createServer(function (req, res) {
        onFinished(res, function (err) {
          assert.ok(err)
          assert.ok(onFinished.isFinished(res))
          server.close(done)
        })

        socket.on('error', noop)
        socket.write('W')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })
  })

  describe('when the response aborts', function () {
    it('should return true', function (done) {
      let client
      const server = createServer(function (req, res) {
        onFinished(res, function (err) {
          assert.ifError(err)
          assert.ok(onFinished.isFinished(res))
          server.close(done)
        })
        setTimeout(client.abort.bind(client), 0)
      })
      server.listen(function () {
        const port = this.address().port
        client = http.get('http://127.0.0.1:' + port)
        client.on('error', noop)
      })
    })
  })
})

describe('onFinished(req, listener)', function () {
  describe('when the request finishes', function () {
    it('should fire the callback', function (done) {
      const server = createServer(function (req, res) {
        onFinished(req, done)
        req.resume()
        setTimeout(res.end.bind(res), 0)
      })

      sendGet(server)
    })

    it('should include the request object', function (done) {
      const server = createServer(function (req, res) {
        onFinished(req, function (err, msg) {
          assert.ok(!err)
          assert.strictEqual(msg, req)
          done()
        })
        req.resume()
        setTimeout(res.end.bind(res), 0)
      })

      sendGet(server)
    })

    describe('when called after finish', function () {
      it('should fire when called after finish', function (done) {
        const server = createServer(function (req, res) {
          onFinished(req, function () {
            onFinished(req, done)
          })
          req.resume()
          setTimeout(res.end.bind(res), 0)
        })

        sendGet(server)
      })

      describe('when async local storage', function () {
        it('should presist store in callback', function (done) {
          const asyncLocalStorage = new asyncHooks.AsyncLocalStorage<any>()
          const store = { foo: 'bar' }

          const server = createServer(function (req, res) {
            onFinished(req, function () {
              asyncLocalStorage.run(store, function () {
                onFinished(req, function () {
                  assert.strictEqual(asyncLocalStorage.getStore().foo, 'bar')
                  done()
                })
              })
            })
            req.resume()
            setTimeout(res.end.bind(res), 0)
          })

          sendGet(server)
        })
      })
    })

    describe('when async local storage', function () {
      it('should presist store in callback', function (done) {
        const asyncLocalStorage = new asyncHooks.AsyncLocalStorage<any>()
        const store = { foo: 'bar' }

        const server = createServer(function (req, res) {
          asyncLocalStorage.run(store, function () {
            onFinished(req, function () {
              assert.strictEqual(asyncLocalStorage.getStore().foo, 'bar')
              done()
            })
          })
          req.resume()
          setTimeout(res.end.bind(res), 0)
        })

        sendGet(server)
      })
    })
  })

  describe('when using keep-alive', function () {
    it('should fire for each request', function (done) {
      let called = false
      const server = createServer(function (req, res) {
        let data = ''

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.strictEqual(data, 'A')

          if (called) {
            socket.end()
            server.close()
            done(called !== req ? null : new Error('fired twice on same req'))
            return
          }

          called = req

          res.end()
          writeRequest(socket, true)
        })

        req.setEncoding('utf8')
        req.on('data', function (str) {
          data += str
        })

        socket.write('1\r\nA\r\n')
        socket.write('0\r\n\r\n')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })
  })

  describe('when request errors', function () {
    it('should fire with error', function (done) {
      const server = createServer(function (req, res) {
        onFinished(req, function (err) {
          assert.ok(err)
          server.close(done)
        })

        socket.on('error', noop)
        socket.write('W')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })

    it('should include the request object', function (done) {
      const server = createServer(function (req, res) {
        onFinished(req, function (err, msg) {
          assert.ok(err)
          assert.strictEqual(msg, req)
          server.close(done)
        })

        socket.on('error', noop)
        socket.write('W')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })
  })

  describe('when requests pipelined', function () {
    it('should handle socket errors', function (done) {
      let count = 0
      const server = createServer(function (req) {
        const num = ++count

        onFinished(req, function (err) {
          assert.ok(err)
          if (!--wait) server.close(done)
        })

        if (num === 1) {
          // second request
          writeRequest(socket, true)
          req.pause()
        } else {
          // cause framing error in second request
          socket.write('W')
          req.resume()
        }
      })
      let socket
      let wait = 3

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this)
        })

        socket.on('close', function () {
          assert.strictEqual(count, 2)
          if (!--wait) server.close(done)
        })

        socket.resume()
      })
    })
  })

  describe('when the request aborts', function () {
    it('should execute the callback', function (done) {
      let client
      const server = createServer(function (req, res) {
        onFinished(req, close(server, done))
        setTimeout(client.abort.bind(client), 0)
      })
      server.listen(function () {
        const port = this.address().port
        client = http.get('http://127.0.0.1:' + port)
        client.on('error', noop)
      })
    })
  })

  describe('when calling many times on same request', function () {
    it('should not print warnings', function (done) {
      const server = createServer(function (req, res) {
        const stderr = captureStderr(function () {
          for (let i = 0; i < 400; i++) {
            onFinished(req, noop)
          }
        })

        onFinished(req, done)
        assert.strictEqual(stderr, '')
        res.end()
      })

      server.listen(function () {
        const port = this.address().port
        http.get('http://127.0.0.1:' + port, function (res) {
          res.resume()
          res.on('end', server.close.bind(server))
        })
      })
    })
  })

  describe('when CONNECT method', function () {
    it('should fire when request finishes', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })
      server.on('connect', function (req, socket, bodyHead) {
        const data = [bodyHead]

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.strictEqual(Buffer.concat(data).toString(), 'knock, knock')

          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'ping')
            socket.end('pong')
          })
          socket.write('HTTP/1.1 200 OK\r\n\r\n')
        })

        req.on('data', function (chunk) {
          data.push(chunk)
        })
      })

      server.listen(function () {
        client = http.request({
          hostname: '127.0.0.1',
          method: 'CONNECT',
          path: '127.0.0.1:80',
          port: this.address().port
        })
        client.on('connect', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end('knock, knock')
      })
    })

    it('should fire when called after finish', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })
      server.on('connect', function (req, socket, bodyHead) {
        const data = [bodyHead]

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.strictEqual(Buffer.concat(data).toString(), 'knock, knock')
          socket.write('HTTP/1.1 200 OK\r\n\r\n')
        })

        socket.on('data', function (chunk) {
          assert.strictEqual(chunk.toString(), 'ping')
          onFinished(req, function () {
            socket.end('pong')
          })
        })

        req.on('data', function (chunk) {
          data.push(chunk)
        })
      })

      server.listen(function () {
        client = http.request({
          hostname: '127.0.0.1',
          method: 'CONNECT',
          path: '127.0.0.1:80',
          port: this.address().port
        })
        client.on('connect', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end('knock, knock')
      })
    })
  })

  describe('when Upgrade request', function () {
    it('should fire when request finishes', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })
      server.on('upgrade', function (req, socket, bodyHead) {
        const data = [bodyHead]

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.strictEqual(Buffer.concat(data).toString(), 'knock, knock')

          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'ping')
            socket.end('pong')
          })
          socket.write('HTTP/1.1 101 Switching Protocols\r\n')
          socket.write('Connection: Upgrade\r\n')
          socket.write('Upgrade: Raw\r\n')
          socket.write('\r\n')
        })

        req.on('data', function (chunk) {
          data.push(chunk)
        })
      })

      server.listen(function () {
        client = http.request({
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'Raw'
          },
          hostname: '127.0.0.1',
          port: this.address().port
        })

        client.on('upgrade', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end('knock, knock')
      })
    })

    it('should fire when called after finish', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })
      server.on('upgrade', function (req, socket, bodyHead) {
        const data = [bodyHead]

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.strictEqual(Buffer.concat(data).toString(), 'knock, knock')

          socket.write('HTTP/1.1 101 Switching Protocols\r\n')
          socket.write('Connection: Upgrade\r\n')
          socket.write('Upgrade: Raw\r\n')
          socket.write('\r\n')
        })

        socket.on('data', function (chunk) {
          assert.strictEqual(chunk.toString(), 'ping')
          onFinished(req, function () {
            socket.end('pong')
          })
        })

        req.on('data', function (chunk) {
          data.push(chunk)
        })
      })

      server.listen(function () {
        client = http.request({
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'Raw'
          },
          hostname: '127.0.0.1',
          port: this.address().port
        })

        client.on('upgrade', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end('knock, knock')
      })
    })
  })
})

describe('isFinished(req)', function () {
  it('should return undefined for unknown object', function () {
    assert.strictEqual(onFinished.isFinished({}), undefined)
  })

  it('should be false before request finishes', function (done) {
    const server = createServer(function (req, res) {
      assert.ok(!onFinished.isFinished(req))
      req.resume()
      res.end()
      done()
    })

    sendGet(server)
  })

  it('should be true after request finishes', function (done) {
    const server = createServer(function (req, res) {
      onFinished(req, function (err) {
        assert.ifError(err)
        assert.ok(onFinished.isFinished(req))
        done()
      })

      req.resume()
      res.end()
    })

    sendGet(server)
  })

  describe('when request data buffered', function () {
    it('should be false before request finishes', function (done) {
      const server = createServer(function (req, res) {
        assert.ok(!onFinished.isFinished(req))

        req.pause()
        setTimeout(function () {
          assert.ok(!onFinished.isFinished(req))
          req.resume()
          res.end()
          done()
        }, 10)
      })

      sendGet(server)
    })
  })

  describe('when request errors', function () {
    it('should return true', function (done) {
      const server = createServer(function (req, res) {
        onFinished(req, function (err) {
          assert.ok(err)
          assert.ok(onFinished.isFinished(req))
          server.close(done)
        })

        socket.on('error', noop)
        socket.write('W')
      })
      let socket

      server.listen(function () {
        socket = connect(this.address().port, function () {
          writeRequest(this, true)
        })
      })
    })
  })

  describe('when the request aborts', function () {
    it('should return true', function (done) {
      let client
      const server = createServer(function (req, res) {
        onFinished(res, function (err) {
          assert.ifError(err)
          assert.ok(onFinished.isFinished(req))
          server.close(done)
        })
        setTimeout(client.abort.bind(client), 0)
      })
      server.listen(function () {
        const port = this.address().port
        client = http.get('http://127.0.0.1:' + port)
        client.on('error', noop)
      })
    })
  })

  describe('when CONNECT method', function () {
    it('should be true immediately', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })

      server.on('connect', function (req, socket, bodyHead) {
        assert.ok(onFinished.isFinished(req))
        assert.strictEqual(bodyHead.length, 0)
        req.resume()

        socket.on('data', function (chunk) {
          assert.strictEqual(chunk.toString(), 'ping')
          socket.end('pong')
        })
        socket.write('HTTP/1.1 200 OK\r\n\r\n')
      })

      server.listen(function () {
        client = http.request({
          hostname: '127.0.0.1',
          method: 'CONNECT',
          path: '127.0.0.1:80',
          port: this.address().port
        })

        client.on('connect', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end()
      })
    })

    it('should be true after request finishes', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })
      server.on('connect', function (req, socket, bodyHead) {
        const data = [bodyHead]

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.ok(onFinished.isFinished(req))
          assert.strictEqual(Buffer.concat(data).toString(), 'knock, knock')
          socket.write('HTTP/1.1 200 OK\r\n\r\n')
        })

        socket.on('data', function (chunk) {
          assert.strictEqual(chunk.toString(), 'ping')
          socket.end('pong')
        })

        req.on('data', function (chunk) {
          data.push(chunk)
        })
      })

      server.listen(function () {
        client = http.request({
          hostname: '127.0.0.1',
          method: 'CONNECT',
          path: '127.0.0.1:80',
          port: this.address().port
        })
        client.on('connect', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end('knock, knock')
      })
    })
  })

  describe('when Upgrade request', function () {
    it('should be true immediately', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })

      server.on('upgrade', function (req, socket, bodyHead) {
        assert.ok(onFinished.isFinished(req))
        assert.strictEqual(bodyHead.length, 0)
        req.resume()

        socket.on('data', function (chunk) {
          assert.strictEqual(chunk.toString(), 'ping')
          socket.end('pong')
        })
        socket.write('HTTP/1.1 101 Switching Protocols\r\n')
        socket.write('Connection: Upgrade\r\n')
        socket.write('Upgrade: Raw\r\n')
        socket.write('\r\n')
      })

      server.listen(function () {
        client = http.request({
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'Raw'
          },
          hostname: '127.0.0.1',
          port: this.address().port
        })

        client.on('upgrade', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end()
      })
    })

    it('should be true after request finishes', function (done) {
      let client
      const server = createServer(function (req, res) {
        res.statusCode = 405
        res.end()
      })
      server.on('upgrade', function (req, socket, bodyHead) {
        const data = [bodyHead]

        onFinished(req, function (err) {
          assert.ifError(err)
          assert.ok(onFinished.isFinished(req))
          assert.strictEqual(Buffer.concat(data).toString(), 'knock, knock')

          socket.write('HTTP/1.1 101 Switching Protocols\r\n')
          socket.write('Connection: Upgrade\r\n')
          socket.write('Upgrade: Raw\r\n')
          socket.write('\r\n')
        })

        socket.on('data', function (chunk) {
          assert.strictEqual(chunk.toString(), 'ping')
          socket.end('pong')
        })

        req.on('data', function (chunk) {
          data.push(chunk)
        })
      })

      server.listen(function () {
        client = http.request({
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'Raw'
          },
          hostname: '127.0.0.1',
          port: this.address().port
        })

        client.on('upgrade', function (res, socket, bodyHead) {
          socket.write('ping')
          socket.on('data', function (chunk) {
            assert.strictEqual(chunk.toString(), 'pong')
            socket.end()
            server.close(done)
          })
        })
        client.end('knock, knock')
      })
    })
  })
})

function captureStderr(fn) {
  const chunks = []
  const write = process.stderr.write

  process.stderr.write = function write(chunk, encoding) {
    chunks.push(Buffer.from(chunk, encoding))
  } as any

  try {
    fn()
  } finally {
    process.stderr.write = write
  }

  return Buffer.concat(chunks).toString('utf8')
}

function close(server, callback) {
  return function (error) {
    server.close(function (err) {
      callback(error || err)
    })
  }
}

function createServer(listener) {
  const server = http.createServer(listener)
  server.on('connection', (socket) => accepted.add(socket))
  servers.add(server)
  return server
}

function connect(port, callback) {
  const socket = net.connect(port, callback)
  sockets.add(socket)
  return socket
}

function noop() {}

function sendGet(server) {
  server.listen(function onListening() {
    const port = this.address().port
    http.get('http://127.0.0.1:' + port, function onResponse(res) {
      res.resume()
      res.on('end', server.close.bind(server))
    })
  })
}

function writeRequest(socket, chunked?) {
  socket.write('GET / HTTP/1.1\r\n')
  socket.write('Host: localhost\r\n')
  socket.write('Connection: keep-alive\r\n')

  if (chunked) {
    socket.write('Transfer-Encoding: chunked\r\n')
  }

  socket.write('\r\n')
}
