// Regression tests for confirmed req.*, app and routing bugs, plus tests that
// pin today's behaviour where the roadmap keeps it on this line. See
// test/regressions/support.js.

import assert from 'node:assert'
import path from 'node:path'
import express from '../../'
import { request } from './support'

describe('regressions: request, app and routing', function () {
  it('#7532 req.subdomains is empty for an IPv6 host', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.json(req.subdomains)
    })
    const r = await request(app, { headers: { Host: '[::ffff:127.0.0.1]:3000' } })
    assert.deepStrictEqual(JSON.parse(r.body), [])
  })

  it('PR #7331 req.subdomains ignores a trailing root dot', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.json(req.subdomains)
    })
    const r = await request(app, { headers: { Host: 'tobi.ferrets.example.com.' } })
    assert.deepStrictEqual(JSON.parse(r.body), ['ferrets', 'tobi'])
  })

  it('#4594 an engine registered as "HTML" renders "user.html"', function (done) {
    const app = express()
    app.set('views', path.join(__dirname, '..', 'fixtures'))
    app.engine('HTML', function (file, options, cb) {
      cb(null, 'rendered ' + path.basename(file))
    })
    let threw = null
    try {
      app.render('user.html', function (err, str) {
        if (err) return done(err)
        assert.strictEqual(str, 'rendered user.html')
        done()
      })
    } catch (e) {
      threw = e
    }
    // 5.3.0 misses the engine and throws from require('html')
    if (threw) done(new Error('threw synchronously: ' + threw.message.split('\n')[0]))
  })

  it('PR #7317 req.hostname ignores userinfo in the Host header', async function () {
    const app = express()
    app.get('/', function (req, res) {
      res.json(req.hostname)
    })
    const r = await request(app, { headers: { Host: 'evil.example:x@good.example' } })
    assert.strictEqual(JSON.parse(r.body), 'good.example')
  })

  it('PR #7330 a trusted X-Forwarded-Proto of HTTPS counts as secure', async function () {
    const app = express()
    app.set('trust proxy', true)
    app.get('/', function (req, res) {
      res.json([req.protocol, req.secure])
    })
    const r = await request(app, { headers: { 'X-Forwarded-Proto': 'HTTPS' } })
    assert.deepStrictEqual(JSON.parse(r.body), ['https', true])
  })

  it('the production error page for a status with no name shows the status code', async function () {
    // Express 5.3.0 (finalhandler 2.1.1) sent <pre>undefined</pre> for a 499
    const app = express()
    const err = Object.assign(new Error('boom!'), { status: 499 })
    app.set('env', 'production')
    app.get('/', function (req, res, next) {
      next(err)
    })
    const logged = []
    const consoleError = console.error
    console.error = function (e) {
      logged.push(e)
    }
    let r
    try {
      r = await request(app)
      // finalhandler calls onerror (which logs) on setImmediate
      await new Promise((resolve) => setImmediate(resolve))
    } finally {
      console.error = consoleError
    }
    assert.strictEqual(r.status, 499)
    assert.match(r.body.toString(), /<pre>499<\/pre>/)
    // 6.x: the default logger leaves out a client error (4xx), as 499 is
    assert.deepStrictEqual(logged, [])
  })

  it('PR #7501 app.listen removes its startup error listener', function (done) {
    const app = express()
    const server = app.listen(0, '127.0.0.1', function () {
      const count = server.listenerCount('error')
      server.close()
      assert.strictEqual(count, 0)
      done()
    })
  })

  it('#4557 a router mounted at "//" does not answer "/"', async function () {
    const app = express()
    const admin = express.Router()
    admin.get('/secret', function (req, res) {
      res.send('admin router')
    })
    app.use('//', admin)
    app.get('/secret', function (req, res) {
      res.send('main app')
    })
    const r = await request(app, { path: '/secret' })
    assert.strictEqual(r.body.toString(), 'main app')
  })

  it('#4059 a req.url rewritten inside a mounted router keeps its slash', async function () {
    const app = express()
    const router = express.Router()
    router.use(function (req, res, next) {
      req.url = '/index.html'
      next()
    })
    app.use('/app', router)
    app.use(function (req, res) {
      res.send(req.url)
    })
    const r = await request(app, { path: '/app' })
    assert.strictEqual(r.body.toString(), '/app/index.html')
  })

  it('#6809 mounting a router on itself is rejected with a clear error', function () {
    const r = express.Router()
    assert.throws(
      function () {
        r.use(r)
      },
      function (err) {
        return err instanceof TypeError && /itself/.test(err.message)
      }
    )
  })

  it('#3798 a strict router mounted at a path routes "/dir" to its "" route', async function () {
    const app = express()
    const router = express.Router({ strict: true })
    router.get('', function (req, res) {
      res.send('no slash')
    })
    router.get('/', function (req, res) {
      res.send('slash')
    })
    app.use('/dir', router)
    const bare = await request(app, { path: '/dir' })
    const slash = await request(app, { path: '/dir/' })
    assert.deepStrictEqual([bare.body.toString(), slash.body.toString()], ['no slash', 'slash'])
  })

  it('#7427 router.use(subApp) gives the parent app its prototypes back', async function () {
    const app = express()
    app.set('trust proxy', true)
    const sub = express()
    const router = express.Router()
    router.use('/sub', sub)
    app.use(router)
    app.use(function (req, res) {
      res.json([req.app === app, res.app === app, req.ip])
    })
    const r = await request(app, { path: '/sub/x', headers: { 'X-Forwarded-For': '203.0.113.9' } })
    assert.deepStrictEqual(JSON.parse(r.body), [true, true, '203.0.113.9'])
  })

  // Found by the property tests (test/property/query.js). With a "#" in the
  // request target, parseurl falls back to Node's legacy url.parse, which
  // reads a leading "//" as the start of a host. Express 5.3.0 does the same.
  it('a "#" fragment in the request target does not change the routed path', async function () {
    const app = express()
    app.get('/admin', function (req, res) {
      res.send('admin')
    })
    app.get('*splat', function (req, res) {
      res.send('splat ' + req.path)
    })
    const plain = await request(app, { path: '//x@evil.example/admin' })
    const withFragment = await request(app, { path: '//x@evil.example/admin#z' })
    assert.strictEqual(withFragment.body.toString(), plain.body.toString())
    const empty = await request(app, { path: '//?q#a@b' })
    assert.strictEqual(empty.body.toString(), 'splat //')
  })

  describe('behaviour this line keeps (pinned)', function () {
    it('#2526 a route-level error handler does not run for errors from earlier layers (by design)', async function () {
      const app = express()
      app.all('/{*splat}', function (req, res, next) {
        next(new Error('fabricated'))
      })
      app.get(
        '/',
        function (err, req, res, next) {
          next()
        },
        function (req, res) {
          res.sendStatus(204)
        }
      )
      app.use(function (err, req, res, next) {
        res.status(500).send('app error handler')
      })
      const r = await request(app)
      assert.strictEqual(r.status, 500)
      assert.strictEqual(r.body.toString(), 'app error handler')
    })

    it('#4298 req.params is restored when an error leaves the route (by design)', async function () {
      const app = express()
      let seen = 'unset'
      app.get('/u/:id', function (req, res) {
        res.on('finish', function () {
          seen = req.params && req.params.id
        })
        res.format({
          'application/json': function () {
            res.json({})
          }
        })
      })
      app.use(function (err, req, res, next) {
        res.status(err.status || 500).end()
      })
      const r = await request(app, { path: '/u/42', headers: { Accept: 'text/csv' } })
      await new Promise<any>(function (resolve) {
        setTimeout(resolve, 20)
      })
      assert.strictEqual(r.status, 406)
      assert.strictEqual(seen, undefined)
    })

    it('#5626 an OPTIONS handler can set a header and send JSON', async function () {
      const app = express()
      const router = express.Router()
      router.options('/', function (req, res) {
        res.status(200).setHeader('Access-Control-Allow-Methods', 'GET')
        res.json({ schema: 1 })
      })
      app.use(router)
      const r = await request(app, { method: 'OPTIONS' })
      assert.strictEqual(r.status, 200)
      assert.strictEqual(r.headers['access-control-allow-methods'], 'GET')
      assert.deepStrictEqual(JSON.parse(r.body), { schema: 1 })
    })

    it('#2281 strict routing is not applied to the mount path unless the router opts in', async function () {
      const app = express()
      app.set('strict routing', true)
      const r = express.Router({ strict: true })
      r.get('/', function (req, res) {
        res.send('hi')
      })
      app.use('/strict/', r)
      assert.strictEqual((await request(app, { path: '/strict' })).status, 200)
      assert.strictEqual((await request(app, { path: '/strict/' })).status, 200)
    })

    it('#2281 a strict router with strictMount answers "/" only with the slash', async function () {
      const app = express()
      const r = express.Router({ strict: true, strictMount: true })
      r.get('/', function (req, res) {
        res.send('hi')
      })
      app.use('/strict/', r)
      assert.strictEqual((await request(app, { path: '/strict' })).status, 404)
      assert.strictEqual((await request(app, { path: '/strict/' })).status, 200)
    })

    // 6.x (MIGRATING-6.md, "Views are looked up asynchronously"): the view
    // file is looked up with fs.stat on its first render (upstream PR #2653),
    // so a missing view reaches the render callback after app.render returns.
    // Express 5 called it first, so a callback's `throw err` reached the
    // caller; now it is thrown from an fs callback and ends the process.
    it('PR #2653 a missing view reaches the render callback after app.render returns', async function () {
      const app = express()
      app.set('views', path.join(__dirname, '..', 'fixtures'))
      app.engine('tmpl', function (file, options, cb) {
        cb(null, 'unused')
      })
      const order = []
      const reported = new Promise<void>(function (resolve) {
        app.render('missing.tmpl', function (err) {
          order.push('callback: ' + err.message.split(' in views')[0])
          resolve()
        })
      })
      order.push('returned')
      await reported
      assert.deepStrictEqual(order, ['returned', 'callback: Failed to lookup view "missing.tmpl"'])

      // passed on with next(err), it reaches the error handler
      app.get('/', function (req, res, next) {
        res.render('missing.tmpl', function (err, html) {
          if (err) return next(err)
          res.send(html)
        })
      })
      app.use(function (err, req, res, next) {
        res.status(500).send(err.code)
      })
      const r = await request(app)
      assert.strictEqual(r.status, 500)
      assert.strictEqual(r.body.toString(), 'EXPRESS_ERR_VIEW_NOT_FOUND')
    })

    it('PR #2653 a render callback that throws on a missing view ends the process', function () {
      const script = [
        'const express = require(' + JSON.stringify(path.join(__dirname, '..', '..')) + ')',
        'const app = express()',
        "app.engine('tmpl', function (file, options, cb) { cb(null, 'unused') })",
        "app.render('missing.tmpl', function (err) { throw err })",
        "process.on('exit', function () { process.stdout.write('exited') })"
      ].join('\n')
      const child = require('node:child_process').spawnSync(process.execPath, ['-e', script], {
        cwd: __dirname,
        encoding: 'utf8',
        env: { ...process.env, NODE_ENV: 'test' }
      })
      assert.strictEqual(child.status, 1)
      assert.match(child.stderr, /Error: Failed to lookup view "missing\.tmpl"/)
      assert.strictEqual(child.stdout, 'exited')
    })

    // 6.x (MIGRATING-6.md, "More than 1,000 query parameters is a 400")
    it('#5878 query parsers answer 400 for more than 1000 parameters instead of dropping the rest', async function () {
      const many = Array.from({ length: 1200 }, function (_, i) {
        return 'k' + i + '=' + i
      }).join('&')
      for (const parser of ['simple', 'extended']) {
        const app = express()
        app.set('query parser', parser)
        app.get('/', function (req, res) {
          res.json(Object.keys(req.query).length)
        })
        app.use(function (err, req, res, next) {
          res.status(err.status).send(err.code)
        })
        const r = await request(app, { path: '/?' + many })
        assert.strictEqual(r.status, 400, parser)
        assert.strictEqual(r.body.toString(), 'EXPRESS_ERR_QUERY_TOO_MANY_PARAMETERS', parser)
      }
    })

    it('PR #7151 the extended parser keeps more than 20 repeated keys an array (6.x)', async function () {
      const app = express()
      app.set('query parser', 'extended')
      app.get('/', function (req, res) {
        res.json([Array.isArray(req.query.ids), Object.keys(req.query.ids).length])
      })
      const r = await request(app, {
        path:
          '/?' +
          Array.from({ length: 21 }, function (_, i) {
            return 'ids=' + i
          }).join('&')
      })
      assert.deepStrictEqual(JSON.parse(r.body), [true, 21])
    })
  })
})
