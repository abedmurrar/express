'use strict'

// The fork must behave exactly as escape-html 1.0.3 does. `reference` is
// the npm package itself, installed as escape-html-1.0.3. From
// abedmurrar/escape-html's test/property.js, on lib/escape-html.
//
// Each case is run twice, once with each module, on values built afresh
// from the same spec, and observed; the two observations must be equal:
//
//   * Strings: every UTF-16 code unit, alone and in context; strings mixing
//     the five escaped characters with others (entities, lone surrogates,
//     emoji, any code unit); long strings. Recorded: the string returned.
//   * Values that aren't strings: numbers, bigints, booleans, null,
//     undefined, Symbols, String objects, arrays, dates, functions, and
//     objects (plain or without a prototype) with their own
//     Symbol.toPrimitive, valueOf or toString that return a string, a
//     number, an object, a Symbol or undefined, or throw. Each object is a
//     Proxy that logs every operation made on it, and each method logs its
//     call and arguments. Recorded: the string returned or the error thrown
//     (its class, name and message), and the log, so the order of the
//     calls (Symbol.toPrimitive with the hint "default", then valueOf, then
//     toString) is compared.
//   * The function itself: its name, length and own properties, and what
//     Node's own `import` lists, in a child process.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/escape-html')
const reference = require('escape-html-1.0.3')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property, numRuns, options) {
  return fc.assert(property, { numRuns: numRuns, seed: SEED, ...options })
}

// for long strings: a short message instead of a diff of the whole string
function assertSameLong(s) {
  const ours = fork(s)
  const theirs = reference(s)
  if (ours === theirs) return
  let i = 0
  while (ours[i] === theirs[i]) i++
  assert.fail(
    'different for a string of length ' +
      s.length +
      ' from index ' +
      i +
      ': ' +
      JSON.stringify(ours.slice(i, i + 40)) +
      ' and ' +
      JSON.stringify(theirs.slice(i, i + 40))
  )
}

// --- describing outcomes -----------------------------------------------------

function describeError(err) {
  if (!(err instanceof Error)) return { thrown: typeof err + ':' + String(err) }
  return { ctor: err.constructor, name: err.name, message: err.message }
}

// the string returned, or the error thrown
function outcome(escapeHtml, value) {
  try {
    return { result: escapeHtml(value) }
  } catch (err) {
    return { error: describeError(err) }
  }
}

// --- strings -----------------------------------------------------------------

const ESCAPED = ['"', '&', "'", '<', '>']

// pieces next to which the escaped characters are found and copied
const PIECES = [
  ...ESCAPED,
  'a',
  'foo',
  ' ',
  '\n',
  '\u0000',
  '&amp;',
  '&lt;',
  '&#39;',
  '&quot;',
  '&#x27;',
  '<script>',
  '</p>',
  '="',
  "='",
  '`',
  '\\',
  'é',
  ' ',
  '﻿',
  '＜',
  '\ud800',
  '\udfff',
  '😀'
]

const mixedString = fc.oneof(
  { weight: 4, arbitrary: fc.array(fc.constantFrom(...PIECES), { maxLength: 30 }).map((p) => p.join('')) },
  {
    weight: 2,
    arbitrary: fc
      .array(fc.oneof(fc.constantFrom(...ESCAPED), fc.string({ unit: 'binary', maxLength: 8 })), { maxLength: 20 })
      .map((p) => p.join(''))
  },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 40 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', maxLength: 40 }) },
  { weight: 1, arbitrary: fc.string({ unit: fc.constantFrom(...ESCAPED), maxLength: 40 }) }
)

