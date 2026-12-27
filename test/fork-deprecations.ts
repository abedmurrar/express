// Not in Express 5.3.0: deprecation warnings for what the fork's 6.x line
// removes or changes (ROADMAP.md, "Our 6.0"), and for res.send(object)
// (expressjs/express#2249). On 6.x they are Node's own DeprecationWarnings,
// with a code (utils.deprecate), where 5.x printed them through depd. Each
// case runs in its own Node process, because each warning prints once per
// process to stderr, and test/support/env.js turns them off for the rest of
// the suite with process.noDeprecation. The child keeps the parent's
// environment otherwise, so its coverage is still collected.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import request from 'supertest'
import { freshExpress } from './support/deprecations'

const ROOT = path.join(__dirname, '..')

// Runs `body` with `express`, `request` (supertest) and `assert` in scope,
// inside an async function, and returns the deprecation lines it printed.
function run(body, options?): any {
  const opts = options || {}
  const env = Object.assign({}, process.env, opts.env)
  if (!opts.env || !('NO_DEPRECATION' in opts.env)) delete env.NO_DEPRECATION
  const script =
    'const express = require(' +
    JSON.stringify(ROOT) +
    ');\n' +
    'const request = require(' +
    JSON.stringify(path.join(ROOT, 'node_modules', 'supertest')) +
    ');\n' +
    "const assert = require('node:assert');\n" +
    '(async function () {\n' +
    body +
    '\n})().catch(function (err) { console.log("FAILED " + err.stack); process.exitCode = 1 });\n'
  const child = spawnSync(process.execPath, (opts.args || []).concat(['-e', script]), {
    cwd: ROOT,
    encoding: 'utf8',
    env: env
  })
  if (opts.stderr) return child
  assert.strictEqual(child.status, 0, child.stdout + child.stderr)
  return child.stderr.split('\n').filter(function (line) {
    return line.indexOf('DeprecationWarning') !== -1
  })
}

// "(node:<pid>) [<code>] DeprecationWarning: <message>", as "<code>: <message>"
const LINE = /^\(node:\d+\) \[([A-Z_]+)\] DeprecationWarning: (.*)$/

function messages(lines) {
  return lines.map(function (line) {
    const m = LINE.exec(line)
    assert.ok(m, line)
    return m[1] + ': ' + m[2]
  })
}

// The warnings Express emits while `fn` runs, as process.emitWarning's
// arguments. `fn` gets a fresh copy of Express. In this process, so mutation
// testing sees what these tests check.
async function emitted(fn: (express) => unknown) {
  const calls = []
  const { emitWarning } = process
  process.emitWarning = function (...args) {
    calls.push(args)
  }
  try {
    await fn(freshExpress())
  } finally {
    process.emitWarning = emitWarning
  }
  return calls
}

describe('deprecations in this process', function () {
  it('are DeprecationWarnings with a code, once per code', async function () {
    const calls = await emitted(function () {
      const { deprecate } = require('../lib/utils')
      deprecate('CODE_A', 'first')
      deprecate('CODE_A', 'again')
      deprecate('CODE_B', 'second')
    })
    assert.deepStrictEqual(calls, [
      ['first', { type: 'DeprecationWarning', code: 'CODE_A' }],
      ['second', { type: 'DeprecationWarning', code: 'CODE_B' }]
    ])
  })

  it('come once from res.send() with an object, array, number or boolean', async function () {
    for (const [body, type] of [
      [{ a: 1 }, 'object'],
      [[1], 'object'],
      [42, 'number'],
      [true, 'boolean']
    ]) {
      const calls = await emitted(async function (express) {
        const app = express()
        app.get('/', (req, res) => res.send(body))
        await request(app).get('/').expect(200, JSON.stringify(body))
        await request(app).get('/').expect(200)
      })
      assert.deepStrictEqual(calls, [
        [
          'res.send(' + type + '): Use res.json(' + type + ') instead',
          { type: 'DeprecationWarning', code: 'EXPRESS_DEP_SEND_JSON' }
        ]
      ])
    }
  })

  it('do not come from res.send() with a string, Buffer, null or undefined, nor from res.json()', async function () {
    const calls = await emitted(async function (express) {
      const app = express()
      app.get('/string', (req, res) => res.send('hi'))
      app.get('/buffer', (req, res) => res.send(Buffer.from('hi')))
      app.get('/null', (req, res) => res.send(null))
      app.get('/undefined', (req, res) => res.send())
      app.get('/json', (req, res) => res.json({ a: 1 }))
      for (const path of ['/string', '/buffer', '/null', '/undefined', '/json'])
        await request(app).get(path).expect(200)
    })
    assert.deepStrictEqual(calls, [])
  })
})

