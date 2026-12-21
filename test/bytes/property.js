'use strict'

// The fork must behave exactly as bytes 3.1.2 does. `reference` is the npm
// package itself, installed as bytes-3.1.2.
//
// Each case calls bytes(), bytes.format() or bytes.parse() of both modules
// with arguments built afresh from one spec, and compares the result or the
// error thrown (its class and message), every property read from the
// options (they are Proxies that log each get), and every call of a
// replacer function or a `toString`:
//
//   * format(value, options): whole, fractional, negative, huge and
//     non-finite numbers and values that aren't numbers; options with
//     every listed value of every option (units in any case, units such as
//     `constructor` that a plain object finds on its prototype, decimal
//     places out of toFixed's range, `$&` and functions as the thousands
//     separator), and falsy options such as 0 and '';
//   * parse(value): strings built from signs, digits, `.`, spaces and
//     units in any case, strings parseInt reads only the start of, numbers
//     and values that aren't strings;
//   * bytes(value, options), which calls one or the other.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/bytes's test/property.js, run with Vitest on
// lib/bytes.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/bytes')
const reference = require('bytes-3.1.2')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const KB = 1024
const number = fc.oneof(
  fc.constantFrom(0, -0, 1, 1023, 1024, 1025, 1536, KB ** 2, KB ** 3, KB ** 4, KB ** 5, KB ** 6, 1e21, 0.5, 2.675),
  fc.integer({ min: -(2 ** 53), max: 2 ** 53 }),
  fc.double({ min: -1e18, max: 1e18, noNaN: true }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_VALUE, Number.MIN_VALUE)
)
const notANumber = fc.constantFrom(undefined, null, true, '', '1kb', {}, [], 10n)

const UNITS = ['b', 'kb', 'mb', 'gb', 'tb', 'pb', 'B', 'KB', 'Mb', 'gB', 'TB', 'PB']
const OPTION_VALUES = {
  thousandsSeparator: [',', ' ', '.', '', '$&', "$'", 5, 0, null, undefined, { fn: 'replacer' }],
  unitSeparator: [' ', '', '-', 5, 0, null, undefined, { toString: '~' }],
  decimalPlaces: [0, 1, 2, 3, 20, 100, 101, -1, 2.5, '3', null, undefined, Number.NaN, Number.POSITIVE_INFINITY],
  fixedDecimals: [true, false, 1, 0, '', 'yes', null, undefined],
  unit: [
    ...UNITS,
    '',
    'kB ',
    'k',
    'constructor',
    '__proto__',
    'toString',
    'hasOwnProperty',
    'valueOf',
    5,
    0,
    null,
    undefined
  ]
}

const optionsSpec = fc.oneof(
  fc.constantFrom({ value: undefined }, { value: null }, { value: 0 }, { value: '' }, { value: false }),
  fc
    .record(Object.fromEntries(Object.entries(OPTION_VALUES).map(([k, list]) => [k, fc.constantFrom(...list)])), {
      requiredKeys: []
    })
    .map((options) => ({ options }))
)

const piece = fc.constantFrom('', '-', '+', '1', '0', '12', '.', '.5', ' ', '  ', 'e3', 'x', 'abc', '\t', ...UNITS)
// Signs, numbers and units, as lists: the random strings pick from them, and
// the "every sign, number and unit" test goes through all of them.
const SIGNS = ['', ' ', '-', '+', '--']
const NUMBERS = [
  '0',
  '1',
  '1.5',
  '12',
  '1024',
  '9007199254740993',
  '.5',
  '1.',
  '00',
  '',
  '1.0009',
  '2.9999',
  '0.001',
  '0.0001',
  '3.14159'
]
const PARSE_UNITS = ['', ...UNITS, 'k', 'b ', 'kbb', 'xb']

const parseString = fc.oneof(
  fc
    .tuple(
      fc.constantFrom(...SIGNS),
      fc.constantFrom(...NUMBERS),
      fc.constantFrom('', ' ', '  ', '\t'),
      fc.constantFrom(...PARSE_UNITS),
      fc.constantFrom('', ' ', 'x')
    )
    .map((parts) => parts.join('')),
  fc.array(piece, { maxLength: 8 }).map((a) => a.join('')),
  fc.constantFrom('0x10', '1e3', '1e3kb', 'Infinity', 'NaN', '-0', '١٢')
)

// --- building the arguments ------------------------------------------------------

function makeValue(value, log) {
  if (value === null || typeof value !== 'object') return value
  if (Object.hasOwn(value, 'fn')) {
    return function replacer(match, ...rest) {
      log.push(['call', 'replacer', match, rest.length])
      return '_'
    }
  }
  return {
    toString() {
      log.push(['call', 'toString'])
      return value.toString
    }
  }
}

