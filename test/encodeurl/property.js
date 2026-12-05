'use strict'

// The fork must behave exactly as encodeurl 2.0.3 does. `reference` is the
// npm package itself, installed as encodeurl-2.0.3. From abedmurrar/encodeurl's
// test/property.js, on lib/encodeurl.
//
// Each input is given to both modules, and what comes back must be the
// same: the string returned, or the error thrown (its class and message).
//
//   * Every UTF-16 code unit (so every lone surrogate) on its own and between
//     other characters, every pair of ASCII characters, and "%" followed by
//     every code unit and by every pair of ASCII characters.
//   * fast-check strings: any code units (lone surrogates, surrogate pairs in
//     either order, every ASCII character), any code points, and strings made
//     of URL pieces: valid and truncated escapes in either case, runs of "%",
//     "%" followed by anything, surrogate pairs and halves, characters
//     encodeurl leaves alone and characters it encodes; some long enough to
//     cross the 1024-run groups of the encoding RegExp.
//   * Strings already encoded, by either module or by encodeURI(), and
//     encoded again.
//   * Values that are not strings, which both convert with String(): numbers,
//     booleans, null, undefined, symbols, bigints, arrays, objects with their
//     own toString() and valueOf() (the calls are recorded too), objects whose
//     toString() throws, and objects with no prototype.
//
// fast-check picks the inputs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const { inspect } = require('node:util')
const fc = require('fast-check')
const fork = require('../../lib/encodeurl')
const reference = require('encodeurl-2.0.3')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property, numRuns) {
  return fc.assert(property, { numRuns: numRuns || RUNS, seed: SEED })
}

// What a call gives: the result, or the error's class and message.
function outcome(fn, input) {
  try {
    return { value: fn(input) }
  } catch (err) {
    return { error: err.constructor.name, message: err.message }
  }
}

function same(input) {
  const theirs = outcome(reference, input)
  const ours = outcome(fork, input)
  if (ours.value !== theirs.value || ours.error !== theirs.error || ours.message !== theirs.message) {
    assert.deepStrictEqual(ours, theirs, 'for ' + inspect(input))
  }
  return theirs
}

// --- arbitraries -------------------------------------------------------------

const hex = fc.constantFrom(...'0123456789abcdefABCDEFgGzZ%')

// any UTF-16 code unit, with ASCII and surrogates more often than the rest
const codeUnit = fc
  .oneof(
    { weight: 3, arbitrary: fc.integer({ min: 0, max: 0x7f }) },
    { weight: 2, arbitrary: fc.integer({ min: 0xd800, max: 0xdfff }) },
    { weight: 1, arbitrary: fc.integer({ min: 0x80, max: 0xffff }) }
  )
  .map((c) => String.fromCharCode(c))

const piece = fc.oneof(
  codeUnit,
  // escapes, valid or not, in either case, and "%" at the end
  fc.tuple(hex, hex).map(([a, b]) => '%' + a + b),
  hex.map((a) => '%' + a),
  fc.constant('%'),
  fc.integer({ min: 1, max: 5 }).map((n) => '%'.repeat(n)),
  codeUnit.map((c) => '%' + c),
  // surrogate pairs, halves, and pairs the wrong way round
  fc.constantFrom('👻', '𐀀', '􏿿', '\uD800', '\uDBFF', '\uDC00', '\uDFFF', '\uDC7B\uD83D'),
  // what encodeurl leaves alone, and what it encodes
  fc.constantFrom('/', '?', '#', '[', ']', '\\', '^', '|', '~', '!', '=', ';', ':', '@', '&', '+', '$', ','),
  fc.constantFrom(' ', '"', '<', '>', '`', '{', '}', '\x7f', '\x00', '\n', 'é', '日', '�', '￿'),
  fc.constantFrom('http://localhost/', 'http://[::1]:8080/', '%20', '%2F', '%ff', '%FF', '%e6%97%a5')
)

