import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import express from '../'
import request from 'supertest'

// The name, type and, for functions, the name and length of each own property,
// in order.
function shape(obj) {
  return Object.getOwnPropertyNames(obj).map(function (name) {
    const value = obj[name]
    const type = typeof value
    return type === 'function' ? [name, type, value.name, value.length] : [name, type]
  })
}

// Imports the package in a separate Node process, so Node itself (not the test
// runner) resolves the package through the `exports` map. Inside this
// repository `@abedmurrar/express` is the package's own name, so it resolves
// to this package. (`express` in node_modules is npm's Express 5.3.0, which a
// dev dependency brings in as a peer.)
function esmExports() {
  const script = [
    "import { createRequire } from 'node:module'",
    "const require = createRequire(process.cwd() + '/')",
    "const ours = await import('@abedmurrar/express')",
    "const base = await import('express-baseline')",
    "const cjs = require('@abedmurrar/express')",
    'const keys = Object.keys(ours)',
    'console.log(JSON.stringify({',
    '  keys,',
    '  baseKeys: Object.keys(base),',
    "  same: keys.filter((k) => (k === 'default' || k === 'module.exports' ? ours[k] === cjs : ours[k] === cjs[k])),",
    "  entry: import.meta.resolve('@abedmurrar/express')",
    '}))'
  ].join('\n')
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8'
  })
  return JSON.parse(out)
}

describe('export shape', function () {
  const baseline = require('express-baseline')

  it('require("@abedmurrar/express") resolves to this package', function () {
    assert.strictEqual(require('@abedmurrar/express'), express)
  })

  it('gives every JavaScript file of Express 5.3.0, with and without its extension', function () {
    const root = path.dirname(require.resolve('express-baseline/package.json'))
    const files = fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
    const scripts = files.filter((file) => file.endsWith('.js') && !file.includes('node_modules'))

    assert.deepStrictEqual(scripts.length, 7)
    for (const file of scripts) {
      const id = '@abedmurrar/express/' + file.replaceAll(path.sep, '/')
      assert.strictEqual(typeof require(id), typeof require(path.join(root, file)), id)
      assert.strictEqual(require(id.replace(/\.js$/, '')), require(id))
    }
    assert.strictEqual(require('@abedmurrar/express/index.js'), express)
  })

  it('has the own properties of Express 5.3.0, with the same types, function names and lengths', function () {
    assert.deepStrictEqual(shape(express), shape(baseline))
  })

  // 6.x (MIGRATING-6.md, "Helpers only for the common methods; `method()`
  // for the rest"): the app has a helper only for the methods below, and
  // method() after them, where `all` was
  it('keeps the prototype objects of Express 5.3.0, with 6.x helpers', function () {
    const helpers = ['delete', 'get', 'head', 'options', 'patch', 'post', 'put', 'query', 'trace']
    const methods = require('node:http').METHODS.map((m) => m.toLowerCase())
    const expected = shape(baseline.application).filter(([name]) => !methods.includes(name) || helpers.includes(name))
    const all = expected.findIndex(([name]) => name === 'all')
    expected.splice(all, 0, ['method', 'function', 'method', 2])
    assert.deepStrictEqual(shape(express.application), expected)
    assert.deepStrictEqual(Object.keys(express.request), Object.keys(baseline.request))
    assert.deepStrictEqual(Object.keys(express.response), Object.keys(baseline.response))
  })

  it('gives an app its router, request and response as Express 5.3.0 does', function () {
    const app = express()
    const plain = { configurable: true, enumerable: true, writable: true, value: app }

    assert.ok(Object.keys(app).includes('router'))
    assert.deepStrictEqual(Object.getOwnPropertyDescriptor(app.request, 'app'), plain)
    assert.deepStrictEqual(Object.getOwnPropertyDescriptor(app.response, 'app'), plain)
  })

  it('lets an app redefine every getter of the request prototype', function () {
    const descriptors = Object.entries(Object.getOwnPropertyDescriptors(express.request))
    const getters = descriptors.filter(([, descriptor]) => descriptor.get !== undefined)

    assert.ok(getters.length >= 14)
    assert.deepStrictEqual(
      getters.filter(([, descriptor]) => !descriptor.configurable).map(([name]) => name),
      []
    )
  })

  it('keeps deep requires into lib/ working', function () {
    assert.strictEqual(require('@abedmurrar/express/lib/express'), require('../lib/express'))
    assert.strictEqual(require('@abedmurrar/express/lib/express.js'), require('../lib/express'))
    assert.strictEqual(require('@abedmurrar/express/package.json').name, '@abedmurrar/express')
  })

  it('import gives the named exports Node gives Express 5.3.0, each the CommonJS value', function () {
    const esm = esmExports()
    assert.strictEqual(esm.entry, pathToFileURL(path.join(__dirname, '..', 'index.mjs')).href)
    esm.baseKeys.forEach(function (key) {
      assert.ok(esm.keys.indexOf(key) !== -1, 'missing named export: ' + key)
    })
    esm.keys.forEach(function (key) {
      assert.ok(esm.baseKeys.indexOf(key) !== -1, 'extra named export: ' + key)
    })
    assert.deepStrictEqual(esm.same, esm.keys)
  })
})

describe('exports', function () {
  it('should expose Router', function () {
    assert.strictEqual(typeof express.Router, 'function')
  })

  it('should expose json middleware', function () {
    assert.equal(typeof express.json, 'function')
    assert.equal(express.json.length, 1)
  })

  it('should expose raw middleware', function () {
    assert.equal(typeof express.raw, 'function')
    assert.equal(express.raw.length, 1)
  })

  it('should expose static middleware', function () {
    assert.equal(typeof express.static, 'function')
    assert.equal(express.static.length, 2)
  })

  it('should expose text middleware', function () {
    assert.equal(typeof express.text, 'function')
    assert.equal(express.text.length, 1)
  })

  it('should expose urlencoded middleware', function () {
    assert.equal(typeof express.urlencoded, 'function')
    assert.equal(express.urlencoded.length, 1)
  })

  it('should expose the application prototype', function () {
    assert.strictEqual(typeof express.application, 'object')
    assert.strictEqual(typeof express.application.set, 'function')
  })

  it('should expose the request prototype', function () {
    assert.strictEqual(typeof express.request, 'object')
    assert.strictEqual(typeof express.request.accepts, 'function')
  })

  it('should expose the response prototype', function () {
    assert.strictEqual(typeof express.response, 'object')
    assert.strictEqual(typeof express.response.send, 'function')
  })

  it('should permit modifying the .application prototype', function () {
    express.application.foo = function () {
      return 'bar'
    }
    assert.strictEqual(express().foo(), 'bar')
  })

  it('should permit modifying the .request prototype', function (done) {
    express.request.foo = function () {
      return 'bar'
    }
    const app = express()

    app.use(function (req, res, next) {
      res.end(req.foo())
    })

    request(app).get('/').expect('bar', done)
  })

  it('should permit modifying the .response prototype', function (done) {
    express.response.foo = function () {
      this.send('bar')
    }
    const app = express()

    app.use(function (req, res, next) {
      res.foo()
    })

    request(app).get('/').expect('bar', done)
  })
})