function makeOptions(spec, log) {
  if (!Object.hasOwn(spec, 'options')) return spec.value
  const target = {}
  for (const [key, value] of Object.entries(spec.options)) target[key] = makeValue(value, log)
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(['get', String(key)])
      return Reflect.get(t, key, receiver)
    }
  })
}

// --- observing ---------------------------------------------------------------

function run(module, fn, build) {
  const log = []
  const args = build(log)
  const f = fn === 'bytes' ? module : module[fn]
  try {
    return { log, result: f(...args) }
  } catch (err) {
    return { log, threw: err.constructor.name, message: err.message }
  }
}

function same(fn, build) {
  assert.deepStrictEqual(run(fork, fn, build), run(reference, fn, build))
}

// --- the properties ----------------------------------------------------------

describe('format(value, options)', () => {
  it('gives 3.1.2 results, errors and reads', () => {
    check(
      fc.property(fc.oneof({ weight: 5, arbitrary: number }, notANumber), optionsSpec, (value, spec) => {
        same('format', (log) => [value, makeOptions(spec, log)])
        same('format', () => [value])
      })
    )
  })

  // every listed value of every option, on its own and with each value, so
  // none is left to chance whatever PROPERTY_RUNS is
  it('reads each option alone as 3.1.2 does', () => {
    const values = [0, 999, 1536, -1536, 1234567.891, KB ** 3 * 1.5, KB ** 5 * 2048, 0.5]
    for (const [key, list] of Object.entries(OPTION_VALUES)) {
      for (const option of list) {
        for (const value of values) {
          same('format', (log) => [value, makeOptions({ options: { [key]: option } }, log)])
        }
      }
    }
  })
})

describe('parse(value)', () => {
  it('gives 3.1.2 results', () => {
    check(
      fc.property(fc.oneof({ weight: 5, arbitrary: parseString }, number, notANumber), (value) => {
        same('parse', () => [value])
      })
    )
  })

  // every listed sign, number and unit together, so that rounding is
  // checked on fractions of every unit whatever PROPERTY_RUNS is
  it('parses every sign, number and unit as 3.1.2 does', () => {
    for (const sign of SIGNS) {
      for (const n of NUMBERS) {
        for (const unit of PARSE_UNITS) {
          for (const space of ['', ' ']) same('parse', () => [sign + n + space + unit])
        }
      }
    }
    for (const n of [Number.NaN, Number.POSITIVE_INFINITY, -0, 0, 1.5, -1.5, 2 ** 53 + 2]) same('parse', () => [n])
  })
})

describe('bytes(value, options)', () => {
  it('gives 3.1.2 results, errors and reads', () => {
    check(
      fc.property(fc.oneof(parseString, number, notANumber), optionsSpec, (value, spec) => {
        same('bytes', (log) => [value, makeOptions(spec, log)])
      })
    )
  })
})

// Some libraries add properties to built-in prototypes. With options that
// are falsy but not null (0, '', false), 3.1.2 reads nothing from them.
describe('falsy options', () => {
  it('read nothing from the prototypes, as in 3.1.2', () => {
    const protos = [Number.prototype, String.prototype, Boolean.prototype]
    const keys = Object.keys(OPTION_VALUES)
    let log = []
    try {
      for (const proto of protos) {
        for (const key of keys) {
          Object.defineProperty(proto, key, {
            configurable: true,
            get() {
              log.push(key)
              return key === 'unit' ? 'kb' : '#'
            }
          })
        }
      }
      for (const options of [0, '', false]) {
        const seen = {}
        for (const [label, module] of [
          ['fork', fork],
          ['3.1.2', reference]
        ]) {
          log = []
          seen[label] = { result: module.format(1234567, options), log }
        }
        assert.deepStrictEqual(seen.fork, seen['3.1.2'])
      }
    } finally {
      for (const proto of protos) for (const key of keys) delete proto[key]
    }
  })
})

describe('module', () => {
  it('has 3.1.2 exports', () => {
    for (const [a, b] of [
      [fork, reference],
      [fork.format, reference.format],
      [fork.parse, reference.parse]
    ]) {
      assert.strictEqual(typeof a, typeof b)
      assert.strictEqual(a.name, b.name)
      assert.strictEqual(a.length, b.length)
    }
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    assert.strictEqual(fork.__esModule, reference.__esModule)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 3.1.2', () => {
    const script = [
      "import { pathToFileURL } from 'node:url'",
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script, require.resolve('../../lib/bytes'), require.resolve('bytes-3.1.2')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