const pieces = (max) => fc.array(piece, { maxLength: max }).map((a) => a.join(''))

// --- the properties ----------------------------------------------------------

describe('property: encodeUrl() as encodeurl 2.0.3', function () {
  it('every UTF-16 code unit, alone and between other characters', function () {
    for (let c = 0; c <= 0xffff; c++) {
      const ch = String.fromCharCode(c)
      same(ch)
      same('a' + ch + 'b')
      same('%' + ch)
      same('\uD83D' + ch)
      same(ch + '\uDC7B')
    }
  })

  it('every pair of ASCII characters, alone and after "%"', function () {
    for (let a = 0; a < 0x80; a++) {
      for (let b = 0; b < 0x80; b++) {
        const pair = String.fromCharCode(a, b)
        same(pair)
        same('%' + pair)
        same('/%' + pair + '%')
      }
    }
  })

  it('any code units', function () {
    check(fc.property(fc.array(codeUnit, { maxLength: 40 }), (units) => void same(units.join(''))))
  })

  it('any code points', function () {
    check(fc.property(fc.string({ unit: 'binary', maxLength: 40 }), (s) => void same(s)))
  })

  it('URL pieces: escapes, "%" followed by anything, surrogates', function () {
    check(fc.property(pieces(40), (s) => void same(s)))
  })

  it('long URLs, across the RegExp groups of 1024 runs', function () {
    check(
      fc.property(
        fc.array(piece, { minLength: 1, maxLength: 20 }),
        fc.integer({ min: 1000, max: 2200 }),
        (unit, times) => void same(unit.join('').repeat(Math.ceil(times / unit.length)))
      ),
      60
    )
  })

  it('URLs already encoded, encoded again', function () {
    check(
      fc.property(pieces(30), (s) => {
        const once = same(s)
        same(once.value)
        same(fork(s))
        const uri = outcome(encodeURI, s)
        if ('value' in uri) same(uri.value)
      })
    )
  })

  it('values that are not strings', function () {
    const calls = []
    function logged(name) {
      return {
        toString() {
          calls.push(name + '.toString')
          return '/' + name + ' %'
        },
        valueOf() {
          calls.push(name + '.valueOf')
          return 42
        }
      }
    }
    const fixed = [
      undefined,
      null,
      true,
      false,
      0,
      -0,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      10n,
      Symbol('a b'),
      Symbol(),
      [],
      ['a b', '%zz'],
      [null, undefined, '\uD800'],
      {},
      Object.create(null),
      { toString: null, valueOf: () => '/value of' },
      { toString: () => ({}), valueOf: () => '/value %' },
      {
        toString() {
          throw new RangeError('no string')
        }
      },
      {
        [Symbol.toPrimitive]() {
          return '/primitive \uDC00'
        }
      },
      new String('/boxed string'),
      () => 'a function',
      new Date(0),
      /a b/g
    ]
    for (const value of fixed) same(value)

    // the conversion calls each module makes
    const theirs = outcome(reference, logged('reference'))
    const ours = outcome(fork, logged('fork'))
    assert.deepStrictEqual(ours, { value: theirs.value.replace('reference', 'fork') })
    assert.deepStrictEqual(calls, ['reference.toString', 'fork.toString'])

    check(
      fc.property(
        fc.anything({ withBigInt: true, withNullPrototype: true, withBoxedValues: true }),
        (v) => void same(v)
      )
    )
  })

  it('the same function: name, length and own properties', function () {
    assert.strictEqual(typeof fork, 'function')
    assert.strictEqual(fork.name, reference.name)
    assert.strictEqual(fork.length, reference.length)
    assert.deepStrictEqual(Reflect.ownKeys(fork), Reflect.ownKeys(reference))
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
  })
})

describe('property: what `import` sees, as encodeurl 2.0.3', function () {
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
        [
          '--input-type=module',
          '-e',
          script,
          require.resolve('../../lib/encodeurl'),
          require.resolve('encodeurl-2.0.3')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
