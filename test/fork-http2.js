'use strict'

// Not in Express 5.3.0's tests (discussions#407): the vendored router, send,
// serve-static and finalhandler behind Node's HTTP/2 compatibility API
// (http2.createServer, whose req and res are Http2ServerRequest and
// Http2ServerResponse). Each case runs the same handler on an HTTP/1.1 server
// and an HTTP/2 (h2c) server, sends the same request to both, and expects the
// same status, headers and body, and no warning from Node's HTTP/2 layer
// (which warns when a status message is set, for one). The headers HTTP/2
// forbids or sets itself (connection, keep-alive, transfer-encoding, date)
// are left out of the comparison, and so is a Content-Length that only the
// HTTP/1.1 response has: Node's HTTP/1.1 server adds one for res.end(data)
// when the handler set none, and its HTTP/2 layer ends the stream instead.

const assert = require('node:assert')
const http = require('node:http')
const http2 = require('node:http2')
const path = require('node:path')
const finalhandler = require('../lib/finalhandler')
const Router = require('../lib/router')
const send = require('../lib/send')
const serveStatic = require('../lib/serve-static')

const FIXTURES = path.join(__dirname, 'fixtures')
const PER_CONNECTION = ['connection', 'keep-alive', 'transfer-encoding', 'date']

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, '127.0.0.1', function () {
      resolve(server.address().port)
    })
  })
}

function close(server) {
  return new Promise(function (resolve) {
    server.close(resolve)
  })
}

function headersOf(raw) {
  const headers = {}
  for (const name of Object.keys(raw).sort()) {
    if (name[0] !== ':' && !PER_CONNECTION.includes(name)) headers[name] = raw[name]
  }
  return headers
}

function overHttp1(port, req) {
  return new Promise(function (resolve, reject) {
    const r = http.request(
      {
        host: '127.0.0.1',
        port,
        method: req.method || 'GET',
        path: req.path,
        headers: req.headers || {},
        agent: false
      },
      function (res) {
        let body = ''
        res.setEncoding('latin1')
        res.on('data', function (chunk) {
          body += chunk
        })
        res.on('end', function () {
          resolve({ status: res.statusCode, headers: headersOf(res.headers), body })
        })
      }
    )
    r.on('error', reject)
    r.end(req.body)
  })
}

function overHttp2(client, req) {
  return new Promise(function (resolve, reject) {
    const stream = client.request({ ':method': req.method || 'GET', ':path': req.path, ...req.headers })
    let head
    let body = ''
    stream.setEncoding('latin1')
    stream.on('response', function (headers) {
      head = headers
    })
    stream.on('data', function (chunk) {
      body += chunk
    })
    stream.on('end', function () {
      resolve({ status: head[':status'], headers: headersOf(head), body })
    })
    stream.on('error', reject)
    stream.end(req.body)
  })
}

// Runs `handler` on both servers, sends each request to both, and returns the
// HTTP/1.1 responses after checking the HTTP/2 ones are the same.
async function same(handler, requests) {
  const warnings = []
  function onWarning(warning) {
    warnings.push(warning.message)
  }
  process.on('warning', onWarning)

  const h1 = http.createServer(handler)
  const h2 = http2.createServer(handler)
  const [port1, port2] = await Promise.all([listen(h1), listen(h2)])
  const client = http2.connect('http://127.0.0.1:' + port2)
  const results = []

  try {
    for (const req of requests) {
      const one = await overHttp1(port1, req)
      const two = await overHttp2(client, req)
      if (!('content-length' in two.headers)) delete one.headers['content-length']
      assert.deepStrictEqual(two, one, (req.method || 'GET') + ' ' + req.path)
      results.push(one)
    }
  } finally {
    client.close()
    await Promise.all([close(h1), close(h2)])
    process.removeListener('warning', onWarning)
  }

  assert.deepStrictEqual(warnings, [])
  return results
}

function withRouter(build) {
  const router = new Router()
  build(router)
  return function (req, res) {
    router(req, res, finalhandler(req, res))
  }
}

