'use strict'

// The fork must behave exactly as cookie-signature 1.2.2 does. `reference`
// is the npm package itself, installed as cookie-signature-1.2.2.
//
// Each case calls sign() or unsign() of both modules with the same
// arguments, and compares the result or the error thrown (its class,
// message and code), and the calls each makes to crypto.createHmac and
// crypto.timingSafeEqual (both modules share Node's crypto object, so the
// test wraps those two to log them):
//
//   * sign(val, secret): values over ASCII, `.`, `=`, Unicode and lone
//     surrogates, values that aren't strings; secrets as strings, Buffers,
//     typed arrays, DataViews, KeyObjects, and values that aren't keys
//     (null, undefined, 0, numbers, Dates, objects);
//   * unsign(input, secret): values signed with the same or another secret,
//     then tampered with (a character changed, text added before or after,
//     extra dots, the signature cut), and strings with no signature.
//
// It also checks that unsign() calls the module's own `sign` property, as
// 1.2.2 calls `exports.sign`. fast-check picks the cases with a fixed seed
// (PROPERTY_SEED to change it), so every run checks the same cases.
//
// This is abedmurrar/cookie-signature's test/property.js, run with Vitest
// on lib/cookie-signature.

const assert = require('node:assert')
const { Buffer } = require('node:buffer')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/cookie-signature')
const reference = require('cookie-signature-1.2.2')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const text = fc
  .array(fc.constantFrom('a', 'Z', '0', '.', '=', '+', '/', ' ', '€', '😀', '\ud800', '\u0000', 's:', '..'), {
    maxLength: 16
  })
  .map((a) => a.join(''))

const value = fc.oneof(
  { weight: 6, arbitrary: text },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, 42, true, {}, ['a'], new String('a')) }
)

const secretSpec = fc.oneof(
  { weight: 4, arbitrary: text.map((s) => ({ string: s })) },
  {
    weight: 2,
    arbitrary: fc
      .constantFrom('buffer', 'uint8', 'uint16', 'dataview', 'keyobject')
      .chain((kind) => fc.uint8Array({ maxLength: 12 }).map((bytes) => ({ kind, bytes: [...bytes] })))
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      { value: undefined },
      { value: null },
      { value: 0 },
      { value: 42 },
      { value: '' },
      { value: false },
      { value: 'date' },
      { value: 'object' }
    )
  }
)

function makeSecret(spec) {
  if (Object.hasOwn(spec, 'string')) return spec.string
  if (Object.hasOwn(spec, 'value')) {
    if (spec.value === 'date') return new Date(0)
    if (spec.value === 'object') return { key: 'x' }
    return spec.value
  }
  const bytes = Uint8Array.from(spec.bytes)
  switch (spec.kind) {
    case 'buffer':
      return Buffer.from(bytes)
    case 'uint8':
      return bytes
    case 'uint16':
      return new Uint16Array(bytes.buffer, 0, Math.floor(bytes.length / 2))
    case 'dataview':
      return new DataView(bytes.buffer)
    default:
      return bytes.length ? crypto.createSecretKey(bytes) : 'empty'
  }
}

// how a signed value is tampered with
const tamper = fc.constantFrom('none', 'flip', 'prefix', 'suffix', 'dot', 'cut', 'other secret', 'unsigned')

function makeInput(val, secret, how) {
  if (how === 'unsigned') return val
  let signed
  try {
    signed = reference.sign(val, how === 'other secret' ? 'another secret' : secret)
  } catch {
    return val
  }
  switch (how) {
    case 'flip': {
      const i = signed.length - 1
      return signed.slice(0, i) + (signed[i] === 'A' ? 'B' : 'A')
    }
    case 'prefix':
      return 'x' + signed
    case 'suffix':
      return signed + '.x'
    case 'dot':
      return signed.replace('.', '..')
    case 'cut':
      return signed.slice(0, -2)
    default:
      return signed
  }
}

// --- observing ---------------------------------------------------------------

const createHmac = crypto.createHmac
const timingSafeEqual = crypto.timingSafeEqual
let calls = []

function describeKey(key) {
  if (key === null || typeof key !== 'object') return key
  return Object.prototype.toString.call(key)
}

function run(module, fn, args) {
  calls = []
  crypto.createHmac = function (algorithm, key, ...rest) {
    calls.push(['createHmac', algorithm, describeKey(key), rest.length])
    return createHmac.call(this, algorithm, key, ...rest)
  }
  crypto.timingSafeEqual = function (a, b) {
    calls.push(['timingSafeEqual', a.length, b.length])
    return timingSafeEqual.call(this, a, b)
  }
  try {
    return { calls, result: module[fn](...args) }
  } catch (err) {
    return { calls, threw: err.constructor.name, message: err.message, code: err.code }
  } finally {
    crypto.createHmac = createHmac
    crypto.timingSafeEqual = timingSafeEqual
  }
}

function same(fn, args) {
  assert.deepStrictEqual(run(fork, fn, args), run(reference, fn, args))
}

// --- the properties ----------------------------------------------------------

describe('sign(val, secret)', () => {
  it('gives 1.2.2 results and errors', () => {
    check(
      fc.property(value, secretSpec, (val, spec) => {
        same('sign', [val, makeSecret(spec)])
      })
    )
  })
})

describe('unsign(input, secret)', () => {
  it('gives 1.2.2 results and errors', () => {
    check(
      fc.property(text, secretSpec, tamper, (val, spec, how) => {
        const secret = makeSecret(spec)
        same('unsign', [makeInput(val, secret, how), secret])
      })
    )
  })

  it('throws as 1.2.2 does on inputs that are not strings', () => {
    for (const input of [undefined, null, 42, {}, ['a.b'], new String('a.b')]) {
      same('unsign', [input, 'secret'])
      same('unsign', [input, null])
    }
  })

  it('calls the module’s own sign, as 1.2.2 calls exports.sign', () => {
    const seen = {}
    for (const [label, module] of [
      ['fork', fork],
      ['1.2.2', reference]
    ]) {
      const sign = module.sign
      const log = []
      module.sign = function (val, secret) {
        log.push([val, secret])
        return 'replaced'
      }
      try {
        let nullSecret
        try {
          nullSecret = module.unsign('replaced', null)
        } catch (err) {
          nullSecret = err.message
        }
        seen[label] = { result: module.unsign('replaced', 'k'), nullSecret, log }
      } finally {
        module.sign = sign
      }
    }
    assert.deepStrictEqual(seen.fork, seen['1.2.2'])
  })
})

describe('module', () => {
  it('has 1.2.2 exports', () => {
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    assert.strictEqual(Object.getPrototypeOf(fork), Object.getPrototypeOf(reference))
    for (const key of Object.keys(reference)) {
      assert.strictEqual(fork[key].name, reference[key].name, key)
      assert.strictEqual(fork[key].length, reference[key].length, key)
    }
    assert.strictEqual(fork.__esModule, reference.__esModule)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 1.2.2', () => {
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
        [
          '--input-type=module',
          '-e',
          script,
          require.resolve('../../lib/cookie-signature'),
          require.resolve('cookie-signature-1.2.2')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
