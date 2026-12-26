// Not in Express 5.3.0: the two deprecations req prints once per process, for
// what a client sends (src/request.ts): different Referer and Referrer headers
// read through req.get('referer'), and a query string with more than 1,000
// parameters for a built-in parser. test/fork-deprecations.ts checks what they
// print in child processes; these tests check, in this process, when they are
// made, which mutation testing can see (test/support/deprecations.ts). The
// tests that expect one warning send the second request to another handler.

// 6.x: the master tests of deprecations for behaviour 6.x changes are left
// out here (MIGRATING-6.md lists the changes); test/fork-deprecations.ts
// checks 6.x's one deprecation, EXPRESS_DEP_SEND_JSON.

import assert from 'node:assert'
import request from 'supertest'
import { freshExpress, warnings } from './support/deprecations'

describe('req deprecations made once per process', function () {
  describe("req.get('referer')", function () {
    function app() {
      const app = freshExpress()()
      app.get('/:name', function (req, res) {
        res.send(String(req.get(req.params.name)))
      })
      app.get('/again/:name', function (req, res) {
        res.send(String(req.get(req.params.name)))
      })
      return app
    }

    it("doesn't warn when they are the same, or there is only one", async function () {
      const server = app()
      const seen = await warnings(async function () {
        await request(server)
          .get('/referer')
          .set('Referer', 'https://a.example/')
          .set('Referrer', 'https://a.example/')
          .expect(200, 'https://a.example/')
        await request(server).get('/referer').set('Referrer', 'https://b.example/').expect(200, 'https://b.example/')
        await request(server).get('/referer').set('Referer', 'https://c.example/').expect(200, 'https://c.example/')
      })
      assert.deepStrictEqual(seen, [])
    })
  })

  describe('req.query', function () {
    function app(parser?: unknown) {
      const app = freshExpress()()
      if (parser !== undefined) app.set('query parser', parser)
      app.get('/', function (req, res) {
        res.send(String(Object.keys(req.query).length))
      })
      app.get('/again', function (req, res) {
        res.send(String(Object.keys(req.query).length))
      })
      return app
    }

    it("doesn't warn for 1000 parameters", async function () {
      const seen = await warnings(function () {
        return request(app())
          .get('/?' + 'a=1'.padEnd(4, '&').repeat(999) + 'b=2')
          .expect(200, '2')
      })
      assert.deepStrictEqual(seen, [])
    })

    it("doesn't warn for a request with no query string", async function () {
      const seen = await warnings(function () {
        return request(app()).get('/').expect(200, '0')
      })
      assert.deepStrictEqual(seen, [])
    })

    it("doesn't warn for a custom parser", async function () {
      const seen = await warnings(function () {
        return request(
          app(function () {
            return {}
          })
        )
          .get('/?' + '&'.repeat(1000))
          .expect(200, '0')
      })
      assert.deepStrictEqual(seen, [])
    })
  })
})
