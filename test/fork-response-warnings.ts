// Not in Express 5.3.0: deprecations res makes (src/response.ts), checked in
// this process, where mutation testing can see them (test/fork-deprecations.ts
// checks what they print, in child processes): res.send() given an object, and
// res.set('Content-Type') given an extension, once per process; a render
// callback that threw on a missing view; and none for a redirect given a
// status and a URL.

import assert from 'node:assert'
import path from 'node:path'
import request from 'supertest'
import { freshExpress, warnings } from './support/deprecations'
import tmpl from './support/tmpl'

describe('res deprecations', function () {
  it('warns once for res.send() given an object', async function () {
    const app = freshExpress()()
    app.get('/', function (req, res) {
      res.send({ a: 1 })
    })
    app.get('/again', function (req, res) {
      res.send([1])
    })
    const seen = await warnings(async function () {
      await request(app).get('/').expect(200, { a: 1 })
      await request(app).get('/again').expect(200, [1])
    })
    assert.deepStrictEqual(seen, ['res.send(object): Use res.json(object) instead'])
  })

  describe("res.set('Content-Type')", function () {
    it('warns once for an extension', async function () {
      const app = freshExpress()()
      app.get('/', function (req, res) {
        res.set('Content-Type', 'json').end()
      })
      app.get('/again', function (req, res) {
        res.set('Content-Type', 'html').end()
      })
      const seen = await warnings(async function () {
        await request(app).get('/').expect('Content-Type', 'application/json; charset=utf-8')
        await request(app).get('/again').expect('Content-Type', 'text/html; charset=utf-8')
      })
      assert.deepStrictEqual(seen, ["res.set('Content-Type', 'json'): Use res.type('json') instead"])
    })

    it("doesn't warn for a type, or a value that is no extension", async function () {
      const app = freshExpress()()
      app.get('/', function (req, res) {
        res.set('Content-Type', 'text/plain').end()
      })
      app.get('/other', function (req, res) {
        res.set('Content-Type', 'not-an-extension').end()
      })
      const seen = await warnings(async function () {
        await request(app).get('/').expect('Content-Type', 'text/plain; charset=utf-8')
        await request(app).get('/other').expect('Content-Type', 'not-an-extension')
      })
      assert.deepStrictEqual(seen, [])
    })
  })

  describe('res.render()', function () {
    it('warns when the callback throws on a missing view', async function () {
      const app = freshExpress()()
      app.set('views', path.join(__dirname, 'fixtures'))
      app.engine('tmpl', tmpl)
      app.set('view engine', 'tmpl')
      app.get('/', function (req, res) {
        res.render('nope', function (err: Error) {
          throw err
        })
      })
      const seen = await warnings(function () {
        return request(app).get('/').expect(500)
      })
      assert.deepStrictEqual(seen, [
        'render callback threw on a missing view: in 6.x this ends the process; pass the error to next(err)'
      ])
    })

    it("names the res.render call, not Express's own file", async function () {
      const app = freshExpress()()
      app.set('views', path.join(__dirname, 'fixtures'))
      app.engine('tmpl', tmpl)
      app.set('view engine', 'tmpl')
      app.get('/', function (req, res) {
        res.render('nope', function (err: Error) {
          throw err
        })
      })
      const stacks: string[] = []
      const listener = (err: Error) => {
        stacks.push(err.stack as string)
      }
      process.on('deprecation', listener)
      try {
        await request(app).get('/').expect(500)
      } finally {
        process.removeListener('deprecation', listener)
      }
      assert.strictEqual(stacks.length, 1)
      // the first frame after the message is the handler that called res.render
      assert.ok((stacks[0] as string).split('\n')[1]?.includes(path.basename(__filename)), stacks[0])
    })

    it('warns when the callback of app.render throws on a missing view', async function () {
      const app = freshExpress()()
      app.set('views', path.join(__dirname, 'fixtures'))
      app.engine('tmpl', tmpl)
      app.set('view engine', 'tmpl')
      const seen = await warnings(async function () {
        assert.throws(function () {
          app.render('nope', function (err: Error) {
            throw err
          })
        }, /Failed to lookup view "nope"/)
      })
      assert.deepStrictEqual(seen, [
        'render callback threw on a missing view: in 6.x this ends the process; pass the error to next(err)'
      ])
    })

    it("doesn't warn when render throws for another reason", async function () {
      const app = freshExpress()()
      app.get('/', function (req, res) {
        // no "view engine" and no extension
        res.render('nope', function (err: Error) {
          throw err
        })
      })
      const seen = await warnings(function () {
        return request(app)
          .get('/')
          .expect(500, /No default engine was specified/)
      })
      assert.deepStrictEqual(seen, [])
    })
  })

  it("doesn't warn for res.redirect() given a URL, or a status and a URL", async function () {
    const app = freshExpress()()
    app.get('/', function (req, res) {
      res.redirect('/a')
    })
    app.get('/status', function (req, res) {
      res.redirect(301, '/b')
    })
    const seen = await warnings(async function () {
      await request(app).get('/').expect('Location', '/a').expect(302)
      await request(app).get('/status').expect('Location', '/b').expect(301)
    })
    assert.deepStrictEqual(seen, [])
  })
})
