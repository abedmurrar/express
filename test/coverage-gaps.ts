// Tests for code paths no other test reached (found by the coverage
// report). Each pins today's behaviour.

import assert from 'node:assert'
import path from 'node:path'
import express from '../'
import request from 'supertest'
import type { AddressInfo } from 'node:net'

const FIXTURES = path.join(__dirname, 'fixtures')

// Express's deprecations are Node's DeprecationWarnings (6.x), which
// test/support/env.js turns off with process.noDeprecation: turned back on
// while capturing, so one would reach the 'warning' event
function captureDeprecations() {
  const seen = []
  const noDeprecation = process.noDeprecation
  function onWarning(warning) {
    if (warning.name === 'DeprecationWarning') seen.push(warning.message)
  }
  process.noDeprecation = false
  process.on('warning', onWarning)
  return {
    seen: seen,
    stop: function () {
      process.removeListener('warning', onWarning)
      process.noDeprecation = noDeprecation
    }
  }
}

describe('coverage gaps', function () {
  // 6.x: res.redirect throws where Express 5 printed a deprecation
  // (MIGRATING-6.md, "res.redirect throws on a bad url or status")
  describe('res.redirect argument errors', function () {
    const cases = [
      ['no url', [], 'EXPRESS_ERR_REDIRECT_URL_REQUIRED', 'url argument is required to res.redirect'],
      ['an empty url', [''], 'EXPRESS_ERR_REDIRECT_URL_REQUIRED', 'url argument is required to res.redirect'],
      [
        'a status and no url',
        [302, undefined],
        'EXPRESS_ERR_REDIRECT_URL_REQUIRED',
        'url argument is required to res.redirect'
      ],
      [
        'a url that is not a string',
        [302, 42],
        'EXPRESS_ERR_REDIRECT_URL_NOT_STRING',
        'res.redirect: url must be a string'
      ],
      ['an array url', [['/a']], 'EXPRESS_ERR_REDIRECT_URL_NOT_STRING', 'res.redirect: url must be a string'],
      [
        'a status that is not a number',
        ['302', '/next'],
        'EXPRESS_ERR_REDIRECT_STATUS_NOT_NUMBER',
        'res.redirect: status must be a number'
      ],
      [
        // read as status '/next' and url 301: the url is checked first
        'the url first and the status second',
        ['/next', 301],
        'EXPRESS_ERR_REDIRECT_URL_NOT_STRING',
        'res.redirect: url must be a string'
      ]
    ]

    for (const [what, args, code, message] of cases) {
      it('throws a TypeError for ' + what, function (done) {
        const app = express()
        let thrown
        app.get('/', function (req, res) {
          try {
            res.redirect.apply(res, args)
          } catch (err) {
            thrown = err
            throw err
          }
        })
        app.use(function (err, req, res, next) {
          res.status(500).send(err.code)
        })
        request(app)
          .get('/')
          .expect(500, code, function (err, res) {
            if (err) return done(err)
            assert.ok(thrown instanceof TypeError)
            assert.strictEqual(thrown.message, message)
            assert.strictEqual(res.headers.location, undefined)
            done()
          })
      })
    }

    it('still redirects with a status and a url', function (done) {
      const app = express()
      app.get('/', function (req, res) {
        res.redirect(301, '/next')
      })
      request(app).get('/').expect('Location', '/next').expect(301, done)
    })
  })

  describe('router', function () {
    it('does not treat a mount path as matching a longer segment', function (done) {
      const app = express()
      app.use('/foo', function (req, res) {
        res.send('mounted')
      })
      app.use(function (req, res) {
        res.send('fell through')
      })
      request(app).get('/foobar').expect(200, 'fell through', done)
    })

    // 6.x: only native promises are awaited (MIGRATING-6.md); a thenable is
    // an ordinary return value, so its `then` is never called and nothing
    // is deprecated.
    for (const kind of ['handler', 'error handler', 'param callback']) {
      it('does not wait for a Promise-like value from a ' + kind, function (done) {
        const dep = captureDeprecations()
        const app = express()
        let called = 0
        const thenable = {
          then: function (resolve, reject) {
            called++
            reject(new Error('from thenable'))
          }
        }
        function subject(req, res, next) {
          next()
          return thenable
        }
        if (kind === 'param callback') app.param('id', subject)
        if (kind === 'error handler') {
          app.get('/u/:id', function (req, res, next) {
            next(new Error('first'))
          })
          app.use(function (err, req, res, next) {
            next()
            return thenable
          })
        }
        app.get('/u/:id', function (req, res) {
          res.send('reached')
        })
        if (kind === 'handler') app.use(subject)
        app.use(function (req, res) {
          res.send('fell through')
        })
        app.use(function (err, req, res, next) {
          res.status(500).send(err.message)
        })
        request(app)
          .get(kind === 'handler' ? '/other' : '/u/7')
          .expect(200, kind === 'handler' ? 'fell through' : 'reached', function (err) {
            dep.stop()
            if (err) return done(err)
            assert.strictEqual(called, 0, 'then() was called')
            assert.deepStrictEqual(
              dep.seen.filter(function (m) {
                return /Promise-like/.test(m)
              }),
              []
            )
            done()
          })
      })
    }

    // 6.x: res.format() callbacks follow the same rule (MIGRATING-6.md)
    it('does not wait for a Promise-like value from a res.format() callback', function (done) {
      const app = express()
      let called = 0
      app.get('/', function (req, res, next) {
        res.format({
          text: function () {
            res.send('sent')
            return {
              then: function (resolve, reject) {
                called++
                reject(new Error('from thenable'))
              }
            }
          }
        })
      })
      app.use(function (err, req, res, next) {
        next(err)
      })
      request(app)
        .get('/')
        .set('Accept', 'text/plain')
        .expect(200, 'sent', function (err) {
          if (err) return done(err)
          assert.strictEqual(called, 0, 'then() was called')
          done()
        })
    })

    it('waits for a native promise from another realm', function (done) {
      const vm = require('node:vm')
      const app = express()
      app.get('/', function () {
        return vm.runInNewContext('Promise.reject(new Error("from another realm"))')
      })
      app.use(function (err, req, res, next) {
        res.status(500).send(err.message)
      })
      request(app).get('/').expect(500, 'from another realm', done)
    })

    it('does not wait for an object that only inherits from Promise.prototype', function (done) {
      const app = express()
      app.use(function (req, res, next) {
        next()
        return Object.create(Promise.prototype)
      })
      app.use(function (req, res) {
        res.send('ok')
      })
      app.use(function (err, req, res, next) {
        res.status(500).send(err.message)
      })
      request(app).get('/').expect(200, 'ok', done)
    })

    it('reports a param callback promise rejected without a reason', function (done) {
      const app = express()
      app.param('id', function () {
        return Promise.reject(undefined)
      })
      app.get('/u/:id', function (req, res) {
        res.send('unreachable')
      })
      app.use(function (err, req, res, next) {
        res.status(500).send(err.message)
      })
      request(app).get('/u/7').expect(500, 'Rejected promise', done)
    })
  })

  describe('res.sendFile with a 304 status already set', function () {
    it('treats the response as cacheable and sends no body', function (done) {
      const app = express()
      app.get('/', function (req, res) {
        res.status(304).sendFile(path.join(FIXTURES, 'name.txt'))
      })
      request(app).get('/').expect(304, '', done)
    })
  })
})

