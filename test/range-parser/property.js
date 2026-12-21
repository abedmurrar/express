'use strict'

// The fork must behave exactly as range-parser 1.3.0 does. `reference` is
// the npm package itself, installed as range-parser-1.3.0.
//
// Each case calls both modules with the same `size`, `str` and `options`,
// built afresh from the same spec, and compares:
//
//   * the result: -1, -2, or the ranges array (each range's own keys and
//     values in order, the array's own property names and its `type`), or
//     the error thrown (its class and message);
//   * every conversion of `size` (objects whose valueOf and toString log
//     their calls) and every read of `options` (Proxies that log them).
//
// Headers are built from the pieces 1.3.0's parser looks at (`=`, `,`,
// `-`, digits with leading zeros or past 2^53, whitespace, signs, other
// characters), plus random strings over those characters. Sizes are
// numbers of every kind (0, negatives, fractions, NaN, Infinity), strings,
// BigInts, booleans, null, undefined and logging objects.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/range-parser's test/property.js, run with Vitest on
// lib/range-parser.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/range-parser')
const reference = require('range-parser-1.3.0')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const position = fc.oneof(
  fc.nat({ max: 2000 }).map(String),
  fc.constantFrom('0', '00', '007', '999', '1000', '1001', '9007199254740991', '9007199254740993', '1e3'),
  fc.constantFrom('', ' ', ' 5 ', '\t7', '+1', '-1', '0x10', '1.5', 'x', '٣', '５')
)

const rangeSpec = fc.oneof(
  fc.tuple(position, position).map(([a, b]) => a + '-' + b),
  position.map((b) => '-' + b),
  position.map((a) => a + '-'),
  fc.constantFrom('-', '', ' ', '--', '1--2', '--100', '1-2-3', 'a', '5')
)

const header = fc.oneof(
  fc
    .tuple(
      fc.constantFrom('bytes', 'items', '', 'BYTES', ' bytes', 'bytes '),
      fc.constantFrom('=', '=', '=', '==', ' = '),
      fc.array(rangeSpec, { minLength: 0, maxLength: 6 }),
      fc.constantFrom(',', ',', ', ', ' ,', ',,')
    )
    .map(([type, eq, ranges, sep]) => type + eq + ranges.join(sep)),
  fc.string({ unit: fc.constantFrom('b', 'y', 't', 'e', 's', '=', ',', '-', ' ', '0', '1', '5', '9', 'x') }),
  fc.constantFrom('malformed', 'bytes', '=', '=0-1', 'bytes=0-1=2', 'bytes=0-1,=2')
)

const sizeSpec = fc.oneof(
  fc.nat({ max: 3000 }),
  fc.constantFrom(0, 1, 200, 1000, -1, -1000, 0.5, 1000.5, Number.NaN, Number.POSITIVE_INFINITY),
  fc.constantFrom(Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER, 2 ** 53 + 2),
  fc.constantFrom('1000', '', 'x', ' 200 ', null, undefined, true, false),
  fc.record({ kind: fc.constantFrom('object'), value: fc.constantFrom(0, 100, 1000, Number.NaN, '50') }),
  fc.constantFrom({ kind: 'bigint' })
)

const optionsSpec = fc.oneof(
  fc.constantFrom(undefined, null, false, 0, 'combine'),
  fc.record({ combine: fc.constantFrom(true, false, 1, 0, 'yes', '', null, undefined) }, { requiredKeys: [] }),
  fc.record({ kind: fc.constantFrom('proxy'), combine: fc.constantFrom(true, false, undefined) })
)

const strSpec = fc.oneof(
  { weight: 20, arbitrary: header },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, 42, true, ['bytes=0-1'], { toString: () => 'bytes=0-1' }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'String object' }) }
)

// --- building values from specs ----------------------------------------------

function buildSize(spec, log) {
  if (spec !== null && typeof spec === 'object') {
    if (spec.kind === 'bigint') return 10n
    return {
      valueOf() {
        log.push('size.valueOf')
        return spec.value
      },
      toString() {
        log.push('size.toString')
        return String(spec.value)
      }
    }
  }
  return spec
}

function buildStr(spec) {
  if (spec !== null && typeof spec === 'object' && spec.kind === 'String object') {
    return Object('bytes=0-1')
  }
  return spec
}

function buildOptions(spec, log) {
  if (spec !== null && typeof spec === 'object' && spec.kind === 'proxy') {
    const target = { combine: spec.combine }
    return new Proxy(target, {
      get(t, key) {
        log.push('options.get ' + String(key))
        return Reflect.get(t, key)
      },
      has(t, key) {
        log.push('options.has ' + String(key))
        return Reflect.has(t, key)
      }
    })
  }
  return spec
}

function describeResult(result) {
  if (!Array.isArray(result)) return { value: result }
  return {
    names: Object.getOwnPropertyNames(result),
    type: result.type,
    ranges: result.map((range) => Object.entries(range))
  }
}

function run(parse, spec) {
  const log = []
  const size = buildSize(spec.size, log)
  const str = buildStr(spec.str)
  const options = buildOptions(spec.options, log)
  let outcome
  try {
    outcome = { result: describeResult(parse(size, str, options)) }
  } catch (err) {
    outcome = { threw: err.constructor.name, message: err.message }
  }
  return { outcome, log }
}

// --- the properties ----------------------------------------------------------

describe('parseRange(size, str, options)', () => {
  it('gives 1.3.0 results, errors, conversions and option reads', () => {
    check(
      fc.property(fc.record({ size: sizeSpec, str: strSpec, options: optionsSpec }), (spec) => {
        assert.deepStrictEqual(run(fork, spec), run(reference, spec))
      })
    )
  })

  it('gives 1.3.0 results on many ranges, combined or not', () => {
    check(
      fc.property(
        fc.array(fc.tuple(fc.nat({ max: 60 }), fc.nat({ max: 60 })), { minLength: 1, maxLength: 40 }),
        fc.nat({ max: 70 }),
        fc.boolean(),
        (pairs, size, combine) => {
          const str = 'bytes=' + pairs.map(([a, b]) => a + '-' + b).join(',')
          const spec = { size, str, options: { combine } }
          assert.deepStrictEqual(run(fork, spec), run(reference, spec))
        }
      )
    )
  })
})

describe('module', () => {
  it('has 1.3.0 shape', () => {
    assert.strictEqual(typeof fork, 'function')
    assert.strictEqual(fork.name, reference.name)
    assert.strictEqual(fork.length, reference.length)
    assert.deepStrictEqual(Object.getOwnPropertyNames(fork), Object.getOwnPropertyNames(reference))
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 1.3.0', () => {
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
          require.resolve('../../lib/range-parser'),
          require.resolve('range-parser-1.3.0')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.ok(!out.ours.includes('__esModule'))
    assert.strictEqual(out.same, true)
  })
})
