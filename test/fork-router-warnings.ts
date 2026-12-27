// Not in Express 5.3.0: registration-time warnings on the `express:router`
// debug namespace (src/router/lib/warnings.ts), for a path no request can
// match (expressjs/express#2511) and for a route registered twice on the same
// router. They print only with DEBUG=express:router (or express:*), and are
// worked out only then, when the path or route is registered.

import assert from 'node:assert'
import util from 'node:util'
import debug from 'debug'
import express from '../'
import request from 'supertest'

function noop(req, res) {
  res.end()
}

// Runs fn with the express:router namespace enabled (or not), and returns the
// lines it logged through debug.
function logged(fn, enabled?) {
  const previous = debug.disable()
  const log = debug.log
  const lines = []

  debug.log = function () {
    lines.push(util.format.apply(util, arguments))
  }

  if (enabled !== false) debug.enable('express:router')

  try {
    fn()
  } finally {
    debug.disable()
    if (previous) debug.enable(previous)
    debug.log = log
  }

  return lines
}

function only(lines) {
  assert.strictEqual(lines.length, 1, 'expected one line, got: ' + JSON.stringify(lines))
  return lines[0]
}

describe('express:router warnings', function () {
  describe('a path that can never match', function () {
    it('should name a space, and its encoded form', function () {
      const line = only(
        logged(function () {
          express().get('/foo bar', noop)
        })
      )
      assert.match(
        line,
        /express:router route path '\/foo bar' can never match: " " \(U\+0020\) is never sent unencoded/
      )
      assert.match(line, /write "%20"/)
    })

    it('should let the encoded form match', function (done) {
      const app = express()
      app.get('/foo%20bar', function (req, res) {
        res.send('matched')
      })
      request(app).get('/foo%20bar').expect(200, 'matched', done)
    })

    it('should name control characters', function () {
      const line = only(
        logged(function () {
          express().get('/a\tb', noop)
        })
      )
      assert.match(line, /"\\t" \(U\+0009\)/)
      assert.match(line, /write "%09"/)
    })

    it('should name DEL', function () {
      assert.match(
        only(
          logged(function () {
            express().get('/a\u007fb', noop)
          })
        ),
        /U\+007F/
      )
    })

    it('should name non-ASCII characters, with their UTF-8 encoding', function () {
      const lines = logged(function () {
        const app = express()
        app.get('/café', noop)
        app.get('/中', noop)
      })
      assert.strictEqual(lines.length, 2)
      assert.match(lines[0], /U\+00E9\) is never sent unencoded.*write "%C3%A9"/)
      assert.match(lines[1], /U\+4E2D\) is never sent unencoded.*write "%E4%B8%AD"/)
    })

    it('should give no encoded form for a lone surrogate', function () {
      const line = only(
        logged(function () {
          express().get('/\ud800', noop)
        })
      )
      assert.match(line, /U\+D800\) is never sent unencoded: clients percent-encode it and Node rejects it raw$/)
    })

    it('should name an escaped "?"', function () {
      assert.match(
        only(
          logged(function () {
            express().get('/what\\?', noop)
          })
        ),
        /a "\?" starts the query string, so it is never in the path; write "%3F"/
      )
    })

    it('should name a "#"', function () {
      assert.match(
        only(
          logged(function () {
            express().get('/a#b', noop)
          })
        ),
        /a "#" starts the fragment, which is not part of the path; write "%23"/
      )
    })

    it('should name a path that does not start with "/"', function () {
      assert.match(
        only(
          logged(function () {
            express().get('users', noop)
          })
        ),
        /route path 'users' can never match: it does not start with "\/", and every request path does; write "\/users"/
      )
    })

    it('should check app.use() and router.use() paths', function () {
      const lines = logged(function () {
        const app = express()
        const router = express.Router()
        router.use('/a b', noop)
        app.use('api', router)
        app.use('/sub app', express())
      })
      assert.strictEqual(lines.length, 3)
      assert.match(lines[0], /use path '\/a b' can never match/)
      assert.match(lines[1], /use path 'api' can never match/)
      assert.match(lines[2], /use path '\/sub app' can never match/)
    })

    it('should check router.route() and app.route() paths', function () {
      const lines = logged(function () {
        express.Router().route('/a b')
        express().route('/c d')
      })
      assert.strictEqual(lines.length, 2)
      assert.match(lines[0], /route path '\/a b'/)
      assert.match(lines[1], /route path '\/c d'/)
    })

    it('should check each string of a path array, nested ones included', function () {
      const lines = logged(function () {
        // @ts-expect-error nested path arrays, which the router flattens
        express().get(['/ok', ['/bad one', ['/fine']], /^\/re gex/, 'two'], noop)
      })
      assert.strictEqual(lines.length, 2)
      assert.match(lines[0], /'\/bad one'/)
      assert.match(lines[1], /'two'/)
    })

    it('should not warn for paths a request can match', function () {
      const lines = logged(function () {
        const app = express()
        app.get('/users/:id', noop)
        app.get('/a%20b', noop)
        app.get('/files/*path', noop)
        app.get('{/:lang}/about', noop)
        app.get('/:šošovica', noop)
        app.get('/opt{ ional}', noop)
        // every printable ASCII character a request path can hold raw, escaped where path-to-regexp reserves it
        app.get('/\\!$&\'\\(\\)\\*\\+,;=\\:@-._~\\{\\}\\[\\]|^`"<>%', noop)
        app.options('\\*', noop)
        app.get('', noop)
        app.use('', noop)
        app.get(/^\/re gex$/, noop)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should print nothing when express:router is not enabled', function () {
      const lines = logged(function () {
        express().get('/foo bar', noop)
      }, false)
      assert.deepStrictEqual(lines, [])
    })
  })

  describe('a duplicate route', function () {
    // Not in Express 5.3.0's tests: these come from mutation testing
    it('should log nothing for paths that can match', function () {
      const lines = logged(function () {
        const app = express()
        app.get('/users', noop)
        app.get('/users/:id', noop)
        app.get('/', noop)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should tell a string path from a regular expression with the same text', function () {
      const lines = logged(function () {
        const app = express()
        // a string key is "s" and the path, a regular expression's "r" and its text
        app.get('r/a/', noop)
        app.get(/a/, noop)
      })
      assert.strictEqual(lines.length, 1, JSON.stringify(lines))
      assert.match(lines[0], /route path 'r\/a\/' can never match/)
    })

    it('should tell an array path from a regular expression with the same text', function () {
      const lines = logged(function () {
        const app = express()
        app.get(['/x/'], noop)
        app.get(/x/, noop)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should name both registrations', function () {
      const line = only(
        logged(function () {
          const app = express()
          app.use(function first(req, res, next) {
            next()
          })
          app.get('/users/:id', function getUser(req, res) {
            res.end()
          })
          app.post('/users/:id', noop)
          app.get('/users/:id', function getUserAgain(req, res) {
            res.end()
          })
        })
      )
      assert.match(
        line,
        /duplicate route GET '\/users\/:id': registered at stack index 1 \(getUser\) and again at stack index 3 \(getUserAgain\); the second runs only when the first calls next\(\)/
      )
    })

    it('should warn for every later duplicate, against the first', function () {
      const lines = logged(function () {
        const router = express.Router()
        router.get('/x', noop)
        router.get('/x', noop)
        router.get('/x', noop)
      })
      assert.strictEqual(lines.length, 2)
      assert.match(lines[0], /stack index 0 \(noop\) and again at stack index 1/)
      assert.match(lines[1], /stack index 0 \(noop\) and again at stack index 2/)
    })

    it('should find routes made with router.route()', function () {
      const line = only(
        logged(function () {
          const router = express.Router()
          router.route('/x').get(noop)
          router.get('/x', noop)
        })
      )
      assert.match(line, /duplicate route GET '\/x'/)
    })

    it('should skip a route made without a router', function () {
      const lines = logged(function () {
        new express.Route('/x').get(noop).get(noop)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should compare .all() handlers as one method', function () {
      const lines = logged(function () {
        const router = express.Router()
        router.all('/x', noop)
        router.get('/x', noop)
        router.all('/x', noop)
      })
      assert.strictEqual(lines.length, 1)
      assert.match(
        lines[0],
        /duplicate route ALL '\/x': registered at stack index 0 \(noop\) and again at stack index 2 \(noop\)/
      )
    })

    it('should compare identical arrays and RegExps', function () {
      const lines = logged(function () {
        const router = express.Router()
        // @ts-expect-error a nested path array, which the router flattens
        router.get(['/a', ['/b']], noop)
        // @ts-expect-error a nested path array, which the router flattens
        router.get(['/a', ['/b']], noop)
        router.get(/^\/r$/i, noop)
        router.get(/^\/r$/i, noop)
      })
      assert.strictEqual(lines.length, 2)
      assert.match(lines[0], /GET \[ '\/a', \[ '\/b' \] \]/)
      assert.match(lines[1], /GET \/\^\\\/r\$\/i/)
    })

    it('should not warn for different paths or methods', function () {
      const lines = logged(function () {
        const router = express.Router()
        router.get('/x', noop)
        router.get('/x/', noop)
        router.get('/X', noop)
        router.post('/x', noop)
        router.all('/x', noop)
        router.get(['/x'], noop)
        router.get(/^\/r$/, noop)
        router.get(/^\/r$/i, noop)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should not warn for more handlers on the same route', function () {
      const lines = logged(function () {
        const router = express.Router()
        router.route('/x').get(noop).get(noop)
        router.get('/y', noop, noop)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should not compare routes of different routers', function () {
      const lines = logged(function () {
        const app = express()
        const router = express.Router()
        const sub = express()
        app.get('/x', noop)
        router.get('/x', noop)
        sub.get('/x', noop)
        app.use(router)
        app.use(sub)
      })
      assert.deepStrictEqual(lines, [])
    })

    it('should print nothing, and keep nothing, when express:router is not enabled', function () {
      const router = express.Router()
      let lines = logged(function () {
        router.get('/x', noop)
        router.get('/x', noop)
      }, false)
      assert.deepStrictEqual(lines, [])

      // the routes above were not recorded, so a third is not a duplicate of them
      lines = logged(function () {
        router.get('/x', noop)
      })
      assert.deepStrictEqual(lines, [])
    })
  })
})