describe('property: strings, as escape-html 1.0.3', function () {
  it('the same for every UTF-16 code unit, alone and in context', function () {
    const differ = []
    for (let code = 0; code <= 0xffff; code++) {
      const c = String.fromCharCode(code)
      for (const s of [c, c + c, 'a' + c + 'b', '&' + c, c + '<', '"' + c + "'", c + 'x>', 'x' + c + 'y'.repeat(20)]) {
        if (differ.length < 10 && fork(s) !== reference(s)) differ.push([s, fork(s), reference(s)])
      }
    }
    assert.deepStrictEqual(differ, [])
  })

  it('the same for strings mixing the escaped characters with others', function () {
    check(
      fc.property(mixedString, (s) => {
        assert.strictEqual(fork(s), reference(s))
      }),
      RUNS
    )
  })

  it('the same for long strings', function () {
    check(
      fc.property(
        fc.array(fc.constantFrom(...PIECES), { minLength: 1000, maxLength: 5000 }).map((p) => p.join('')),
        assertSameLong
      ),
      Math.max(1, Math.round(RUNS / 20)),
      // no shrinking: each try escapes thousands of characters twice
      { endOnFailure: true }
    )
    const big = 'a'.repeat(1 << 20)
    for (const s of [
      big,
      '&' + big,
      big + '>',
      big + '"' + big,
      '<>&"\''.repeat(1 << 16),
      'ab<'.repeat(1 << 18),
      '\ud800&'.repeat(1 << 17)
    ]) {
      assertSameLong(s)
    }
  })
})

// --- values that aren't strings ---------------------------------------------

// what a method of an object does when called
const behaviour = fc.constantFrom(
  'string',
  'escaped',
  'number',
  'bigint',
  'boolean',
  'null',
  'undefined',
  'symbol',
  'object',
  'throw'
)

const objectSpec = fc.record({
  kind: fc.constant('object'),
  proto: fc.constantFrom('Object', 'Object', 'null'),
  toPrimitive: fc.option(behaviour, { nil: null }),
  valueOf: fc.option(behaviour, { nil: null }),
  toString: fc.option(behaviour, { nil: null })
})

const valueSpec = fc.oneof(
  { weight: 2, arbitrary: fc.double().map((n) => ({ kind: 'number', n })) },
  { weight: 1, arbitrary: fc.integer().map((n) => ({ kind: 'number', n })) },
  { weight: 1, arbitrary: fc.bigInt().map((n) => ({ kind: 'bigint', n })) },
  { weight: 1, arbitrary: fc.boolean().map((b) => ({ kind: 'boolean', b })) },
  { weight: 1, arbitrary: fc.constantFrom({ kind: 'null' }, { kind: 'undefined' }) },
  {
    weight: 1,
    arbitrary: fc.oneof(
      mixedString.map((s) => ({ kind: 'symbol', s })),
      mixedString.map((s) => ({ kind: 'symbolFor', s })),
      fc.constant({ kind: 'symbolIterator' })
    )
  },
  { weight: 1, arbitrary: mixedString.map((s) => ({ kind: 'String', s })) },
  { weight: 1, arbitrary: fc.array(mixedString, { maxLength: 4 }).map((a) => ({ kind: 'array', a })) },
  { weight: 1, arbitrary: fc.integer({ min: -8.64e15, max: 8.64e15 }).map((t) => ({ kind: 'date', t })) },
  { weight: 1, arbitrary: fc.constantFrom({ kind: 'date', t: Number.NaN }, { kind: 'function' }) },
  { weight: 6, arbitrary: objectSpec }
)

function makeResult(what, log, name) {
  switch (what) {
    case 'string':
      return name + ' result'
    case 'escaped':
      return '<' + name + ' & "result">'
    case 'number':
      return 42
    case 'bigint':
      return 10n
    case 'boolean':
      return false
    case 'null':
      return null
    case 'undefined':
      return undefined
    case 'symbol':
      return Symbol.for(name)
    case 'object':
      // not a primitive: the next method is tried
      return { from: name }
    case 'throw':
      log.push('throw ' + name)
      throw new RangeError(name + ' threw')
  }
}

