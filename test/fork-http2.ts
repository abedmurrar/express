// Not in Express 5.3.0's tests (discussions#407, #5462): Express apps and the
// vendored router, send, serve-static and finalhandler behind Node's HTTP/2
// compatibility API (http2.createServer, whose req and res are
// Http2ServerRequest and Http2ServerResponse). Each case runs the same handler on an HTTP/1.1 server
// and an HTTP/2 (h2c) server, sends the same request to both, and expects the
// same status, headers and body, and no warning from Node's HTTP/2 layer
// (which warns when a status message is set, for one). The headers HTTP/2
// forbids or sets itself (connection, keep-alive, transfer-encoding, date)
// are left out of the comparison, and so is a Content-Length that only the
// HTTP/1.1 response has: Node's HTTP/1.1 server adds one for res.end(data)
// when the handler set none, and its HTTP/2 layer ends the stream instead.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import http from 'node:http'
import http2 from 'node:http2'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import express from '../'
import finalhandler from '../lib/finalhandler'
import Router from '../lib/router'
import send from '../lib/send'
import serveStatic from '../lib/serve-static'

const FIXTURES = path.join(__dirname, 'fixtures')
const PER_CONNECTION = ['connection', 'keep-alive', 'transfer-encoding', 'date']
const PER_HTTP1_CONNECTION = {
  'Transfer-Encoding': 'chunked',
  'Keep-Alive': 'timeout=5',
  Upgrade: 'h2c',
  'Proxy-Connection': 'keep-alive',
  TE: 'gzip',
  'HTTP2-Settings': 'AAMAAABkAARAAAAAAAIAAAAA'
}

function listen(server) {
  return new Promise<any>(function (resolve) {
    server.listen(0, '127.0.0.1', function () {
      resolve(server.address().port)
    })
  })
}

