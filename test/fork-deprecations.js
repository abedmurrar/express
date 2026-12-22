'use strict'

// Not in Express 5.3.0: deprecation warnings for what the fork's 6.x line
// removes or changes (ROADMAP.md, "Our 6.0"), and for res.send(object)
// (expressjs/express#2249). On 6.x they are Node's own DeprecationWarnings,
// with a code (utils.deprecate), where 5.x printed them through depd. Each
// case runs in its own Node process, because each warning prints once per
// process to stderr, and test/support/env.js turns them off for the rest of
// the suite with process.noDeprecation. The child keeps the parent's
// environment otherwise, so its coverage is still collected.

const assert = require('node:assert')
const path = require('node:path')
const spawnSync = require('node:child_process').spawnSync

const ROOT = path.join(__dirname, '..')

// Runs `body` with `express`, `request` (supertest) and `assert` in scope,
// inside an async function, and returns the deprecation lines it printed.
function run(body, options) {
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

  describe('a render callback that throws on a missing view', function () {
    it('warns once per process, from res.render or app.render, and the error still reaches the error handler', function () {
      const lines = run(
        [
          'const app = express()',
          "app.engine('tmpl', function (file, options, cb) { cb(null, 'unused') })",
          "app.get('/', function (req, res) { res.render('missing.tmpl', function (err) { throw err }) })",
          'app.use(function (err, req, res, next) { res.status(500).send(err.code) })',
          "await request(app).get('/').expect(500, 'EXPRESS_ERR_VIEW_NOT_FOUND')",
          "await request(app).get('/').expect(500, 'EXPRESS_ERR_VIEW_NOT_FOUND')",
          'const thrown = new Error("own")',
          "assert.throws(function () { app.render('missing.tmpl', function () { throw thrown }) }, function (e) { return e === thrown })",
          "assert.throws(function () { app.render('missing.tmpl', function () { throw thrown }) }, function (e) { return e === thrown })"
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), [
        'EXPRESS_DEP_RENDER_CALLBACK_THREW: render callback threw on a missing view: in 6.x this ends the process; pass the error to next(err)'
      ])
    })

    it('warns from app.render too', function () {
      const lines = run(
        [
          'const app = express()',
          "app.engine('tmpl', function (file, options, cb) { cb(null, 'unused') })",
          'const thrown = new Error("own")',
          "assert.throws(function () { app.render('missing.tmpl', function () { throw thrown }) }, function (e) { return e === thrown })"
        ].join('\n')
      )
      assert.deepStrictEqual(messages(lines), [
        'EXPRESS_DEP_RENDER_CALLBACK_THREW: render callback threw on a missing view: in 6.x this ends the process; pass the error to next(err)'
      ])
    })

    it('does not warn for a callback that passes the error on, or for res.render without a callback', function () {
      const lines = run(
        [
          'const app = express()',
          "app.engine('tmpl', function (file, options, cb) { cb(null, 'unused') })",
          "app.get('/cb', function (req, res, next) { res.render('missing.tmpl', function (err) { next(err) }) })",
          "app.get('/plain', function (req, res) { res.render('missing.tmpl') })",
          "app.get('/no-engine', function (req, res) { res.render('index', function (err) { throw err }) })",
          'app.use(function (err, req, res, next) { res.status(500).send(err.code) })',
          "await request(app).get('/cb').expect(500, 'EXPRESS_ERR_VIEW_NOT_FOUND')",
          "await request(app).get('/plain').expect(500, 'EXPRESS_ERR_VIEW_NOT_FOUND')",
          "await request(app).get('/no-engine').expect(500, 'EXPRESS_ERR_NO_DEFAULT_ENGINE')"
        ].join('\n')
      )
      assert.deepStrictEqual(lines, [])
    })
  })

  describe('turning them off', function () {
    const body = [
      'const app = express()',
      "app.engine('tmpl', function (file, options, cb) { cb(null, 'unused') })",
      "app.get('/', function (req, res) { res.send({ a: 1 }) })",
      "app.get('/view', function (req, res) { res.render('missing.tmpl', function (err) { throw err }) })",
      'app.use(function (err, req, res, next) { res.status(500).send(err.code) })',
      "await request(app).get('/').expect(200)",
      "await request(app).get('/view').expect(500)"
    ].join('\n')

    it('prints both without a flag', function () {
      assert.strictEqual(run(body).length, 2)
    })

    it('honours --no-deprecation', function () {
      assert.deepStrictEqual(run(body, { args: ['--no-deprecation'] }), [])
    })

    it('honours --disable-warning with one code, for that warning only', function () {
      const lines = run(body, { args: ['--disable-warning=EXPRESS_DEP_SEND_JSON'] })
      assert.deepStrictEqual(
        messages(lines).map((m) => m.split(':')[0]),
        ['EXPRESS_DEP_RENDER_CALLBACK_THREW']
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
      assert.strictEqual(run(body, { env: { NO_DEPRECATION: 'express' } }).length, 2)
    })
  })
})
