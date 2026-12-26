// Not in Express 5.3.0: deprecations res makes (src/response.ts), checked in
// this process, where mutation testing can see them (test/fork-deprecations.ts
// checks what they print, in child processes): res.send() given an object, and
// res.set('Content-Type') given an extension, once per process; a render
// callback that threw on a missing view; and none for a redirect given a
// status and a URL.

// 6.x: the master tests of deprecations for behaviour 6.x changes are left
// out here (MIGRATING-6.md lists the changes); test/fork-deprecations.ts
// checks 6.x's one deprecation, EXPRESS_DEP_SEND_JSON.

import assert from 'node:assert'
import path from 'node:path'
import request from 'supertest'
import { freshExpress, warnings } from './support/deprecations'
import tmpl from './support/tmpl'

describe('res deprecations', function () {
  describe('res.render()', function () {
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
