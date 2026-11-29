'use strict'

// The fork must give exactly what etag 1.8.1 gives, for every input: the
// same tag, or the same TypeError. `reference` is the npm package itself,
// installed as etag-1.8.1. From abedmurrar/etag's test/property.js, with
// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED).

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const { Buffer } = require('node:buffer')
const fs = require('node:fs')
const fc = require('fast-check')
const etag = require('../../lib/etag')
const reference = require('etag-1.8.1')

const { check } = require('../property/support')

// what etag() returns, or the message it throws
function outcome(fn, entity, options) {
  try {
    return fn(entity, options)
  } catch (err) {
    return 'throws ' + err.constructor.name + ': ' + err.message
  }
}

function same(entity, options) {
  assert.strictEqual(outcome(etag, entity, options), outcome(reference, entity, options))
}

const strings = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 3000 }),
  fc.string({ unit: 'grapheme', maxLength: 300 }),
  // lone surrogates, which UTF-8 encodes as U+FFFD
  fc.string({ unit: fc.integer({ min: 0xd800, max: 0xdfff }).map((c) => String.fromCharCode(c)), maxLength: 20 })
)
const buffers = fc.uint8Array({ maxLength: 3000 }).map((a) => Buffer.from(a))
const dates = fc.date({ noInvalidDate: false })
const stats = fc.record({ ctime: dates, mtime: dates, ino: fc.nat(), size: fc.maxSafeNat() })
const options = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.constant({}),
  fc.record({ weak: fc.oneof(fc.boolean(), fc.constant(undefined), fc.constant(1), fc.constant('true')) })
)

describe('property: the same output as etag 1.8.1', function () {
  it('strings', function () {
    check(fc.property(strings, options, same))
  })

  it('Buffers', function () {
    check(fc.property(buffers, options, same))
  })

  it('stats-shaped objects, including invalid dates and sizes up to 2^53 - 1', function () {
    check(fc.property(stats, options, same))
  })

  it('anything else: the same TypeError, or the same tag', function () {
    const notEntity = fc.oneof(
      fc.anything(),
      fc.uint8Array({ maxLength: 10 }),
      // a stats object with one field of the wrong type
      fc.tuple(stats, fc.constantFrom('ctime', 'mtime', 'ino', 'size'), fc.anything()).map(([s, k, v]) => {
        s[k] = v
        return s
      })
    )
    check(fc.property(notEntity, options, same))
  })

  it('fixed cases: empty bodies, NUL, the 1000-character boundary, large bodies and real fs.Stats', function () {
    const cases = [
      undefined,
      null,
      0,
      '',
      Buffer.alloc(0),
      '\u0000',
      '\ud800',
      'a\udc00b',
      'x'.repeat(999),
      'x'.repeat(1000),
      'é'.repeat(700),
      'x'.repeat(200 * 1024),
      Buffer.alloc(1024 * 1024, 7),
      fs.statSync(__filename),
      fs.statSync(__dirname),
      // fs.Stats instances that fail the duck-type check: only instanceof
      // makes them stats (a tag for the first, 1.8.1's TypeError for the second)
      Object.assign(Object.create(fs.Stats.prototype), { mtime: new Date(5), size: 3 }),
      Object.create(fs.Stats.prototype)
    ]
    // a field that `in` hides but a read still returns: each of the four
    // `in` checks decides on its own (1.8.1 throws for all of these)
    for (const hidden of ['ctime', 'mtime', 'ino', 'size']) {
      const fields = { ctime: new Date(0), mtime: new Date(0), ino: 1, size: 2 }
      cases.push(new Proxy(fields, { has: (target, key) => key !== hidden && key in target }))
    }
    for (const entity of cases) {
      for (const opts of [undefined, { weak: true }, { weak: false }]) {
        same(entity, opts)
      }
    }
  })
})

describe('property: what `import` sees, as etag 1.8.1', function () {
  // Node's own import, in a child process: the names it lists come from
  // cjs-module-lexer reading the compiled file, so an `__esModule` marker or
  // an export it can't see changes them
  it('the same names, and default is module.exports', function () {
    const script = [
      "import { createRequire } from 'node:module'",
      "import { pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b), same: a.default === require(ours) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script, require.resolve('../../lib/etag'), require.resolve('etag-1.8.1')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
