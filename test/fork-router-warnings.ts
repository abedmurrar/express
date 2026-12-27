// Not in Express 5.3.0: registration-time warnings on the `express:router`
// debug section (src/router/lib/warnings.ts), for a path no request can
// match (expressjs/express#2511) and for a route registered twice on the same
// router. They print only with NODE_DEBUG=express:router (or express:*), and
// are worked out only then, when the path or route is registered.

import assert from 'node:assert'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import request from 'supertest'
import { forgetExpress } from './support/deprecations'

const ROOT = path.join(__dirname, '..')
const util = require('node:util') // to replace its debuglog, below

// logged() gives the functions it runs a copy of Express with the section on
let express = require('../')

function noop(req, res) {
  res.end()
}

// Runs fn with `express` as a fresh copy of Express whose `express:router`
// section is on, or off, and returns the lines it logged there. util.debuglog
// reads NODE_DEBUG once, when the process starts, so the copy gets a stand-in
// for it, made as Node makes the real one. In this process, and not in a child
// with NODE_DEBUG set, so mutation testing sees these tests; the tests of
// NODE_DEBUG itself use a child, below.
// `beforeLoad` runs before the copy loads.
function logged(fn, enabled = true, beforeLoad?) {
  const lines = []
  const { debuglog } = util
  const plain = express
  util.debuglog = function (section) {
    if (section !== 'express:router') return debuglog.apply(this, arguments)
    const log = function (...args) {
      if (enabled) lines.push('express:router ' + util.format(...args))
    }
    return Object.defineProperty(log, 'enabled', { get: () => enabled })
  }
  try {
    forgetExpress()
    if (beforeLoad) beforeLoad()
    express = require('../lib/express.js')
    fn()
  } finally {
    util.debuglog = debuglog
    express = plain
  }
  return lines
}

// Runs a script in a new Node process, with `express` in scope and only the
// given debug variables set, and returns the lines it logged on the section.
// "EXPRESS:ROUTER <pid>: message" comes back as "express:router message".
function loggedInChild(script, vars) {
  const env = Object.assign({}, process.env, vars)
  if (!('NODE_DEBUG' in vars)) delete env.NODE_DEBUG
  const child = spawnSync(
    process.execPath,
    ['-e', 'const express = require(' + JSON.stringify(ROOT) + ');\n' + script],
    { cwd: ROOT, encoding: 'utf8', env: env }
  )
  assert.strictEqual(child.status, 0, child.stdout + child.stderr)
  return child.stderr
    .split(/^EXPRESS:ROUTER \d+: /m)
    .slice(1)
    .map(function (message) {
      return 'express:router ' + message.replace(/\n$/, '')
    })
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

    // 6.x: Express 5's DEBUG variable no longer turns them on (MIGRATING-6.md)
    it('should be turned on by NODE_DEBUG=express:router, and not by DEBUG', function () {
      const script = "express().get('/foo bar', function (req, res) {})"
      const line = only(loggedInChild(script, { NODE_DEBUG: 'express:router' }))
      const same = logged(function () {
        express().get('/foo bar', noop)
      })
      assert.strictEqual(line, only(same))
      assert.deepStrictEqual(loggedInChild(script, { DEBUG: 'express:router' }), [])
    })

    // path-to-regexp's parse() is only called by the checks (the router's
    // layers use match()), so counting its calls shows whether they ran. The
    // checks take parse() when they load, after path-to-regexp has.
    function parseCalls(enabled) {
      let calls = 0
      logged(
        function () {
          const app = express()
          app.get('/a', noop)
          app.use('/b', noop)
          app.route('/c').get(noop)
        },
        enabled,
        function () {
          const p2r = require('../lib/path-to-regexp')
          const { parse } = p2r
          p2r.parse = function () {
            calls++
            return parse.apply(this, arguments)
          }
        }
      )
      return calls
    }

    it('should not work the checks out when express:router is not enabled', function () {
      assert.strictEqual(parseCalls(false), 0)
      assert.ok(parseCalls(true) >= 3, 'the checks parse each path when enabled')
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
        router.get(['/a', ['/b']], noop)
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

    // A section that is off when the process starts stays off, so nothing a
    // router keeps for it while off could show later.
    it('should print nothing when express:router is not enabled', function () {
      const lines = logged(function () {
        const router = express.Router()
        router.get('/x', noop)
        router.get('/x', noop)
      }, false)
      assert.deepStrictEqual(lines, [])
    })
  })
})