describe('deprecations', function () {
  describe('res.send(object)', function () {
    it('warns once per process, naming res.json, for an object, array, number or boolean', function () {
      const lines = run(
        [
          'const app = express()',
          "app.get('/o', function (req, res) { res.send({ a: 1 }) })",
          "app.get('/a', function (req, res) { res.send([1]) })",
          "app.get('/n', function (req, res) { res.send(42) })",
          "app.get('/b', function (req, res) { res.send(true) })",
          "await request(app).get('/o').expect('Content-Type', /json/).expect(200, '{\"a\":1}')",
          "await request(app).get('/o').expect(200, '{\"a\":1}')",
          "await request(app).get('/a').expect(200, '[1]')",
          "await request(app).get('/n').expect(200, '42')",
          "await request(app).get('/b').expect(200, 'true')"
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), ['EXPRESS_DEP_SEND_JSON: res.send(object): Use res.json(object) instead'])
    })

    it('names the type of the first value it sees', function () {
      const lines = run(
        [
          'const app = express()',
          "app.get('/', function (req, res) { res.send(42) })",
          "await request(app).get('/').expect(200, '42')"
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), ['EXPRESS_DEP_SEND_JSON: res.send(number): Use res.json(number) instead'])
    })

    it('does not warn for res.json, res.jsonp, or a string, Buffer, binary, null or undefined body', function () {
      const lines = run(
        [
          'const app = express()',
          "app.get('/json', function (req, res) { res.json({ a: 1 }) })",
          "app.get('/jsonp', function (req, res) { res.jsonp({ a: 1 }) })",
          "app.get('/string', function (req, res) { res.send('hi') })",
          "app.get('/buffer', function (req, res) { res.send(Buffer.from('hi')) })",
          "app.get('/view', function (req, res) { res.send(new Uint16Array([1])) })",
          "app.get('/ab', function (req, res) { res.send(new ArrayBuffer(2)) })",
          "app.get('/null', function (req, res) { res.send(null) })",
          "app.get('/undefined', function (req, res) { res.send() })",
          "app.get('/status', function (req, res) { res.sendStatus(204) })",
          "for (const p of ['/json', '/jsonp', '/string', '/buffer', '/view', '/ab', '/null', '/undefined', '/status']) {",
          '  await request(app).get(p)',
          '}'
        ].join('\n')
      )
      assert.deepStrictEqual(lines, [])
    })
  })

  describe("req.get('referer')", function () {
    it('does not warn when Referer and Referrer differ', function () {
      const lines = run(
        [
          'const app = express()',
          "app.get('/', function (req, res) { res.send(req.get('Referer') + ' ' + req.header('referrer')) })",
          "await request(app).get('/').set('Referer', 'https://a.example/').set('Referrer', 'https://b.example/')",
          "  .expect(200, 'https://a.example/ https://a.example/')"
        ].join('\n')
      )
      assert.deepStrictEqual(lines, [])
    })
  })

  describe('utils.deprecate', function () {
    // res.send(object) keeps a flag of its own, so the helper's once per
    // process is tested here: it is the only check a later deprecation needs
    it('prints each code once per process', function () {
      const lines = run(
        [
          'const { deprecate } = require(' + JSON.stringify(path.join(ROOT, 'lib', 'utils')) + ')',
          "deprecate('EXPRESS_DEP_A', 'first')",
          "deprecate('EXPRESS_DEP_A', 'again')",
          "deprecate('EXPRESS_DEP_B', 'other')"
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), ['EXPRESS_DEP_A: first', 'EXPRESS_DEP_B: other'])
    })
  })

  describe('createError with a status that is not an error (vendored http-errors)', function () {
    it('warns once per process, where http-errors 2.0.1 warned through depd', function () {
      const lines = run(
        [
          'const createError = require(' + JSON.stringify(path.join(ROOT, 'lib', 'http-errors')) + ')',
          'const err = createError(302, "Found it")',
          'assert.strictEqual(err.status, 302)',
          'assert.strictEqual(err.message, "Found it")',
          'createError(399)',
          'createError(404)',
          'createError(600)'
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), [
        'EXPRESS_DEP_HTTP_ERRORS_STATUS: non-error status code; use only 4xx or 5xx status codes'
      ])
    })

    it("warns for a body parser's verify function that throws an error with a 3xx status", function () {
      const lines = run(
        [
          'const app = express()',
          'app.use(express.json({ verify: function () { throw Object.assign(new Error("moved"), { status: 302 }) } }))',
          "app.post('/', function (req, res) { res.end() })",
          "await request(app).post('/').set('Content-Type', 'application/json').send('{}').expect(500)"
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), [
        'EXPRESS_DEP_HTTP_ERRORS_STATUS: non-error status code; use only 4xx or 5xx status codes'
      ])
    })

    it('stays silent for 4xx and 5xx', function () {
      const lines = run(
        [
          'const createError = require(' + JSON.stringify(path.join(ROOT, 'lib', 'http-errors')) + ')',
          'createError(400)',
          'createError(599)',
          'new createError.NotFound()'
        ].join('\n')
      )
      assert.deepStrictEqual(lines, [])
    })
  })

  describe('turning them off', function () {
    // 6.x has one deprecation, EXPRESS_DEP_SEND_JSON: the render callback
    // warning went with the async view lookup (MIGRATING-6.md)
    const body = [
      'const app = express()',
      "app.get('/', function (req, res) { res.send({ a: 1 }) })",
      "await request(app).get('/').expect(200)"
    ].join('\n')

    it('prints it without a flag', function () {
      assert.strictEqual(run(body).length, 1)
    })

    it('honours --no-deprecation', function () {
      assert.deepStrictEqual(run(body, { args: ['--no-deprecation'] }), [])
    })

    it('honours --disable-warning with its code, and not with another', function () {
      assert.deepStrictEqual(run(body, { args: ['--disable-warning=EXPRESS_DEP_SEND_JSON'] }), [])
      assert.deepStrictEqual(
        messages(run(body, { args: ['--disable-warning=EXPRESS_DEP_OTHER'] })).map((m) => m.split(':')[0]),
        ['EXPRESS_DEP_SEND_JSON']
      )
    })

    // Node throws the warning on a later tick, so it ends the process
    it('honours --throw-deprecation: the warning is thrown, with its code', function () {
      const child = run(
        [
          'const app = express()',
          "app.get('/', function (req, res) { res.send({ a: 1 }) })",
          "await request(app).get('/')"
        ].join('\n'),
        { args: ['--throw-deprecation'], stderr: true }
      )
      assert.notStrictEqual(child.status, 0)
      assert.match(child.stderr, /DeprecationWarning: res\.send\(object\): Use res\.json\(object\) instead/)
      assert.match(child.stderr, /code: 'EXPRESS_DEP_SEND_JSON'/)
    })

    // 6.x: depd's switch; --no-deprecation or --disable-warning instead
    it('ignores NO_DEPRECATION=express', function () {
      assert.strictEqual(run(body, { env: { NO_DEPRECATION: 'express' } }).length, 1)
    })
  })
})
