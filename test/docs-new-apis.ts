// The examples in docs/fork/new-apis.md, one test each. Not from upstream.
// Each test runs the example's code as the page has it, with `express` from
// this repository; what a test adds around it (a views folder, a server, a
// console spy) is marked. Keep the two in step.

import assert from 'node:assert'
import dc from 'node:diagnostics_channel'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import ejs from 'ejs'
import express from '..'
import request from 'supertest'

// Replaces console[method] while `fn` runs, and resolves with the arguments
// of each call.
async function captureConsole(method, fn) {
  const calls = []
  const original = console[method]
  console[method] = function (...args) {
    calls.push(args)
  }
  try {
    await fn(calls)
  } finally {
    console[method] = original
  }
  return calls
}

// Waits until `calls` has `count` entries (logged after the response, on
// 'finish' or on abort).
async function waitFor(calls, count) {
  for (let i = 0; i < 200 && calls.length < count; i++) {
    await new Promise(function (resolve) {
      setTimeout(resolve, 5)
    })
  }
  assert.strictEqual(calls.length, count)
}

describe('docs/fork/new-apis.md', function () {
  describe('app.error() and router.error()', function () {
    function createApp() {
      const app = express()

      app.get('/', (req, res) => {
        throw new Error('boom')
      })

      app.get('/api/users', (req, res) => {
        throw new Error('database down')
      })

      // errors under /api get JSON
      app.error('/api', (err, req, res) => {
        res.status(500).json({ error: err.message })
      })

      // three parameters: added with app.use(), this would run as a normal middleware
      app.error((err, req, res) => {
        res.status(500).send('Something broke!')
      })

      return app
    }

    it('should answer errors under /api with JSON', async function () {
      await request(createApp()).get('/api/users').expect(500, { error: 'database down' })
    })

    it('should answer other errors with the last handler', async function () {
      await request(createApp()).get('/').expect(500, 'Something broke!')
    })

    it('should not run the three-parameter handler without an error', async function () {
      // test only: a route after the handlers
      const app = createApp()
      app.get('/ok', (req, res) => res.send('ok'))
      await request(app).get('/ok').expect(200, 'ok')
    })
  })

  describe('app.listRoutes() and router.listRoutes()', function () {
    it('should list the app and the router as the comments say', function () {
      const app = express()

      const admin = express.Router()
      admin.get('/users', (req, res) => res.json([]))

      app.get('/', (req, res) => res.send('home'))
      app.use('/admin', admin)

      assert.deepStrictEqual(app.listRoutes(), [
        { path: '/', methods: ['GET', 'HEAD'], router: undefined },
        { path: '/admin', methods: undefined, router: admin }
      ])
      assert.strictEqual(app.listRoutes()[1].router, admin)

      assert.deepStrictEqual(admin.listRoutes(), [{ path: '/users', methods: ['GET', 'HEAD'], router: undefined }])
    })
  })

  describe('app.serverOptions()', function () {
    it("should make a server whose req and res have the app's prototypes", async function () {
      // test only: an app, and what its first request saw
      const app = express()
      app.get('/', (req, res) => res.send('ok'))
      let protos

      const server = http.createServer(app.serverOptions(), app)
      server.listen(0)

      // test only: the prototypes before the app runs, then one request
      server.prependListener('request', (req, res) => {
        protos = [Object.getPrototypeOf(req), Object.getPrototypeOf(res)]
      })
      await once(server, 'listening')
      try {
        await request(server).get('/').expect(200, 'ok')
      } finally {
        server.close()
      }
      assert.deepStrictEqual(protos, [app.request, app.response])
    })
  })

  describe('req.originalRoute', function () {
    function createApp() {
      const app = express()

      app.use((req, res, next) => {
        res.on('finish', () => {
          console.log(req.method, req.originalRoute ?? '(no route)', res.statusCode)
        })
        next()
      })

      const api = express.Router()
      api.get('/users/:id', (req, res) => {
        res.json({ id: req.params.id })
      })
      app.use('/api', api)

      return app
    }

    it('should log the full route pattern', async function () {
      const logged = await captureConsole('log', async function (calls) {
        await request(createApp()).get('/api/users/7').expect(200, { id: '7' })
        await waitFor(calls, 1)
      })
      assert.deepStrictEqual(logged, [['GET', '/api/users/:id', 200]])
    })

    it('should log (no route) when no route matched', async function () {
      const logged = await captureConsole('log', async function (calls) {
        await request(createApp()).get('/nothing').expect(404)
        await waitFor(calls, 1)
      })
      assert.deepStrictEqual(logged, [['GET', '(no route)', 404]])
    })
  })

  describe('req.signal', function () {
    it('should stop the timer and log when the client goes away', async function () {
      const app = express()

      // test only: tells the test the request reached the app
      let reached
      const arrived = new Promise(function (resolve) {
        reached = resolve
      })
      app.use((req, res, next) => {
        reached()
        next()
      })

      app.get('/slow', async (req, res) => {
        try {
          await sleep(5000, undefined, { signal: req.signal })
          res.send('done')
        } catch (err) {
          if (!req.signal.aborted) throw err
          console.log('%s: the client went away', req.originalUrl)
        }
      })

      const server = app.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const started = Date.now()
      try {
        const logged = await captureConsole('log', async function (calls) {
          const req = http.get({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: '/slow' })
          req.on('error', function () {})
          await arrived
          req.destroy()
          await waitFor(calls, 1)
        })
        assert.deepStrictEqual(logged, [['%s: the client went away', '/slow']])
        assert.ok(Date.now() - started < 4000, 'the timer stopped early')
      } finally {
        server.close()
      }
    })

    it('should not abort a request the client waits for', async function () {
      const app = express()
      app.get('/fast', async (req, res) => {
        await sleep(10, undefined, { signal: req.signal })
        res.send('done')
      })
      await request(app).get('/fast').expect(200, 'done')
    })
  })

  describe('the view engines setting', function () {
    const dirs = []

    // test only: a views folder with the given files
    function viewsWith(files) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'express-docs-new-apis-'))
      dirs.push(dir)
      Object.keys(files).forEach(function (name) {
        fs.writeFileSync(path.join(dir, name), files[name])
      })
      return dir
    }

    after(function () {
      dirs.forEach(function (dir) {
        fs.rmSync(dir, { recursive: true })
      })
    })

    function createApp(views) {
      const app = express()
      app.set('views', views) // test only

      app.engine('html', ejs.renderFile)
      app.set('view engine', 'ejs')
      app.set('view engines', ['html'])

      app.get('/about', (req, res) => {
        res.render('about') // views/about.ejs, or else views/about.html
      })

      return app
    }

    it('should render about.ejs when there is one', async function () {
      const views = viewsWith({ 'about.ejs': 'ejs <%= 1 + 1 %>', 'about.html': 'html <%= 2 + 2 %>' })
      await request(createApp(views)).get('/about').expect(200, 'ejs 2')
    })

    it('should render about.html when there is no about.ejs', async function () {
      const views = viewsWith({ 'about.html': 'html <%= 2 + 2 %>' })
      await request(createApp(views)).get('/about').expect(200, 'html 4')
    })

    it('should list every extension tried when nothing is found', async function () {
      const app = createApp(viewsWith({}))
      // test only: the error's message
      app.use((err, req, res, next) => {
        res.status(500).send(err.message)
      })
      await request(app)
        .get('/about')
        .expect(500, /with extension "\.ejs" or "\.html"/)
    })
  })

  describe('strict routing on the mount path', function () {
    it('should tell /docs from /docs/ with strictMount', async function () {
      const app = express()

      const docs = express.Router({ strict: true, strictMount: true })
      docs.get('', (req, res) => res.redirect(301, '/docs/')) // GET /docs
      docs.get('/', (req, res) => res.send('Docs home')) // GET /docs/
      app.use('/docs', docs)

      await request(app).get('/docs').expect(301).expect('Location', '/docs/')
      await request(app).get('/docs/').expect(200, 'Docs home')
    })

    it('should answer both with the / route without strictMount, as Express 5.3.0', async function () {
      // test only: a strict router without strictMount, as the text says
      const app = express()
      const docs = express.Router({ strict: true })
      docs.get('/', (req, res) => res.send('Docs home'))
      docs.get('/a', (req, res) => res.send('a'))
      app.use('/docs', docs)

      await request(app).get('/docs').expect(200, 'Docs home')
      await request(app).get('/docs/').expect(200, 'Docs home')
      await request(app).get('/docs/a').expect(200, 'a')
      await request(app).get('/docs/a/').expect(404)
    })

    it('should tell /blog from /blog/ with the strict mount routing setting', async function () {
      const app = express()

      const blog = express()
      blog.set('strict routing', true)
      blog.set('strict mount routing', true)
      blog.get('/', (req, res) => res.send('Blog home')) // GET /blog/, not GET /blog
      app.use('/blog', blog)

      await request(app).get('/blog/').expect(200, 'Blog home')
      await request(app).get('/blog').expect(404)
    })
  })

  describe('error codes', function () {
    function createApp() {
      const app = express()

      app.get('/report', (req, res) => {
        res.format({
          'text/csv': () => res.send('id,name\n1,tobi\n'),
          'application/json': () => res.json([{ id: 1, name: 'tobi' }])
        })
      })

      app.error((err, req, res, next) => {
        if (err.code !== 'EXPRESS_ERR_NOT_ACCEPTABLE') return next(err)
        res.status(406).send(`Ask for one of: ${err.types.join(', ')}`)
      })

      return app
    }

    it('should answer a type the client accepts', async function () {
      await request(createApp()).get('/report').set('Accept', 'text/csv').expect(200, 'id,name\n1,tobi\n')
    })

    it('should list the types when the client accepts none', async function () {
      await request(createApp())
        .get('/report')
        .set('Accept', 'image/png')
        .expect(406, 'Ask for one of: text/csv, application/json')
    })
  })

  describe('diagnostics channels', function () {
    it('should log a failing handler and trust a loopback proxy', async function () {
      const onTrace = {
        start(ctx) {},
        end(ctx) {},
        asyncStart(ctx) {},
        asyncEnd(ctx) {},
        error(ctx) {
          console.error('%s %s failed in %s:', ctx.req.method, ctx.req.originalUrl, ctx.handler.name, ctx.error)
        }
      }
      dc.tracingChannel('express.router.request').subscribe(onTrace)

      function onApp({ app }) {
        app.set('trust proxy', 'loopback')
      }
      dc.subscribe('express.initialization', onApp)

      try {
        // test only: an app with a handler that throws, and one that answers
        const app = express()
        const boom = new Error('boom')
        app.get('/', function loadUser(req, res) {
          throw boom
        })
        app.get('/ip', (req, res) => res.send(req.ip))

        const logged = await captureConsole('error', async function () {
          await request(app).get('/').expect(500)
        })
        assert.deepStrictEqual(logged, [['%s %s failed in %s:', 'GET', '/', 'loadUser', boom]])

        await request(app).get('/ip').set('X-Forwarded-For', '203.0.113.7').expect(200, '203.0.113.7')
      } finally {
        dc.tracingChannel('express.router.request').unsubscribe(onTrace)
        dc.unsubscribe('express.initialization', onApp)
      }

      // test only: unsubscribed, a new app trusts no proxy again
      const res = await request(express().get('/ip', (req, res) => res.send(req.ip)))
        .get('/ip')
        .set('X-Forwarded-For', '203.0.113.7')
        .expect(200)
      assert.notStrictEqual(res.text, '203.0.113.7')
    })
  })
})
