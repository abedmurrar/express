// The fork must behave exactly as statuses 2.0.2 does. `reference` is the
// npm package itself, installed as statuses-2.0.2. From abedmurrar/statuses's
// test/property.js, with Express's shared property settings (PROPERTY_RUNS,
// PROPERTY_SEED).
//
//   * status(code) on random values, the same for both modules: integers
//     around and inside the known range, floats, NaN, infinities and -0;
//     strings of digits with leading spaces, signs, trailing text, hex and
//     exponents; every known message in random case, with spaces around;
//     random strings, names on Object.prototype; and values that are
//     neither numbers nor strings. Recorded: the result (its type and
//     value) or the error (class and message).
//   * The maps (`message`, `code`, `codes`, `redirect`, `empty`, `retry`):
//     the same keys in the same order, the same values, the same
//     prototypes. The function itself: name, length and own properties.
//   * What Node's `import` lists for each.
//
// fast-check picks the values with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import fc from 'fast-check'
import fork from '../../lib/statuses'
import reference from 'statuses-2.0.2'

import { PROPERTY } from '../property/support'

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

function observe(fn, value) {
  try {
    const result = fn(value)
    return { type: typeof result, result: result }
  } catch (err) {
    return { error: err.constructor.name, message: err.message }
  }
}

const messages: string[] = Object.values(reference.message)

const randomCase = fc
  .tuple(fc.constantFrom(...messages), fc.array(fc.boolean(), { maxLength: 40 }))
  .map(([msg, flips]) =>
    msg
      .split('')
      .map((ch, i) => (flips[i] ? ch.toUpperCase() : ch.toLowerCase()))
      .join('')
  )

const numericString = fc
  .tuple(
    fc.constantFrom('', ' ', '  ', '\t', '\n', '+', '-', '0', '00'),
    fc.integer({ min: -100, max: 1100 }).map(String),
    fc.constantFrom('', ' ', 'abc', '.5', 'e2', 'x', ' Not Found', '\u0000')
  )
  .map((parts) => parts.join(''))

const value = fc.oneof(
  fc.integer({ min: -10, max: 1100 }),
  fc.integer(),
  fc.double(),
  fc.constantFrom(NaN, Infinity, -Infinity, -0, 0, 200.5, 404.0, 1e3),
  numericString,
  fc.constantFrom('0x1F4', '4e2', '0b11', '  404  ', '404abc', 'abc404', '', ' ', '-0', '+200'),
  randomCase,
  randomCase.map((s) => ' ' + s + ' '),
  fc.string(),
  fc.constantFrom('constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'),
  fc.constantFrom(undefined, null, true, false, {}, [], [200], ['404'], 10n, () => 200),
  fc.constantFrom(Symbol('s'))
)

describe('property: status(code), as statuses 2.0.2', function () {
  it('the same result or error for any value', function () {
    check(
      fc.property(value, function (v) {
        assert.deepStrictEqual(observe(fork, v), observe(reference, v))
      })
    )
  })

  it('every known code, as a number and as a string, and every message', function () {
    for (const code of reference.codes) {
      assert.deepStrictEqual(observe(fork, code), observe(reference, code))
      assert.deepStrictEqual(observe(fork, String(code)), observe(reference, String(code)))
    }
    for (const msg of messages) {
      assert.deepStrictEqual(observe(fork, msg), observe(reference, msg))
    }
  })
})

describe('property: the maps and the function, as statuses 2.0.2', function () {
  for (const name of ['message', 'code', 'codes', 'redirect', 'empty', 'retry']) {
    it('.' + name + ': the same keys in order, values and prototype', function () {
      assert.deepStrictEqual(Object.entries(fork[name]), Object.entries(reference[name]))
      assert.strictEqual(Object.getPrototypeOf(fork[name]), Object.getPrototypeOf(reference[name]))
      assert.deepStrictEqual(fork[name], reference[name])
    })
  }

  it('the same name, length and own properties in order', function () {
    assert.strictEqual(fork.name, reference.name)
    assert.strictEqual(fork.length, reference.length)
    assert.deepStrictEqual(Object.getOwnPropertyNames(fork), Object.getOwnPropertyNames(reference))
  })
})

describe('property: what `import` sees, as statuses 2.0.2', function () {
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
        ['--input-type=module', '-e', script, require.resolve('../../lib/statuses'), require.resolve('statuses-2.0.2')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