function close(server) {
  return new Promise<any>(function (resolve) {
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
  return new Promise<any>(function (resolve, reject) {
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
  return new Promise<any>(function (resolve, reject) {
    // HTTP/2 sends the host as ":authority" (RFC 9113 section 8.3.1)
    const { host, ...headers } = req.headers || {}
    if (host !== undefined) headers[':authority'] = host
    const stream = client.request({ ':method': req.method || 'GET', ':path': req.path, ...headers })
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
  // an app also with its own classes for req and res
  const own = http2.createServer(handler.serverOptions?.() ?? {}, handler)
  const [port1, port2, port3] = await Promise.all([listen(h1), listen(h2), listen(own)])
  const clients = [port2, port3].map((port) => http2.connect('http://127.0.0.1:' + port))
  const results = []

  // An error page has the stack trace, whose last calls are the server's own
  // (Server or Http2Server). Five are the handler and the router's.
  const stackTraceLimit = Error.stackTraceLimit
  Error.stackTraceLimit = 5

  try {
    for (const req of requests) {
      const one = await overHttp1(port1, req)
      for (const client of clients) {
        const two = await overHttp2(client, req)
        if (!('content-length' in two.headers)) delete one.headers['content-length']
        assert.deepStrictEqual(two, one, (req.method || 'GET') + ' ' + req.path)
      }
      results.push(one)
    }
  } finally {
    Error.stackTraceLimit = stackTraceLimit
    for (const client of clients) client.close()
    await Promise.all([close(h1), close(h2), close(own)])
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

    it("sends finalhandler's page without the HTTP/1 headers the app or the error set", async function () {
      const warnings = []
      function onWarning(warning) {
        warnings.push(warning.message)
      }
      const app = express()
      app.get('/set', function (req, res) {
        // Node throws when the response is sent; the error page dropped none
        // of them and threw again outside the router, ending the process.
        // Set as Node's own class does, past the response that Express gives
        const { setHeader } = http2.Http2ServerResponse.prototype
        for (const [name, value] of Object.entries(PER_HTTP1_CONNECTION)) setHeader.call(res, name, value)
        res.set('X-Kept', 'yes')
        res.send('never sent')
      })
      app.get('/error', function (req, res, next) {
        next(
          Object.assign(new Error('busy'), { status: 503, headers: { 'Keep-Alive': 'timeout=5', 'Retry-After': '1' } })
        )
      })
      const client = await connect(app)
      process.on('warning', onWarning)
      try {
        const set = await overHttp2(client.session, { path: '/set' })
        assert.strictEqual(set.status, 500)
        assert.strictEqual(set.headers['x-kept'], 'yes')
        assert.match(set.body, /HTTP\/1 Connection specific headers are forbidden/)
        const error = await overHttp2(client.session, { path: '/error' })
        assert.strictEqual(error.status, 503)
        assert.strictEqual(error.headers['retry-after'], '1')
        for (const res of [set, error]) {
          for (const name of [
            'keep-alive',
            'proxy-connection',
            'transfer-encoding',
            'upgrade',
            'te',
            'http2-settings'
          ]) {
            assert.ok(!(name in res.headers), name)
          }
        }
      } finally {
        process.removeListener('warning', onWarning)
        await client.close()
      }
      assert.deepStrictEqual(warnings, [])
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
    function sendFrom(root, options?) {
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

  describe('express()', function () {
    function app() {
      const app = express()
      app.get('/users/:id', function (req, res) {
        res.json({
          params: req.params,
          query: req.query,
          path: req.path,
          host: req.host,
          hostname: req.hostname,
          protocol: req.protocol,
          secure: req.secure,
          ip: req.ip,
          accepts: req.accepts(['json', 'html']),
          fresh: req.fresh,
          xhr: req.xhr
        })
      })
      app.get('/text', function (req, res) {
        res.status(201).set('X-Thing', 'a').append('X-Thing', 'b').type('txt').send('made')
      })
      app.get('/buffer', function (req, res) {
        res.vary('Accept').send(Buffer.from('bytes'))
      })
      app.get('/redirect', function (req, res) {
        res.redirect('/text')
      })
      app.get('/cookie', function (req, res) {
        res.cookie('a', 'b', { httpOnly: true }).clearCookie('c').sendStatus(204)
      })
      app.get('/file', function (req, res) {
        res.sendFile(path.join(FIXTURES, 'name.txt'))
      })
      app.get('/download', function (req, res) {
        res.download(path.join(FIXTURES, 'name.txt'), 'n.txt')
      })
      app.get('/format', function (req, res) {
        res.format({
          text: function () {
            res.send('text')
          },
          json: function () {
            res.json('json')
          }
        })
      })
      app.post('/json', express.json(), function (req, res) {
        res.json(req.body)
      })
      app.post('/urlencoded', express.urlencoded(), function (req, res) {
        res.json(req.body)
      })
      app.get('/error', function () {
        throw Object.assign(new Error('nope'), { status: 409, expose: true })
      })
      app.use('/static', express.static(FIXTURES))
      return app
    }

    it('answers as over HTTP/1.1: routing, the request, the response and the body parsers', async function () {
      const results = await same(app(), [
        { path: '/users/7?a=1&a=2', headers: { host: 'example.com:8080', accept: 'application/json' } },
        { path: '/text' },
        { method: 'HEAD', path: '/text' },
        { path: '/buffer' },
        { path: '/redirect', headers: { accept: 'text/html' } },
        { path: '/cookie' },
        { path: '/file', headers: { range: 'bytes=1-2' } },
        { path: '/download' },
        { path: '/format', headers: { accept: 'application/json' } },
        {
          method: 'POST',
          path: '/json',
          headers: { 'content-type': 'application/json' },
          body: '{"a":[1]}'
        },
        {
          method: 'POST',
          path: '/urlencoded',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'a=1&b=2'
        },
        { path: '/static/users/' },
        { path: '/error' },
        { path: '/missing' }
      ])
      assert.deepStrictEqual(JSON.parse(results[0].body), {
        params: { id: '7' },
        query: { a: ['1', '2'] },
        path: '/users/7',
        host: 'example.com:8080',
        hostname: 'example.com',
        protocol: 'http',
        secure: false,
        ip: '127.0.0.1',
        accepts: 'json',
        fresh: false,
        xhr: false
      })
      assert.strictEqual(results[1].status, 201)
      assert.strictEqual(results[1].headers['x-thing'], 'a, b')
      assert.strictEqual(results[6].body, 'ob')
      assert.strictEqual(results[9].body, '{"a":[1]}')
      assert.deepStrictEqual(
        results.slice(-2).map((r) => r.status),
        [409, 404]
      )
    })

    it('gives a request and response that keep their HTTP/2 members under the app prototypes', async function () {
      const server = express()
      let seen
      server.get('/', function (req, res) {
        const http2Req = http2.Http2ServerRequest.prototype
        seen = {
          app: req.app === server && res.app === server,
          reqProto: Object.getPrototypeOf(Object.getPrototypeOf(req)) === server.request,
          resProto: Object.getPrototypeOf(Object.getPrototypeOf(res)) === server.response,
          url: req.url,
          method: req.method,
          httpVersion: req.httpVersion,
          authority: (req as any).authority === req.headers[':authority'],
          stream: (req as any).stream === (res as any).stream && typeof (req as any).stream.respond === 'function',
          push: typeof (res as any).createPushResponse,
          // the members HTTP/1 has and Http2ServerRequest doesn't are its own
          dump: (req as any)._dump,
          destroy: req._destroy === http2Req._destroy,
          storeHeader: (res as any)._storeHeader,
          assignSocket: res.assignSocket,
          signal: req.signal instanceof AbortSignal && req.signal.aborted
        }
        res.end()
      })
      const client = await connect(server)
      try {
        await overHttp2(client.session, { path: '/' })
      } finally {
        await client.close()
      }
      assert.deepStrictEqual(seen, {
        app: true,
        reqProto: true,
        resProto: true,
        url: '/',
        method: 'GET',
        httpVersion: '2.0',
        authority: true,
        stream: true,
        push: 'function',
        dump: undefined,
        destroy: true,
        storeHeader: undefined,
        assignSocket: undefined,
        signal: false
      })
    })

    it('covers the members HTTP/2 lacks as a class defines its own: assignable, and not listed', async function () {
      const server = express()
      let covered
      server.get('/', function (req, res) {
        covered = [
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(req), '_dump'),
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(res), '_storeHeader')
        ]
        res.end()
      })
      const client = await connect(server)
      try {
        await overHttp2(client.session, { path: '/' })
      } finally {
        await client.close()
      }
      const cover = { configurable: true, enumerable: false, value: undefined, writable: true }
      assert.deepStrictEqual(covered, [cover, cover])
    })

    it("keeps Express's req.signal where the HTTP/2 class has one, as Node 27's does", async function () {
      const http2Req = http2.Http2ServerRequest.prototype
      const nodes = Object.getOwnPropertyDescriptor(http2Req, 'signal')
      Object.defineProperty(http2Req, 'signal', { configurable: true, get: () => "the class's" })
      const server = express()
      const mine = new AbortController().signal
      const seen: unknown[] = []
      server.get('/', function (req, res) {
        seen.push(req.signal instanceof AbortSignal, Object.hasOwn(Object.getPrototypeOf(req), 'signal'))
        ;(req as any).signal = mine
        seen.push(req.signal === mine)
        res.end()
      })
      const client = await connect(server)
      try {
        await overHttp2(client.session, { path: '/' })
      } finally {
        await client.close()
        if (nodes) Object.defineProperty(http2Req, 'signal', nodes)
        else delete (http2Req as any).signal
      }
      assert.deepStrictEqual(seen, [true, false, true])
    })

    it('shows members added to app.request and app.response after the first request', async function () {
      const server = express()
      server.get('/', function (req, res) {
        res.send(typeof req.later + ' ' + typeof res.later)
      })
      const client = await connect(server)
      try {
        assert.strictEqual((await overHttp2(client.session, { path: '/' })).body, 'undefined undefined')
        server.request.later = function () {}
        express.response.later = function () {}
        assert.strictEqual((await overHttp2(client.session, { path: '/' })).body, 'function function')
      } finally {
        delete express.response.later
        await client.close()
      }
    })

    it('runs a mounted app with its own prototypes and gives the parent its own back', async function () {
      const parent = express()
      const child = express()
      parent.request.fromParent = 'parent'
      child.request.fromChild = 'child'
      child.get('/x', function (req, res, next) {
        res.set('X-Child', [req.app === child, req.fromParent, req.fromChild].join(' '))
        next()
      })
      parent.use('/child', child)
      parent.use(function (req, res) {
        res.send([req.app === parent, req.fromParent, String(req.fromChild), req.url].join(' '))
      })
      const [result] = await same(parent, [{ path: '/child/x' }])
      assert.strictEqual(result.headers['x-child'], 'true parent child')
      assert.strictEqual(result.body, 'true parent undefined /child/x')
    })

    it("gives a caller that isn't an Express app, but sets req.app, its own prototypes back", async function () {
      const inner = express()
      let within: boolean | undefined
      inner.use(function (req, res, next) {
        within = Object.getPrototypeOf(Object.getPrototypeOf(req)) === inner.request && req.app === inner
        next()
      })
      const server = http2.createServer(function (req, res) {
        const own = Object.assign(req, { app: 'mine' })
        const before = [Object.getPrototypeOf(req), Object.getPrototypeOf(res)]
        inner(own as any, res as any, function () {
          const after = [Object.getPrototypeOf(req), Object.getPrototypeOf(res)]
          res.end(JSON.stringify([within, own.app, after[0] === before[0], after[1] === before[1]]))
        })
      })
      const client = http2.connect('http://127.0.0.1:' + (await listen(server)))
      try {
        assert.deepStrictEqual(JSON.parse((await overHttp2(client, { path: '/' })).body), [true, 'mine', true, true])
      } finally {
        client.close()
        await close(server)
      }
    })

    describe('with app.serverOptions()', function () {
      /** What the listeners of a server with the app's classes get for `req`: the listener, and its prototype. */
      async function seen(app, headers, listeners, path = '/text') {
        const server = http2.createServer(app.serverOptions(), app)
        const got = []
        for (const event of listeners) {
          server.on(event, function (req, res) {
            got.push([event, Object.getPrototypeOf(req) === http2.Http2ServerRequest.prototype])
            res.end()
          })
        }
        const client = http2.connect('http://127.0.0.1:' + (await listen(server)))
        const { setPrototypeOf } = Object
        try {
          await overHttp2(client, { path })
          Object.setPrototypeOf = function (o, proto) {
            got.push(['changed', o.constructor.name])
            return setPrototypeOf(o, proto)
          }
          await overHttp2(client, { path, headers })
        } finally {
          Object.setPrototypeOf = setPrototypeOf
          client.close()
          await close(server)
        }
        return got
      }

      it('makes requests and responses with the prototypes of the app, so none is changed', async function () {
        assert.deepStrictEqual(await seen(app(), {}, []), [])
      })

      it('changes none for an app inside another either, unless one of them has added something', async function () {
        const outer = express()
        const inner = express()
        inner.get('/text', (req, res) => void res.send(String(req.app === inner)))
        outer.use('/in', inner)
        assert.deepStrictEqual(await seen(outer, {}, [], '/in/text'), [])
        ;(inner.request as any).mine = 'own'
        const changed = [
          ['changed', 'Http2ServerRequest'],
          ['changed', 'Http2ServerResponse']
        ]
        assert.deepStrictEqual(await seen(outer, {}, [], '/in/text'), changed)
      })

      it('gives a listener for other requests the ones of Node, as its handler may assign to req.query', async function () {
        const expect = { expect: '100-continue' }
        assert.deepStrictEqual(await seen(app(), expect, ['checkContinue']), [['checkContinue', true]])
        const other = await seen(app(), { expect: 'other' }, ['checkExpectation'])
        assert.deepStrictEqual(other, [['checkExpectation', true]])
        const [first] = await seen(app(), {}, ['connect'])
        assert.deepStrictEqual(first, ['changed', 'Http2ServerRequest'])
      })

      it('takes an app.request that is put in the place of the first', async function () {
        const app = express()
        const options = app.serverOptions()
        app.request = Object.create(app.request, { mine: { value: 'own' } })
        app.get('/', (req, res) => void res.send((req as any).mine))
        const server = http2.createServer(options, app)
        const client = http2.connect('http://127.0.0.1:' + (await listen(server)))
        assert.strictEqual((await overHttp2(client, { path: '/' })).body, 'own')
        client.close()
        await close(server)
      })

      it("doesn't load node:http2 for a server of HTTP/1", function () {
        const code = `
          const app = require('./')()
          const http = require('node:http')
          http.createServer(app.serverOptions(), app)
          process.stdout.write(String(process.moduleLoadList.includes('NativeModule internal/http2/core')))`
        const options = { cwd: path.join(__dirname, '..'), encoding: 'utf8' as const }
        assert.strictEqual(execFileSync(process.execPath, ['-e', code], options), 'false')
      })
    })

    it('ends res.sendFile with ECONNABORTED and aborts req.signal when the client cancels the stream', async function () {
      const big = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'express-http2-')), 'big.bin')
      fs.writeFileSync(big, Buffer.alloc(8 * 1024 * 1024))
      const server = express()
      let signal
      const done = new Promise<any>(function (resolve) {
        server.get('/big', function (req, res) {
          signal = req.signal
          res.sendFile(big, resolve)
        })
      })
      const client = await connect(server)
      try {
        const stream = client.session.request({ ':path': '/big' })
        stream.once('data', function () {
          stream.close(http2.constants.NGHTTP2_CANCEL)
        })
        const err = await done
        assert.strictEqual(err && err.code, 'ECONNABORTED')
        assert.strictEqual(signal.aborted, true)
        // the session stays open for other streams
        assert.strictEqual(client.session.closed, false)
      } finally {
        await client.close()
        fs.rmSync(path.dirname(big), { recursive: true })
      }
    })

    // Node closes the stream of a whole response too, and says that the response to HEAD
    // has finished from the start: the signal aborted for the first and not for the second
    it('aborts req.signal when the client leaves before the end, and only then', async function () {
      for (const own of [false, true]) {
        for (const method of ['GET', 'HEAD', 'POST']) {
          for (const leaves of [false, true]) {
            const app = express()
            const seen = new Promise<unknown[]>(function (resolve) {
              app.all('/early', function (req, res) {
                const signal = req.signal
                req.on('close', () => setImmediate(() => resolve([signal.aborted, req.signal === signal])))
                if (!leaves) res.send('whole')
              })
            })
            const seenLate = new Promise<boolean>(function (resolve) {
              app.all('/late', function (req, res) {
                req.on('close', () => setImmediate(() => resolve(req.signal.aborted)))
                if (!leaves) res.send('whole')
              })
            })
            const client = await connect(app, own ? app.serverOptions() : {})
            try {
              for (const path of ['/early', '/late']) {
                const stream = client.session.request({ ':method': method, ':path': path })
                stream.resume().end()
                if (leaves) stream.on('ready', () => setTimeout(() => stream.close(http2.constants.NGHTTP2_CANCEL), 20))
              }
              const name = `${method}, ${leaves ? 'leaves' : 'stays'}, ${own ? 'with' : 'without'} app.serverOptions()`
              assert.deepStrictEqual(await seen, [leaves, true], name)
              assert.strictEqual(await seenLate, leaves, name + ', first read afterwards')
            } finally {
              await client.close()
            }
          }
        }
      }
    })

    // Node takes the connection from the stream before them, and loggers read req.ip there
    it("keeps the address of the client for the response's finish and close", async function () {
      const app = express()
      const seen: unknown[][] = []
      const wanted: unknown[][] = []
      app.get('/', function (req, res) {
        function read() {
          const { socket } = req
          return [req.ip, req.protocol, socket.remoteAddress, socket.remotePort, socket.localPort, typeof socket.on]
        }
        wanted.push(read(), read())
        res.on('finish', () => seen.push(read()))
        res.on('close', () => seen.push(read()))
        res.end()
      })
      for (const options of [{}, app.serverOptions()]) {
        const client = await connect(app, options)
        try {
          await overHttp2(client.session, { path: '/' })
          await overHttp2(client.session, { path: '/' })
        } finally {
          await client.close()
        }
      }
      assert.strictEqual(seen.length, 8)
      assert.deepStrictEqual(seen, wanted)
      assert.deepStrictEqual(seen[0]?.slice(0, 3), ['127.0.0.1', 'http', '127.0.0.1'])
    })

    it('takes a request whose client has left already', async function () {
      const app = express()
      const seen = new Promise<unknown[]>(function (resolve) {
        app.use(function (req, res) {
          resolve([req.ip, req.protocol, req.get('host'), req.signal.aborted])
          res.end()
        })
      })
      const client = await connect(function (req, res) {
        req.on('close', () => setImmediate(() => app(req, res)))
      })
      try {
        const stream = client.session.request({ ':path': '/', ':authority': 'example.com' })
        stream.on('ready', () => setTimeout(() => stream.close(http2.constants.NGHTTP2_CANCEL), 20))
        assert.deepStrictEqual(await seen, [undefined, 'http', 'example.com', true])
      } finally {
        await client.close()
      }
    })

    // Node takes the socket from a response then, and on-finished takes one without a socket
    // for one that is still to be sent. The `send` of npm has on-finished from npm
    it('closes the file of an answer whose client left before the file was opened', async function () {
      const { createReadStream } = fs
      const npmSend = require('send') as typeof send
      for (const own of [false, true]) {
        const opened: fs.ReadStream[] = []
        fs.createReadStream = function (...args: Parameters<typeof createReadStream>) {
          const stream = createReadStream(...args)
          opened.push(stream)
          return stream
        }
        const app = express()
        const sockets: unknown[] = []
        app.get('/whole', function (_req, res) {
          res.once('close', () => setImmediate(() => sockets.push(res.socket)))
          res.send('whole')
        })
        let leave: () => void
        app.use(function (_req, res, next) {
          res.once('close', () =>
            setImmediate(function () {
              sockets.push(res.socket?.writable)
              next()
            })
          )
          leave()
        })
        const called = new Promise<NodeJS.ErrnoException>(function (resolve) {
          app.get('/name.txt', (_req, res) => res.sendFile('name.txt', { root: FIXTURES }, resolve))
        })
        app.get('/nums.txt', (req, res) => void npmSend(req, 'nums.txt', { root: FIXTURES }).pipe(res))
        app.use(express.static(FIXTURES))
        const client = await connect(app, own ? app.serverOptions() : {})
        try {
          for (const [i, path] of ['/name.txt', '/nums.txt', '/user.html'].entries()) {
            const stream = client.session.request({ ':path': path })
            leave = () => stream.close(http2.constants.NGHTTP2_CANCEL)
            while (opened.length === i) await new Promise((resolve) => setTimeout(resolve, 5))
            if (!opened[i]!.closed) await once(opened[i]!, 'close', { signal: AbortSignal.timeout(2000) })
          }
          assert.strictEqual((await called).code, 'ECONNABORTED')
          client.session.request({ ':path': '/whole' }).resume()
          while (sockets.length < 4) await new Promise((resolve) => setTimeout(resolve, 5))
          // as over HTTP/1.1, and as in Node after a whole answer
          assert.deepStrictEqual(sockets, [false, false, false, undefined])
        } finally {
          fs.createReadStream = createReadStream
          await client.close()
        }
      }
    })

    it('takes a request whose connection ended before it reached the app', async function () {
      const app = express()
      const seen = new Promise<unknown[]>(function (resolve) {
        app.get('/', function (req, res) {
          resolve([(req as any).stream.session, req.ip, req.protocol, req.get('host')])
          res.send('text')
        })
      })
      const server = http2.createServer(app.serverOptions(), app)
      server.prependListener('stream', (stream) => stream.session?.destroy())
      const session = http2.connect('http://127.0.0.1:' + (await listen(server)))
      try {
        const stream = session.request({ ':path': '/', ':authority': 'example.com' })
        stream.on('error', () => {})
        session.on('error', () => {})
        assert.deepStrictEqual(await seen, [undefined, undefined, 'http', 'example.com'])
      } finally {
        session.destroy()
        await close(server)
      }
    })

    it('gives one socket for the whole request, as over HTTP/1.1', async function () {
      const app = express().get('/', function (req, res) {
        res.json([req.socket === req.socket, req.connection === req.socket, res.socket === req.socket])
      })
      const [answer] = await same(app, [{ path: '/' }])
      assert.strictEqual(answer.body, '[true,true,true]')
    })

    // Node has ended the stream by then: the write failed, a file that was piped stayed
    // open, and pipeline() never settled
    it('drops what is written or piped to the answer of a HEAD request, as over HTTP/1.1', async function () {
      const open = () => fs.createReadStream(path.join(FIXTURES, 'name.txt'))
      const ways: Record<string, (res: any, seen: string[]) => Promise<unknown>> = {
        '/pipeline': (res) => pipeline(open(), res),
        '/pipe': function (res) {
          const file = open()
          file.pipe(res)
          return once(file, 'close')
        },
        '/write': async function (res, seen) {
          const closed = once(res, 'close')
          res.on('error', () => {})
          const write = (...args: unknown[]) =>
            new Promise((resolve) => res.write(...args, (err: any) => resolve(seen.push(err?.code ?? 'written'))))
          res.statusCode = 203
          assert.deepStrictEqual([res.write('a'), res.headersSent], [true, true])
          await write(Buffer.from('b'))
          await write('c', 'utf8')
          assert.throws(() => res.write({}), { code: 'ERR_INVALID_ARG_TYPE' })
          res.end('d')
          await closed
          await write('late')
        },
        '/replaced': function (res, seen) {
          const closed = once(res, 'close')
          const { write } = res
          res.write = function (...args: unknown[]) {
            seen.push('replaced')
            return write.apply(this, args)
          }
          res.end('text')
          return closed
        }
      }
      const all: Record<string, string[][]> = {}
      const handled: Promise<unknown>[] = []
      const app = express().use(function (req, res) {
        const seen: string[] = []
        ;(all[req.path] ??= []).push(seen)
        res.on('finish', () => seen.push('finish')).on('close', () => seen.push('close'))
        handled.push(ways[req.path]!(res, seen).then(() => seen.push('settled')))
      })
      const answers = await same(
        app,
        Object.keys(ways).map((path) => ({ method: 'HEAD', path }))
      )
      await Promise.all(handled)
      assert.deepStrictEqual(
        answers.map((answer) => [answer.status, answer.body]),
        [
          [200, ''],
          [200, ''],
          [203, ''],
          [200, '']
        ]
      )
      // over HTTP/1.1, and over HTTP/2 without and with the app's own classes
      const three = (...seen: string[]) => Array(3).fill(seen)
      assert.deepStrictEqual(all, {
        '/pipeline': three('finish', 'close', 'settled'),
        '/pipe': three('finish', 'close', 'settled'),
        '/write': three('written', 'written', 'finish', 'close', 'ERR_STREAM_WRITE_AFTER_END', 'settled'),
        '/replaced': three('finish', 'close', 'settled')
      })
    })

    // Node throws for them when a response is sent: a client got no answer to a HEAD
    // request, and for a file or another piped stream the process ended
    it('answers a HEAD request for a file, a folder and a file that is missing, as over HTTP/1.1', async function () {
      const FILES = { file: 'name.txt', folder: 'blog', missing: 'none.txt' }
      let ended: string[] = []
      const app = express().set('env', 'test')
      for (const [name, file] of Object.entries(FILES)) {
        app.get(`/${name}`, (_req, res) => res.sendFile(file, { root: FIXTURES }))
        app.get(`/${name}/callback`, function (_req, res) {
          res.sendFile(file, { root: FIXTURES }, function (err: any) {
            ended.push(`${name} ${err?.code}`)
            if (!res.headersSent) res.status(202).send('from the callback')
          })
        })
      }
      const paths = Object.keys(FILES).flatMap((name) => [`/${name}`, `/${name}/callback`])
      const answers = await same(
        app,
        paths.map((path) => ({ method: 'HEAD', path }))
      )
      assert.deepStrictEqual(
        answers.map((answer) => answer.status),
        [200, 200, 404, 202, 404, 202]
      )
      // over HTTP/1.1, and over HTTP/2 without and with the app's own classes
      ended = ended.sort()
      assert.deepStrictEqual(
        ended,
        ['file undefined', 'folder EISDIR', 'missing ENOENT'].flatMap((line) => Array(3).fill(line))
      )
    })

    it('drops the headers about an HTTP/1 connection, as Node drops Connection', async function () {
      const app = express().disable('etag')
      app.use(function (req, res, next) {
        for (const [name, value] of Object.entries(PER_HTTP1_CONNECTION)) {
          res.set(name, value)
          res.append(' ' + name.toLowerCase(), value)
          res.appendHeader(name.toUpperCase(), value)
        }
        res.setHeader('Connection', 'close')
        res.appendHeader('X-Kept', 'a')
        res.appendHeader('X-Kept', 'b')
        assert.deepStrictEqual(res.getHeaderNames(), ['x-kept'])
        assert.throws(() => res.setHeader(undefined as any, 'x'), { code: 'ERR_INVALID_ARG_TYPE' })
        next()
      })
      app.get('/send', (req, res) => res.send('text'))
      app.get('/pipe', (req, res) => void fs.createReadStream(path.join(FIXTURES, 'name.txt')).pipe(res))
      app.use(express.static(FIXTURES))
      const client = await connect(app)
      try {
        for (const [url, body] of Object.entries({ '/send': 'text', '/pipe': 'tobi', '/name.txt': 'tobi' })) {
          const res = await overHttp2(client.session, { path: url })
          assert.deepStrictEqual([res.status, res.body, res.headers['x-kept']], [200, body, 'a, b'], url)
          const head = await overHttp2(client.session, { method: 'HEAD', path: url })
          assert.deepStrictEqual([head.status, head.body, head.headers], [200, '', res.headers], url)
        }
      } finally {
        await client.close()
      }
    })

    it('takes the name of a header in any letter case, as over HTTP/1.1', async function () {
      const NAMES = ['Content-Type', 'ETag', 'Cache-Control', 'Vary', 'X-Kept', 'x-lower', ' Location ']
      const app = express()
      app.get('/', function (req, res) {
        const seen: unknown[] = []
        for (const name of NAMES) {
          const forms = [name, name.toLowerCase(), name.toUpperCase()]
          for (const set of forms) {
            // HTTP/1.1 refuses a name with spaces, which HTTP/2 trims
            const as = (form: string) => (req.httpVersionMajor === 1 ? form.trim() : form)
            res.setHeader(as(set), 'a')
            res.appendHeader(as(set), 'b')
            seen.push(res.getHeaderNames())
            for (const form of forms)
              seen.push([res.hasHeader(as(form)), String(res.getHeader(as(form))), String(res.get(as(form)))])
            res.removeHeader(as(set))
            seen.push(res.getHeaderNames(), res.hasHeader(as(name)), res.getHeader(as(name)) === undefined)
          }
        }
        for (const method of ['getHeader', 'hasHeader', 'removeHeader']) {
          for (const name of [undefined, 1, null]) {
            assert.throws(() => (res as any)[method](name), { code: 'ERR_INVALID_ARG_TYPE' }, method)
          }
        }
        res.set('ETag', '"1"').set('CACHE-CONTROL', 'no-cache').set('vary', 'Accept').json(seen)
      })
      const answers = await same(app, [{ path: '/' }])
      assert.strictEqual(JSON.parse(answers[0].body).length, NAMES.length * 3 * 7)
    })

    it('drops them from writeHead() and the trailers too, as from the answer of another server', async function () {
      const upstream = { 'X-Up': '1', Connection: 'keep-alive', ...PER_HTTP1_CONNECTION, Vary: ['a', 'b'] }
      const ways: Record<string, (res: express.Response) => unknown> = {
        '/object': (res) => res.writeHead(203, upstream),
        '/message': (res) => res.writeHead(203, undefined, { 'Keep-Alive': 'timeout=5', ...upstream }),
        '/list': (res) => res.writeHead(203, Object.entries(upstream).flat() as string[]),
        '/pairs': (res) => res.writeHead(203, Object.entries(upstream) as any),
        '/none': (res) => res.set('X-Up', '1').set('Vary', 'a, b').writeHead(203)
      }
      const app = express().disable('etag')
      app.use(function (req, res) {
        ways[req.path]?.(res)
        res.addTrailers({ 'Keep-Alive': 'timeout=5', Connection: 'close', 'X-End': '1 ', 'X-None': [] as any })
        res.end('text')
      })
      const warnings: string[] = []
      const onWarning = (warning: Error) => warnings.push(warning.message)
      process.on('warning', onWarning)
      const client = await connect(app)
      try {
        for (const path of Object.keys(ways)) {
          const stream = client.session.request({ ':path': path })
          const trailers = once(stream, 'trailers')
          const [head] = await once(stream, 'response')
          assert.deepStrictEqual([head[':status'], headersOf(head)], [203, { 'x-up': '1', vary: 'a, b' }], path)
          assert.deepStrictEqual(
            { ...(await trailers)[0], [http2.sensitiveHeaders]: 0 },
            {
              'x-end': '1',
              [http2.sensitiveHeaders]: 0
            }
          )
          stream.resume()
        }
        assert.deepStrictEqual(warnings, [])
      } finally {
        process.off('warning', onWarning)
        await client.close()
      }
    })

    it('takes the headers of a fetch() answer with setHeaders(), as over HTTP/1.1', async function () {
      const pairs: [string, string][] = [
        ['X-Up', '1 '],
        ['Set-Cookie', 'a=1'],
        ['Set-Cookie', 'b=2'],
        ['Keep-Alive', 'timeout=5']
      ]
      const app = express().set('env', 'test').disable('etag')
      app.get('/headers', (_req, res) => res.setHeaders(new Headers(pairs)).end('text'))
      app.get('/map', (_req, res) =>
        res
          .setHeaders(
            new Map<string, any>([
              ['X-Up', 1],
              ['set-cookie', ['a=1', 'b=2']]
            ])
          )
          .end('text')
      )
      app.get('/refused', (_req, res) => res.setHeaders({ 'X-Up': '1' } as any).end('text'))
      app.get('/line-break', (_req, res) => res.setHeaders(new Map([['X-Up', 'a\r\nb: c']])).end('text'))
      app.use((err, _req, res, _next) => res.status(500).send(err.code))
      const [headers, map, refused, lineBreak] = await same(app, [
        { path: '/headers' },
        { path: '/map' },
        { path: '/refused' },
        { path: '/line-break' }
      ])
      for (const res of [headers, map]) {
        assert.deepStrictEqual([res.headers['x-up'], res.headers['set-cookie']], ['1', ['a=1', 'b=2']])
      }
      assert.deepStrictEqual([refused.body, lineBreak.body], ['ERR_INVALID_ARG_TYPE', 'ERR_INVALID_CHAR'])
    })

    it('has the names of the headers that are set in getRawHeaderNames()', async function () {
      const app = express().disable('etag').disable('x-powered-by')
      app.get('/', (_req, res) =>
        res
          .set('X-Up', '1')
          .set('Vary', 'a')
          .end((res as any).getRawHeaderNames().join())
      )
      const client = await connect(app)
      try {
        assert.strictEqual((await overHttp2(client.session, { path: '/' })).body, 'x-up,vary')
      } finally {
        await client.close()
      }
    })

    it('takes a list of pairs for the trailers, as over HTTP/1.1', async function () {
      const app = express().get('/', function (_req, res) {
        res.addTrailers([
          ['X-End', '1'],
          ['Keep-Alive', 'timeout=5']
        ])
        res.end('text')
      })
      const client = await connect(app)
      try {
        const stream = client.session.request({ ':path': '/' })
        const [trailers] = await once(stream.resume(), 'trailers')
        assert.deepStrictEqual(Object.entries(trailers), [['x-end', '1']])
      } finally {
        await client.close()
      }
    })

    it("has the client's Host in req.headersDistinct when it sends no :authority", async function () {
      const app = express()
      app.get('/', function (req, res) {
        const { headersDistinct } = req
        // as over HTTP/1.1: not listed, and an app can still define its own
        const listed = Object.keys(req).includes('headersDistinct')
        Object.defineProperty(req, 'headersDistinct', { get: () => 'own' })
        res.json([headersDistinct.host, ':authority' in headersDistinct, listed, req.headersDistinct])
      })
      const client = await connect(app)
      try {
        // overHttp2() sends the host as ":authority"
        let body = ''
        for await (const chunk of client.session.request({ host: 'b.test' }).setEncoding('utf8')) body += chunk
        assert.deepStrictEqual(JSON.parse(body), [['b.test'], false, false, 'own'])
      } finally {
        await client.close()
      }
    })

    it('lists the values of each header in req.headersDistinct and req.trailersDistinct', async function () {
      const app = express()
      app.use(function (req, _res, next) {
        // one that's set before it's read stays
        if (req.method === 'GET') req.headersDistinct = { mine: ['1'] }
        next()
      })
      app.get('/', (req, res) => res.json(req.headersDistinct))
      app.post('/', function (req, res) {
        const { headersDistinct } = req
        req.resume().on('end', function () {
          const { trailersDistinct } = req
          const same = headersDistinct === req.headersDistinct && trailersDistinct === req.trailersDistinct
          const seen = [headersDistinct['x-many'], headersDistinct.host, headersDistinct.none, { ...trailersDistinct }]
          req.headersDistinct = { mine: ['1'] }
          res.json([...seen, same, req.headersDistinct])
        })
      })
      const client = await connect(app)
      try {
        assert.strictEqual((await overHttp2(client.session, { path: '/' })).body, '{"mine":["1"]}')
        const stream = client.session.request(
          { ':method': 'POST', ':path': '/', ':authority': 'a.test', 'x-many': ['1', '2'] },
          { waitForTrailers: true }
        )
        stream.on('wantTrailers', () => stream.sendTrailers({ 'x-end': ['1', '2'] }))
        stream.end('text')
        let body = ''
        for await (const chunk of stream.setEncoding('utf8')) body += chunk
        assert.deepStrictEqual(JSON.parse(body), [
          ['1', '2'],
          ['a.test'],
          null,
          { 'x-end': ['1', '2'] },
          true,
          { mine: ['1'] }
        ])
      } finally {
        await client.close()
      }
    })

    it('takes null for the headers of writeHead(), and refuses a list without the last value', async function () {
      const app = express()
      app.get(
        '/null',
        (_req, res) =>
          void res
            .set('X-A', '1')
            .writeHead(201, null as any)
            .end('text')
      )
      app.get('/message', (_req, res) => void res.writeHead(201, undefined, null as any).end('text'))
      app.get('/odd', function (_req, res) {
        assert.throws(() => res.writeHead(200, ['X-A', '1', 'X-B']), { code: 'ERR_INVALID_ARG_VALUE' })
        res.end('refused')
      })
      const answers = await same(app, [{ path: '/null' }, { path: '/message' }, { path: '/odd' }])
      assert.deepStrictEqual(
        answers.map((answer) => [answer.status, answer.body]),
        [
          [201, 'text'],
          [201, 'text'],
          [200, 'refused']
        ]
      )
    })

    it('sends the headers with _implicitHeader(), which middleware can replace', async function () {
      const app = express().get('/', function (_req, res: any) {
        const { _implicitHeader } = res
        res._implicitHeader = function () {
          this.setHeader('X-Late', '1')
          return _implicitHeader.call(this)
        }
        res.statusCode = 202
        res._implicitHeader()
        res.end(String(res.headersSent))
      })
      const [answer] = await same(app, [{ path: '/' }])
      assert.deepStrictEqual([answer.status, answer.headers['x-late'], answer.body], [202, '1', 'true'])
    })

    // HTTP/2 doesn't allow them, and Node's client leaves out a header that has one
    it('sends a header without the blanks around its value, as a client gets it over HTTP/1.1', async function () {
      const policy = "default-src 'self'; "
      const ways: Record<string, (res: express.Response) => unknown> = {
        '/set': (res) => res.set({ 'X-A': ' \t a b\t ', 'X-B': ['b ', '\tc'], 'Content-Security-Policy': policy }),
        '/setHeader': (res) => res.setHeader('X-A', '\ta').setHeader('X-B', ['b', 'c ']).setHeader('X-C', 1),
        '/append': (res) => res.append('X-A', 'a ').append('X-A', ' b').appendHeader('X-B', ' c'),
        '/blank': (res) => res.set({ 'X-A': ' \t ', 'X-B': '' }),
        // U+00A0 isn't one of them, which each protocol encodes in its own way
        '/other': (res) => res.set('X-A', '\u00a0a ').set('X-A', encodeURI(String(res.get('X-A')).trimEnd())),
        '/object': (res) => res.writeHead(200, { 'X-First': '1', 'X-A': 'a ', 'X-B': [' b', 'c'], 'X-Last': '2' }),
        '/list': (res) => res.writeHead(200, ['X-First', '1', 'X-A', ' a', 'X-Last', '2']),
        '/pairs': (res) => res.writeHead(200, [['X-A', ' a']] as any)
      }
      const app = express().use((req, res) => void (ways[req.path]?.(res), res.end('text')))
      const answers = await same(
        app,
        Object.keys(ways).map((path) => ({ path }))
      )
      const seen = answers.map(({ headers }) => [headers['x-a'], headers['x-b'], headers['x-last']])
      assert.deepStrictEqual(seen, [
        ['a b', 'b, c', undefined],
        ['a', 'b, c', undefined],
        ['a, b', 'c', undefined],
        ['', '', undefined],
        ['%C2%A0a', undefined, undefined],
        ['a', 'b, c', '2'],
        ['a', undefined, '2'],
        ['a', undefined, undefined]
      ])
      assert.strictEqual(answers[0].headers['content-security-policy'], policy.trim())
    })

    it('returns the response from setHeader() and appendHeader(), as over HTTP/1.1', async function () {
      const app = express().get('/', function (_req, res) {
        res.setHeader('X-A', '1').appendHeader('X-A', '2').setHeader('Connection', 'close').end('text')
      })
      const [answer] = await same(app, [{ path: '/' }])
      assert.deepStrictEqual([answer.status, answer.headers['x-a'], answer.body], [200, '1, 2', 'text'])
    })

    // Over HTTP/1.1 they go on a line each. Node refuses to send them over HTTP/2, and the
    // header was still there for the error page, so that failed too and the process ended
    describe('several values of a header that has one', function () {
      const TWO = ['/a', '/b']
      const error = (_res: unknown) => assert.fail('mine')
      const handlers: Record<string, [number, (req, res, next) => unknown]> = {
        'res.set() with a query parameter': [200, (req, res) => res.set('Location', req.query.to).send('ok')],
        'res.append()': [200, (_req, res) => res.append('Location', '/a').append('Location', '/b').json({})],
        'res.setHeader()': [200, (_req, res) => void res.setHeader('Location', TWO).end()],
        'res.writeHead() with an object': [201, (_req, res) => res.writeHead(201, { Location: TWO }).end()],
        'res.writeHead() with a list': [201, (_req, res) => res.writeHead(201, ['Location', TWO]).end('text')],
        'res.sendFile()': [200, (_q, res) => res.set('Location', TWO).sendFile(path.join(FIXTURES, 'name.txt'))],
        'a later answer': [202, (_req, res) => void setImmediate(() => res.status(202).set('Location', TWO).end())],
        'the 404 page': [404, (_req, res, next) => next(void res.set('Location', TWO))],
        'an error page': [500, (_req, res) => error(res.set('Location', TWO))]
      }
      for (const [name, [status, handler]] of Object.entries(handlers)) {
        it('are joined with commas: ' + name, async function () {
          const app = express().set('env', 'test').get('/', handler)
          for (const options of [{}, app.serverOptions()]) {
            const client = await connect(app, options)
            try {
              for (const method of ['GET', 'HEAD']) {
                const res = await overHttp2(client.session, { method, path: '/?to=/a&to=/b' })
                assert.deepStrictEqual([res.status, res.headers.location], [status, '/a, /b'], method)
              }
            } finally {
              await client.close()
            }
          }
        })
      }

      it('are joined next to cookies and headers that may have several, which stay as they are', async function () {
        const app = express().disable('etag')
        app.get('/', function (_req, res) {
          res.setHeader('ETag', ['"1"', '"2"'])
          res.setHeader('Age', ['1', '2'])
          res.cookie('a', '1').cookie('b', '2').append('Vary', 'A').append('Link', ['</a>', '</b>'])
          res.addTrailers({ 'Content-MD5': ['1', '2'] } as any)
          res.status(201).end('text')
        })
        const client = await connect(app)
        try {
          const stream = client.session.request({ ':path': '/' })
          const trailers = once(stream, 'trailers')
          const [head] = await once(stream, 'response')
          stream.resume()
          assert.deepStrictEqual(
            [head[':status'], headersOf(head)],
            [
              201,
              {
                age: '1, 2',
                etag: '"1", "2"',
                link: '</a>, </b>',
                'set-cookie': ['a=1; Path=/', 'b=2; Path=/'],
                vary: 'A'
              }
            ]
          )
          assert.strictEqual((await trailers)[0]['content-md5'], '1, 2')
        } finally {
          await client.close()
        }
      })

      it('go on a line each when the server allows that', async function () {
        const app = express().get('/', (_req, res) => void res.setHeader('ETag', ['"1"', '"2"']).end())
        const client = await connect(app, { strictSingleValueFields: false })
        try {
          const stream = client.session.request({ ':path': '/' })
          const [, , raw] = await once(stream, 'response')
          stream.resume()
          assert.deepStrictEqual(raw.slice(2, 6), ['etag', '"1"', 'etag', '"2"'])
        } finally {
          await client.close()
        }
      })
    })

    // Node checks them over HTTP/1.1 only. A proxy that speaks HTTP/1.1 with the client
    // could make two headers of a value with a line break, a bad name cut the answer off,
    // and a bad trailer name ended the process
    it('refuses the names and values of headers that HTTP/1.1 refuses', async function () {
      const HEADERS: [string, any, number][] = [
        ['X-V', 'plain', 200],
        ['X-V', ['a', 'b'], 200],
        ['X-V', 'a\r\nX-Evil: 1', 400],
        ['X-V', 'a\nb', 400],
        ['X-V', 'a\0b', 400],
        ['X-V', 'a\u010ab', 400],
        ['X-V', ['a', 'b\n'], 400],
        ['', 'v', 400],
        ['bad name', 'v', 400],
        ['X-V:', 'v', 400],
        [':status', 'v', 400],
        ['X-V\r\nX-Evil', 'v', 400],
        ['é', 'v', 400]
      ]
      const WAYS: Record<string, (res: express.Response, name: string, value: any) => unknown> = {
        set: (res, name, value) => res.set(name, value),
        append: (res, name, value) => res.append(name, value),
        setHeader: (res, name, value) => res.setHeader(name, value),
        appendHeader: (res, name, value) => res.appendHeader(name, value),
        addTrailers: (res, name, value) => res.addTrailers({ [name]: value }),
        writeEarlyHints: (res, name, value) => res.writeEarlyHints({ link: '</a>; rel=preload', [name]: value }),
        'writeHead with an object': (res, name, value) => res.writeHead(200, { [name]: value }),
        'writeHead with a list': (res, name, value) => res.writeHead(200, [name, value]),
        'writeHead with pairs': (res, name, value) => res.writeHead(200, [[name, value]] as any)
      }
      const app = express()
      app.get('/:way/:header', function (req, res) {
        const [name, value] = HEADERS[Number(req.params.header)] as (typeof HEADERS)[0]
        try {
          WAYS[req.params.way]?.(res, name, value)
          res.end('sent')
        } catch (err: any) {
          res.status(400).send(err.code)
        }
      })
      app.get('/missing', function (_req, res) {
        assert.throws(() => res.setHeader('X-V', undefined as any), { code: 'ERR_HTTP_INVALID_HEADER_VALUE' })
        assert.throws(() => res.writeEarlyHints(undefined as any), { code: 'ERR_INVALID_ARG_TYPE' })
        res.end()
      })
      for (const way of Object.keys(WAYS)) {
        const paths = HEADERS.map((_header, i) => ({ path: `/${encodeURIComponent(way)}/${i}` }))
        const statuses = (await same(app, paths)).map((res) => res.status)
        assert.deepStrictEqual(
          statuses,
          HEADERS.map(([, , status]) => status),
          way
        )
      }
      await same(app, [{ path: '/missing' }])
    })

    // a stream destroyed without an error ends for the client as a whole answer does
    describe('an answer that breaks off', function () {
      const later = () => new Promise((resolve) => setTimeout(resolve, 10))
      const ways = {
        'an error passed on after a part of it': async function (req, res, next) {
          res.write('a part')
          await later()
          next(new Error('broken'))
        },
        'a rejected handler after a part of it': async function (req, res) {
          res.write('a part')
          await later()
          throw new Error('broken')
        },
        'a file that gets shorter while it is sent': function (req, res, next) {
          const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'express-http2-')), 'short.txt')
          fs.writeFileSync(file, 'x'.repeat(5000))
          const shorten = () => void fs.writeFileSync(file, 'a part')
          express.static(path.dirname(file), { setHeaders: shorten })(req, res, next)
        }
      }

      for (const [name, handler] of Object.entries(ways)) {
        it('is an error for the client, and other streams go on: ' + name, async function () {
          const errors = []
          const app = express().set('env', 'test')
          app.get('/short.txt', handler)
          app.get('/whole', function (req, res, next) {
            res.send('whole')
            next(new Error('after a whole answer'))
          })
          app.use(function (err, req, res, next) {
            errors.push(err.code || err.message)
            next(err)
          })
          const client = await connect(app)
          try {
            const stream = client.session.request({ ':path': '/short.txt' })
            let body = ''
            stream.setEncoding('latin1').on('data', (chunk) => {
              body += chunk
            })
            const err = await new Promise<any>((resolve) => stream.on('error', resolve).on('close', resolve))
            assert.match(String(err), /NGHTTP2_INTERNAL_ERROR/)
            assert.strictEqual(body, 'a part')
            assert.strictEqual((await overHttp2(client.session, { path: '/whole' })).body, 'whole')
            const own = name.includes('file') ? 'EXPRESS_ERR_SEND_FILE_CHANGED' : 'broken'
            assert.deepStrictEqual(errors, [own, 'after a whole answer'])
          } finally {
            await client.close()
          }
        })
      }
    })

    for (const [name, options] of [
      ['', () => ({})],
      [', with app.serverOptions()', (app) => app.serverOptions()]
    ] as const) {
      it('answers HTTP/2 and HTTP/1.1 on http2.createSecureServer({ allowHTTP1: true })' + name, async function () {
        // TLS with a pre-shared key needs no certificate (as in test/app.listen.js)
        const psk = crypto.randomBytes(32)
        const tls = { ciphers: 'PSK-AES128-GCM-SHA256', maxVersion: 'TLSv1.2' as const }
        const server = express()
        const logged: unknown[] = []
        server.get('/', function (req, res) {
          res.on('finish', () => logged.push([req.ip, req.protocol, req.secure]))
          res.json({ version: req.httpVersion, protocol: req.protocol, secure: req.secure, host: req.host })
        })
        const secure = http2.createSecureServer(
          { ...tls, allowHTTP1: true, pskCallback: () => psk, ...options(server) },
          server
        )
        const port = await listen(secure)
        const clientTls = {
          ...tls,
          pskCallback: () => ({ psk, identity: 'test' }),
          checkServerIdentity: () => undefined
        }
        const session = http2.connect('https://127.0.0.1:' + port, clientTls)
        try {
          const two = await overHttp2(session, { path: '/', headers: { host: 'example.com' } })
          const one = await new Promise<any>(function (resolve, reject) {
            const https = require('node:https')
            https
              .get(
                { host: '127.0.0.1', port, path: '/', headers: { host: 'example.com' }, agent: false, ...clientTls },
                function (res) {
                  let body = ''
                  res.setEncoding('utf8')
                  res.on('data', (chunk) => (body += chunk))
                  res.on('end', () => resolve(JSON.parse(body)))
                }
              )
              .on('error', reject)
          })
          assert.deepStrictEqual(JSON.parse(two.body), {
            version: '2.0',
            protocol: 'https',
            secure: true,
            host: 'example.com'
          })
          assert.deepStrictEqual(one, { version: '1.1', protocol: 'https', secure: true, host: 'example.com' })
        } finally {
          session.close()
          await close(secure)
        }
        assert.deepStrictEqual(logged, Array(2).fill(['127.0.0.1', 'https', true]))
      })
    }
  })
})

async function connect(handler, options = {}) {
  const server = http2.createServer(options, handler)
  const port = await listen(server)
  const session = http2.connect('http://127.0.0.1:' + port)
  return {
    session,
    close: function () {
      session.close()
      return close(server)
    }
  }
}
