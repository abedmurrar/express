// Not in Express 5.3.0: the two deprecations req prints once per process, for
// what a client sends (src/request.ts): different Referer and Referrer headers
// read through req.get('referer'), and a query string with more than 1,000
// parameters for a built-in parser. test/fork-deprecations.ts checks what they
// print in child processes; these tests check, in this process, when they are
// made, which mutation testing can see (test/support/deprecations.ts). The
// tests that expect one warning send the second request to another handler.

import assert from 'node:assert'
import request from 'supertest'
import { freshExpress, warnings } from './support/deprecations'

const REFERRER = 'this request has different Referer and Referrer headers; 6.x returns Referer, not Referrer'
const QUERY_LIMIT =
  'req.query: the query string has more than 1000 parameters and the rest were dropped; 6.x answers 400 instead'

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

    it('warns once, naming the header as asked, when Referer and Referrer differ', async function () {
      const server = app()
      const seen = await warnings(async function () {
        await request(server)
          .get('/Referer')
          .set('Referer', 'https://a.example/')
          .set('Referrer', 'https://b.example/')
          .expect(200, 'https://b.example/')
        await request(server)
          .get('/again/referrer')
          .set('Referer', 'https://c.example/')
          .set('Referrer', 'https://d.example/')
          .expect(200, 'https://d.example/')
      })
      assert.deepStrictEqual(seen, ["req.get('Referer'): " + REFERRER])
    })

    it('names the header as asked', async function () {
      const seen = await warnings(function () {
        return request(app())
          .get('/referrer')
          .set('Referer', 'https://a.example/')
          .set('Referrer', 'https://b.example/')
          .expect(200, 'https://b.example/')
      })
      assert.deepStrictEqual(seen, ["req.get('referrer'): " + REFERRER])
    })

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

    it('warns once for more than 1000 parameters', async function () {
      const server = app()
      const seen = await warnings(async function () {
        // 1,001 empty parts in exactly 1,000 characters
        await request(server)
          .get('/?' + '&'.repeat(1000))
          .expect(200)
        await request(server)
          .get('/again?' + 'a=1&'.repeat(1001))
          .expect(200)
      })
      assert.deepStrictEqual(seen, [QUERY_LIMIT])
    })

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

    it('warns for the "extended" parser and for true', async function () {
      for (const parser of ['extended', true]) {
        const seen = await warnings(function () {
          return request(app(parser))
            .get('/?' + '&'.repeat(1000))
            .expect(200)
        })
        assert.deepStrictEqual(seen, [QUERY_LIMIT], String(parser))
      }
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

  describe("app.set('trust proxy', hop count)", function () {
    it('warns with the count, and not for a list of addresses', async function () {
      const express = freshExpress()
      const seen = await warnings(async function () {
        express().set('trust proxy', 2)
        express().set('trust proxy', 'loopback')
      })
      assert.deepStrictEqual(seen, [
        "app.set('trust proxy', 2): a hop count throws in 6.x; list the proxy addresses or subnets instead"
      ])
    })
  })
})
