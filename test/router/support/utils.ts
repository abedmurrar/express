import assert from 'assert'
import finalhandler from '../../../lib/finalhandler'
import http from 'http'
import { METHODS } from 'node:http'
import request from 'supertest'
import { Buffer } from 'node:buffer'

const methods = METHODS.map((method) => method.toLowerCase())

export { assert }
export { createHitHandle }
export { createServer }
export { rawrequest }
export { request }
export { shouldHaveBody }
export { shouldNotHaveBody }
export { shouldHitHandle }
export { shouldNotHitHandle }
export { methods }
export { verb }

// Express 6.x (MIGRATING-6.md; pillarjs/router#129): routes and routers have
// a helper only for these methods, and method() for every other one.
const HELPERS = ['get', 'head', 'post', 'put', 'delete', 'options', 'trace', 'patch', 'query']

// What route[method] or router[method] was before 6.x: the method's helper,
// or method() with the method filled in.
function verb(target, method) {
  return HELPERS.includes(method) ? target[method].bind(target) : target.method.bind(target, method)
}

function createHitHandle(num) {
  const name = 'x-fn-' + String(num)
  return function hit(req, res, next) {
    res.setHeader(name, 'hit')
    next()
  }
}

function createServer(router) {
  return http.createServer(function onRequest(req, res) {
    router(req, res, finalhandler(req, res))
  })
}

function rawrequest(server) {
  const _headers = {}
  let _method
  let _path
  const _test: Record<string, any> = {}

  methods.forEach(function (method) {
    _test[method] = go.bind(null, method)
  })

  function expect(status, body, callback) {
    if (arguments.length === 2) {
      _headers[status.toLowerCase()] = body
      return this
    }

    let _server

    if (!server.address()) {
      _server = server.listen(0, onListening)
      return
    }

    onListening.call(server)

    function onListening() {
      const addr = this.address()
      const port = addr.port

      const req = http.request({
        host: '127.0.0.1',
        method: _method,
        path: _path,
        port
      })
      req.on('response', function (res) {
        let buf = ''

        res.setEncoding('utf8')
        res.on('data', function (s) {
          buf += s
        })
        res.on('end', function () {
          let err = null

          try {
            for (const key in _headers) {
              assert.equal(res.headers[key], _headers[key])
            }

            assert.equal(res.statusCode, status)
            assert.equal(buf, body)
          } catch (e) {
            err = e
          }

          if (_server) {
            _server.close()
          }

          callback(err)
        })
      })
      req.end()
    }
  }

  function go(method, path) {
    _method = method
    _path = path

    return {
      expect
    }
  }

  return _test
}

function shouldHaveBody(buf) {
  return function (res) {
    const body = !Buffer.isBuffer(res.body) ? Buffer.from(res.text) : res.body
    assert.ok(body, 'response has body')
    assert.strictEqual(body.toString('hex'), buf.toString('hex'))
  }
}

function shouldHitHandle(num) {
  const header = 'x-fn-' + String(num)
  return function (res) {
    assert.equal(res.headers[header], 'hit', 'should hit handle ' + num)
  }
}

function shouldNotHaveBody() {
  return function (res) {
    assert.ok(res.text === '' || res.text === undefined)
  }
}

function shouldNotHitHandle(num) {
  return shouldNotHaveHeader('x-fn-' + String(num))
}

function shouldNotHaveHeader(header) {
  return function (res) {
    assert.ok(!(header.toLowerCase() in res.headers), 'should not have header ' + header)
  }
}
