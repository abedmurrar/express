// Not from upstream: #2263 asked for this in Express 5, and it never landed.
// MIGRATING-6.md, "The default error log skips 4xx errors".

import assert from 'node:assert'
import express from '../'
import request from 'supertest'

// Runs `handler` in an app with `env` set to production (the test env logs
// nothing), sends one request, and resolves with the response and what the
// default error handler passed to console.error. The log is written from a
// setImmediate scheduled just before the error page, so the capture stays on
// for one more turn of the event loop after the response.
function logged(handler, options?) {
  const opts = options || {}
  const app = express()
  app.set('env', opts.env || 'production')
  if (opts.setup) opts.setup(app)
  app.use(handler)

  const seen = []
  const log = console.error
  console.error = function (value) {
    seen.push(value)
  }
  return request(app)
    .post(opts.path || '/')
    .set('Content-Type', 'application/json')
    .send(opts.body || '{}')
    .then(function (res) {
      return new Promise<any>(setImmediate).then(function () {
        return { res: res, seen: seen }
      })
    })
    .finally(function () {
      console.error = log
    })
}

function withProps(props) {
  return Object.assign(new Error('boom'), props)
}

describe('app', function () {
  describe('default error log', function () {
    it('should log an error without a status, and answer 500', async function () {
      const err = new Error('boom')
      const { res, seen } = await logged(function (req, res, next) {
        next(err)
      })
      assert.strictEqual(res.status, 500)
      assert.deepStrictEqual(seen, [err])
    })

    it('should log an error with a 5xx status', async function () {
      const err = withProps({ status: 503 })
      const { res, seen } = await logged(function (req, res, next) {
        next(err)
      })
      assert.strictEqual(res.status, 503)
      assert.deepStrictEqual(seen, [err])
    })

    for (const [what, props, status] of [
      ['status 400', { status: 400 }, 400],
      ['status 404', { status: 404 }, 404],
      ['status 499', { status: 499 }, 499],
      ['statusCode 401 and no status', { statusCode: 401 }, 401],
      ['an invalid status and statusCode 403', { status: 200, statusCode: 403 }, 403],
      ['status 404 and statusCode 500', { status: 404, statusCode: 500 }, 404],
      ['statusCode 400 and no status', { statusCode: 400 }, 400],
      ['status 600, which is not one, and statusCode 404', { status: 600, statusCode: 404 }, 404]
    ]) {
      it('should not log an error with ' + what + ', and still answer ' + status, async function () {
        const { res, seen } = await logged(function (req, res, next) {
          next(withProps(props))
        })
        assert.strictEqual(res.status, status)
        assert.deepStrictEqual(seen, [])
      })
    }

    for (const [what, props, status] of [
      ['status 400 as a string', { status: '400' }, 500],
      ['status 600', { status: 600 }, 500],
      ['status 399', { status: 399 }, 500],
      ['status 500 and statusCode 404', { status: 500, statusCode: 404 }, 500],
      ['statusCode 404 as a string', { statusCode: '404' }, 500],
      ['statusCode 399', { statusCode: 399 }, 500],
      ['statusCode 500', { statusCode: 500 }, 500]
    ]) {
      it('should log an error with ' + what + ', which answers ' + status, async function () {
        const err = withProps(props)
        const { res, seen } = await logged(function (req, res, next) {
          next(err)
        })
        assert.strictEqual(res.status, status)
        assert.deepStrictEqual(seen, [err])
      })
    }

    it('should log a thrown value that is not an object', async function () {
      const { res, seen } = await logged(function () {
        throw 'boom'
      })
      assert.strictEqual(res.status, 500)
      assert.deepStrictEqual(seen, ['boom'])
    })

    it('should not log a body parser 400 or 413', async function () {
      const bad = await logged(
        function (req, res) {
          res.send('parsed')
        },
        { setup: (app) => app.use(express.json()), body: '{"a":' }
      )
      assert.strictEqual(bad.res.status, 400)
      assert.deepStrictEqual(bad.seen, [])

      const large = await logged(
        function (req, res) {
          res.send('parsed')
        },
        { setup: (app) => app.use(express.json({ limit: 2 })), body: '{"a":1}' }
      )
      assert.strictEqual(large.res.status, 413)
      assert.deepStrictEqual(large.seen, [])
    })

    it('should not log a route parameter that does not decode', async function () {
      const { res, seen } = await logged(
        function (req, res) {
          res.send('unreached')
        },
        {
          path: '/users/%E0',
          setup: (app) =>
            app.post('/users/:id', function (req, res) {
              res.send(req.params.id)
            })
        }
      )
      assert.strictEqual(res.status, 400)
      assert.deepStrictEqual(seen, [])
    })

    it('should not log a 404 for an unmatched route', async function () {
      const { res, seen } = await logged(function (req, res, next) {
        next()
      })
      assert.strictEqual(res.status, 404)
      assert.deepStrictEqual(seen, [])
    })

    it('should log nothing in the test env', async function () {
      const { res, seen } = await logged(
        function (req, res, next) {
          next(new Error('boom'))
        },
        { env: 'test' }
      )
      assert.strictEqual(res.status, 500)
      assert.deepStrictEqual(seen, [])
    })
  })
})