function makeValue(spec, log) {
  switch (spec.kind) {
    case 'number':
      return spec.n
    case 'bigint':
      return spec.n
    case 'boolean':
      return spec.b
    case 'null':
      return null
    case 'undefined':
      return undefined
    case 'symbol':
      return Symbol(spec.s)
    case 'symbolFor':
      return Symbol.for(spec.s)
    case 'symbolIterator':
      return Symbol.iterator
    case 'String':
      // a String object on purpose
      return new String(spec.s)
    case 'array':
      return spec.a.slice()
    case 'date':
      // '' + date calls toString, not valueOf
      return new Date(spec.t)
    case 'function':
      return function f(a, b) {
        return a < b && a > b
      }
  }

  const target = spec.proto === 'null' ? Object.create(null) : {}
  for (const key of ['toPrimitive', 'valueOf', 'toString']) {
    const what = spec[key]
    if (what === null) continue
    const prop = key === 'toPrimitive' ? Symbol.toPrimitive : key
    target[prop] = function (...args) {
      log.push(['call ' + key, this === proxy ? 'this=proxy' : 'this=other', args])
      return makeResult(what, log, key)
    }
  }
  const handler = {}
  for (const trap of ['get', 'has', 'getOwnPropertyDescriptor', 'ownKeys', 'getPrototypeOf']) {
    handler[trap] = function (t, ...args) {
      log.push(trap + ' ' + (trap === 'get' || trap === 'has' ? String(args[0]) : ''))
      return Reflect[trap](t, ...args)
    }
  }
  const proxy = new Proxy(target, handler)
  return proxy
}

function run(escapeHtml, spec) {
  const log = []
  const value = makeValue(spec, log)
  log.length = 0
  const out = outcome(escapeHtml, value)
  return { out, log }
}

describe('property: values that are not strings, as escape-html 1.0.3', function () {
  it('the same string or error, and the same calls in the same order, for random values', function () {
    check(
      fc.property(valueSpec, (spec) => {
        assert.deepStrictEqual(run(fork, spec), run(reference, spec))
      }),
      RUNS
    )
  })

  it('the same for every combination of methods on an object', function () {
    const choices = [null, 'string', 'escaped', 'number', 'object', 'symbol', 'undefined', 'throw']
    for (const proto of ['Object', 'null']) {
      for (const toPrimitive of choices) {
        for (const valueOf of choices) {
          for (const toString of choices) {
            const spec = { kind: 'object', proto, toPrimitive, valueOf, toString }
            assert.deepStrictEqual(run(fork, spec), run(reference, spec))
          }
        }
      }
    }
  })

  it('the same for the values in the 1.0.3 suite and their neighbours', function () {
    const values = [
      undefined,
      null,
      42,
      -0,
      0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1e21,
      1e-7,
      Number.MAX_SAFE_INTEGER,
      10n,
      -(2n ** 100n),
      true,
      false,
      {},
      [],
      ['<', '>'],
      [null, undefined, '&'],
      new String('<b>'),
      new Number(5),
      new Boolean(false),
      Object(10n),
      new Date(0),
      /<a>/g,
      new Error('<oops>'),
      new Map(),
      Object.create(null),
      Symbol(),
      Symbol('<x>'),
      Symbol.for('&'),
      Symbol.iterator,
      Object(Symbol('boxed')),
      function named() {},
      () => '<',
      class Thing {}
    ]
    for (const value of values) {
      assert.deepStrictEqual(outcome(fork, value), outcome(reference, value))
    }
  })

  it('the same with no argument, extra arguments, another this, or new', function () {
    const calls = [
      (f) => f(),
      (f) => f('<a>', '&'),
      (f) => f.call({ x: 1 }, '"'),
      (f) => f.apply(null, ["'", 2, 3]),
      (f) => typeof new f('<'),
      (f) => Object.getPrototypeOf(new f('<')) === f.prototype,
      (f) => ['<', '&', 5].map(f)
    ]
    for (const call of calls) {
      assert.deepStrictEqual(call(fork), call(reference))
    }
  })
})

// --- the export --------------------------------------------------------------

describe('property: the export, as escape-html 1.0.3', function () {
  it('the same name, length and own properties', function () {
    const shape = (lib) => ({
      type: typeof lib,
      proto: Object.getPrototypeOf(lib) === Function.prototype,
      keys: Reflect.ownKeys(lib),
      name: lib.name,
      length: lib.length,
      extensible: Object.isExtensible(lib),
      descriptors: Reflect.ownKeys(lib).map((key) => {
        const { value, ...rest } = Object.getOwnPropertyDescriptor(lib, key)
        return [key, typeof value, rest]
      }),
      prototype: [Reflect.ownKeys(lib.prototype), lib.prototype.constructor === lib]
    })
    assert.deepStrictEqual(shape(fork), shape(reference))
  })
})

describe('property: what `import` sees, as escape-html 1.0.3', function () {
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
          require.resolve('../../lib/escape-html'),
          require.resolve('escape-html-1.0.3')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
