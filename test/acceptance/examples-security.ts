// The security bugs fixed in the examples: lookups by a request's value that
// found inherited properties (expressjs/express#7496), unescaped output
// (#7495) and a quadratic regular expression (#6689).

import assert from 'node:assert'
import childProcess from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import request from 'supertest'

const examples = path.join(__dirname, '..', '..', 'examples')

describe('examples: lookups by a value from the request', function () {
  const keys = ['__proto__', 'constructor', 'length', 'map', '9']

  afterEach(function () {
    // so that a failing test doesn't break the ones after it
    delete (Array.prototype as any).name
    delete (Array.prototype as any).email
  })

  keys.forEach(function (key) {
    it('route-separation should have no user ' + key, function (done) {
      request(load('route-separation'))
        .get('/user/' + key)
        .expect(404, done)
    })

    it('mvc should have no user or pet ' + key, async function () {
      const app = load('mvc')
      await request(app)
        .get('/user/' + key)
        .expect(404)
      await request(app)
        .get('/pet/' + key)
        .expect(404)
    })

    it('params should have no user ' + key, function (done) {
      request(load('params'))
        .get('/user/' + key)
        .expect(404, done)
    })

    it('route-middleware should have no user ' + key, function (done) {
      request(load('route-middleware'))
        .get('/user/' + key)
        .expect(500, /Failed to load user/, done)
    })

    it('resource should have no user ' + key, function (done) {
      request(load('resource'))
        .get('/users/' + key)
        .expect(200, { error: 'Cannot find user' }, done)
    })

    it('web-service should have no repos of ' + key, function (done) {
      request(load('web-service'))
        .get('/api/user/' + key + '/repos?api-key=foo')
        .expect(404, { error: "Sorry, can't find that" }, done)
    })

    it('auth should have no user ' + key, async function () {
      await request(load('auth'))
        .post('/login')
        .type('urlencoded')
        .send({ username: key, password: 'foobar' })
        .expect('Location', '/login')
        .expect(302)
    })
  })

  it('route-separation should not change Array.prototype', async function () {
    await request(load('route-separation'))
      .put('/user/__proto__/edit')
      .type('urlencoded')
      .send({ user: { name: 'pwned', email: 'pwned' } })
      .expect(404)
    assert.strictEqual(([] as any).name, undefined)
    assert.strictEqual(([] as any).email, undefined)
  })

  it('mvc should not change Array.prototype', async function () {
    const app = load('mvc')
    await request(app)
      .put('/user/__proto__')
      .type('urlencoded')
      .send({ user: { name: 'pwned' } })
      .expect(404)
    await request(app)
      .put('/pet/__proto__')
      .type('urlencoded')
      .send({ pet: { name: 'pwned' } })
      .expect(404)
    await request(app)
      .post('/user/__proto__/pet')
      .type('urlencoded')
      .send({ pet: { name: 'pwned' } })
      .expect(404)
    assert.strictEqual(([] as any).name, undefined)
  })
})

describe('examples: output', function () {
  it('vhost should escape the path', function (done) {
    request(load('vhost')).get('/%3Cscript%3E').set('Host', 'example.com').expect(200, 'requested &lt;script&gt;', done)
  })

  it('view-constructor should escape the locals', function (done) {
    load('view-constructor').engines['.md']('# {title}', { title: '<script>' }, function (err, html) {
      assert.strictEqual(err, null)
      assert.match(html, /<h1[^>]*>&lt;script&gt;<\/h1>/)
      done()
    })
  })
})

describe('examples: errors', function () {
  it('view-constructor should pass a failed request to the render callback, once', function (done) {
    const https = require('node:https')
    const EventEmitter = require('node:events')
    const original = https.request
    // a request that fails twice, with no network involved
    https.request = function () {
      const req = new EventEmitter()
      req.end = function () {
        process.nextTick(function () {
          req.emit('error', new Error('offline'))
          req.emit('error', new Error('again'))
        })
      }
      return req
    }
    request(load('view-constructor'))
      .get('/')
      .expect(500, function (err) {
        https.request = original
        done(err)
      })
  })

  it('view-constructor should not render the answer for a missing template', async function () {
    const https = require('node:https')
    const { PassThrough } = require('node:stream')
    const original = https.request
    https.request = function (_options, onResponse) {
      const res = Object.assign(new PassThrough(), { statusCode: 404 })
      process.nextTick(onResponse, res)
      res.end('404: Not Found')
      return { on() {}, end() {} }
    }
    try {
      await request(load('view-constructor'))
        .get('/')
        .expect(500, /Failed to fetch \/abedmurrar\/express\/master\/examples\/markdown\/views\/index\.md: 404/)
    } finally {
      https.request = original
    }
  })
})

describe('examples: templates', function () {
  // the old expression needed over 20 seconds for these, past the test's 10
  const braces = '{'.repeat(200000)

  it('markdown should take a run of braces in linear time', function (done) {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'express-markdown-')), 'braces.md')
    fs.writeFileSync(file, braces)

    load('markdown').engines['.md'](file, {}, function (err, html) {
      fs.rmSync(path.dirname(file), { recursive: true })
      assert.strictEqual(err, null)
      assert.strictEqual(html, '<p>' + braces + '</p>\n')
      done()
    })
  })

  it('view-constructor should take a run of braces in linear time', function (done) {
    load('view-constructor').engines['.md'](braces, {}, function (err, html) {
      assert.strictEqual(err, null)
      assert.strictEqual(html, '<p>' + braces + '</p>\n')
      done()
    })
  })
})

describe('examples: starting', function () {
  // module.parent is undefined in a module loaded with import, so the examples
  // started a server there (#7092). static-files has no check: it always starts.
  it('should not listen when they are imported', function () {
    const script = [
      "import http from 'node:http'",
      "import { pathToFileURL } from 'node:url'",
      "http.Server.prototype.listen = function () { throw new Error('listen') }",
      'for (const file of process.argv.slice(1)) await import(pathToFileURL(file))'
    ].join('\n')
    const files = fs
      .readdirSync(examples)
      .filter(function (name) {
        return name !== 'static-files' && fs.statSync(path.join(examples, name)).isDirectory()
      })
      .map(function (name) {
        return path.join(examples, name, 'index.js')
      })
      .concat(path.join(examples, 'session', 'redis.js'))

    const run = childProcess.spawnSync(process.execPath, ['--input-type=module', '-e', script, '--'].concat(files), {
      encoding: 'utf8'
    })

    assert.ok(files.length > 20)
    assert.strictEqual(run.status, 0, run.stderr)
  })
})

function load(name) {
  return require(path.join(examples, name))
}