describe('HTTP/2 (fork)', function () {
  describe('router', function () {
    it('matches routes and parameters, and runs the handlers in order', async function () {
      const handler = withRouter(function (router) {
        router.use(function (req, res, next) {
          res.setHeader('x-seen', req.method + ' ' + req.url)
          next()
        })
        router.get('/users/:id{/:tab}', function (req, res) {
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ params: req.params, url: req.url }))
        })
        router.route('/items/*rest').put(function (req, res) {
          res.end('put ' + req.params.rest.join('/'))
        })
      })
      const [user, tab, put] = await same(handler, [
        { path: '/users/7?x=1' },
        { path: '/users/7/posts' },
        { method: 'PUT', path: '/items/a/b', body: 'x' }
      ])
      assert.strictEqual(user.body, '{"params":{"id":"7"},"url":"/users/7?x=1"}')
      assert.strictEqual(tab.body, '{"params":{"id":"7","tab":"posts"},"url":"/users/7/posts"}')
      assert.strictEqual(put.body, 'put a/b')
    })

    it('answers HEAD from a GET route, and OPTIONS with the methods', async function () {
      const handler = withRouter(function (router) {
        router.get('/r', function (req, res) {
          res.setHeader('content-length', 2)
          res.end('ok')
        })
        router.post('/r', function (req, res) {
          res.end()
        })
      })
      const [head, options] = await same(handler, [
        { method: 'HEAD', path: '/r' },
        { method: 'OPTIONS', path: '/r' }
      ])
      assert.strictEqual(head.body, '')
      assert.strictEqual(options.headers.allow, 'GET, HEAD, POST')
    })

    it('mounts routers, and strips and restores the mount path', async function () {
      const handler = withRouter(function (router) {
        const inner = new Router({ mergeParams: true })
        inner.get('/:page', function (req, res) {
          res.end(req.baseUrl + ' ' + req.url + ' ' + JSON.stringify(req.params))
        })
        router.use('/blog/:lang', inner)
        router.use(function (req, res) {
          res.end('after ' + req.url)
        })
      })
      const [page, rest] = await same(handler, [{ path: '/blog/en/about?q=1' }, { path: '/blog/en' }])
      assert.strictEqual(page.body, '/blog/en /about?q=1 {"lang":"en","page":"about"}')
      assert.strictEqual(rest.body, 'after /blog/en')
    })

    it("sends finalhandler's 404, and 500 for an error, a rejected promise and a thrown one", async function () {
      const handler = withRouter(function (router) {
        router.get('/next', function (req, res, next) {
          next(Object.assign(new Error('teapot'), { status: 418 }))
        })
        router.get('/reject', function () {
          return Promise.reject(new Error('rejected'))
        })
        router.get('/throw', function () {
          throw new Error('thrown')
        })
      })
      const results = await same(handler, [
        { path: '/missing' },
        { path: '/next' },
        { path: '/reject' },
        { path: '/throw' }
      ])
      assert.deepStrictEqual(
        results.map((r) => r.status),
        [404, 418, 500, 500]
      )
    })
  })

  describe('send', function () {
    function sendFrom(root, options) {
      return function (req, res) {
        // the path as sent, so send sees a "/../" in it
        send(req, req.url.split('?')[0], { root, ...options })
          .on('error', function (err) {
            res.statusCode = err.status || 500
            res.end(err.message)
          })
          .pipe(res)
      }
    }

    it('sends a file, a range, several ranges, and HEAD', async function () {
      const [whole, range, ranges, head] = await same(sendFrom(FIXTURES), [
        { path: '/name.txt' },
        { path: '/name.txt', headers: { range: 'bytes=1-2' } },
        { path: '/nums.txt', headers: { range: 'bytes=0-1,3-4' } },
        { method: 'HEAD', path: '/name.txt' }
      ])
      assert.strictEqual(whole.body, 'tobi')
      assert.strictEqual(range.status, 206)
      assert.strictEqual(range.body, 'ob')
      // several ranges get the whole file, as send answers them
      assert.strictEqual(ranges.status, 200)
      assert.strictEqual(ranges.body, require('node:fs').readFileSync(path.join(FIXTURES, 'nums.txt'), 'latin1'))
      assert.strictEqual(head.body, '')
    })

    it('answers conditional requests: 304, 412 and an unsatisfiable range', async function () {
      const first = await same(sendFrom(FIXTURES), [{ path: '/name.txt' }])
      const etag = first[0].headers.etag
      const results = await same(sendFrom(FIXTURES), [
        { path: '/name.txt', headers: { 'if-none-match': etag } },
        { path: '/name.txt', headers: { 'if-match': '"nope"' } },
        { path: '/name.txt', headers: { range: 'bytes=9-' } },
        { path: '/name.txt', headers: { 'if-modified-since': first[0].headers['last-modified'] } }
      ])
      assert.deepStrictEqual(
        results.map((r) => r.status),
        [304, 412, 416, 304]
      )
    })

    it('redirects a directory, and refuses a missing file, a dotfile and a path out of the root', async function () {
      const results = await same(sendFrom(FIXTURES), [
        { path: '/users' },
        { path: '/missing.txt' },
        { path: '/.hidden' },
        { path: '/../package.json' }
      ])
      assert.deepStrictEqual(
        results.map((r) => r.status),
        [301, 404, 404, 403]
      )
      assert.strictEqual(results[0].headers.location, '/users/')
    })
  })

  describe('serve-static', function () {
    it('serves files and indexes under a mount path, redirects a directory, and falls through', async function () {
      const handler = withRouter(function (router) {
        router.use('/static', serveStatic(FIXTURES))
        router.use(function (req, res) {
          res.end('fell through to ' + req.url)
        })
      })
      const [file, index, redirect, missing] = await same(handler, [
        { path: '/static/users/tobi.txt' },
        { path: '/static/users/' },
        { path: '/static/users' },
        { path: '/static/missing.txt' }
      ])
      assert.strictEqual(file.status, 200)
      assert.strictEqual(index.status, 200)
      assert.strictEqual(redirect.status, 301)
      assert.strictEqual(redirect.headers.location, '/static/users/')
      assert.strictEqual(missing.body, 'fell through to /static/missing.txt')
    })
  })
})