describe('coverage gaps: routing edge cases', function () {
  const http = require('node:http')
  const Layer = require('../lib/router/lib/layer')

  it('a RegExp mount that matches only part of a segment falls through', function (done) {
    const app = express()
    app.use(/\/foo/, function (req, res) {
      res.send('mounted')
    })
    app.use(function (req, res) {
      res.send('fell through')
    })
    request(app).get('/foobar').expect(200, 'fell through', done)
  })

  it('routes an absolute-form URL that has a query string', function (done) {
    const app = express()
    app.get('/path', function (req, res) {
      res.json([req.path, req.query.x])
    })
    const server = app.listen(0, '127.0.0.1', function () {
      http.get(
        {
          host: '127.0.0.1',
          port: (server.address() as AddressInfo).port,
          path: 'http://example.com/path?x=1',
          headers: { host: 'example.com' }
        },
        function (res) {
          let body = ''
          res.on('data', function (c) {
            body += c
          })
          res.on('end', function () {
            server.close()
            assert.strictEqual(res.statusCode, 200)
            assert.deepStrictEqual(JSON.parse(body), ['/path', '1'])
            done()
          })
        }
      )
    })
  })

  it('matches nested path arrays, loosening the trailing slash', function (done) {
    const app = express()
    // @ts-expect-error a nested path array, which Express flattens
    app.get([['/a', '/b'], '/c'], function (req, res) {
      res.send(req.path)
    })
    request(app).get('/b/').expect(200, '/b/', done)
  })

  it('builds a Layer without an options object', function () {
    const layer = new Layer('/x', undefined, function named() {})
    assert.strictEqual(layer.name, 'named')
    assert.ok(layer.match('/x'))
    assert.ok(layer.match('/x/'))
  })

  it('res.sendFile answers a fresh conditional request with a 304 status already set', function (done) {
    const app = express()
    app.get('/', function (req, res) {
      res.status(304).sendFile(path.join(FIXTURES, 'name.txt'))
    })
    request(app).get('/').set('If-None-Match', '*').expect(304, '', done)
  })
})
