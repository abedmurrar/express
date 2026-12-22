'use strict'

// The fork's parse() must behave exactly as cookie 0.7.2's does. `reference`
// is the npm package itself, installed as cookie-0.7.2.
//
// 6.x: its serialize() is cookie 2.0.2's stringifySetCookie (MIGRATING-6.md),
// so serialize() is compared with 2.0.2, installed as cookie-2.0.2, through
// `reference2`, which passes 0.7.2's arguments the way 2.0.2 takes them. Only
// the result or the error is compared there: 2.0.2 reads its options in its
// own order, and where it fails on a JavaScript TypeError (encode that isn't
// a function, an expires without getUTCFullYear) the message names its own
// variables, so those compare by class.
//
// Each case builds the arguments afresh from one spec for each module, calls
// both, and compares:
//
//   * the result (parse(): its own keys in order, their values and its
//     prototype) or the error thrown (its class and message);
//   * every property read from the options, in order (the options are
//     Proxies that log each get), and every call of `encode`, `decode`,
//     `valueOf` and `toUTCString`, with its argument.
//
// parse(str, options) gets headers built from the pieces the parser reads
// (names with spaces and tabs around them, `=`, quoted and percent-encoded
// values, malformed escapes, `;`, repeated names, `__proto__`) and random
// strings over them. serialize(name, value, options) gets names and values
// of every kind, and options with every attribute in valid, invalid and odd
// forms: maxAge from numbers, strings and objects, real, invalid and
// pretend Dates (Symbol.toStringTag) as expires, priority and sameSite in
// any case, and encode and decode functions that throw or return
// non-strings. Options may also be null, 0, '' or other falsy values.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/cookie's test/property.js, run with Vitest on
// lib/cookie.

const assert = require('node:assert')
const { Buffer } = require('node:buffer')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/cookie')
const reference = require('cookie-0.7.2')
const { stringifySetCookie } = require('cookie-2.0.2')

// 0.7.2's serialize(name, value, options) as cookie 2.0.2 takes it: the
// attributes with the name and value, and encode apart
const reference2 = {
  serialize: function serialize(name, value, options) {
    return stringifySetCookie({ ...options, name: name, value: value }, { encode: options?.encode })
  }
}

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const piece = fc.constantFrom(
  'a',
  'foo',
  'SID',
  '__proto__',
  'constructor',
  'hasOwnProperty',
  ' ',
  '\t',
  '=',
  ';',
  '; ',
  '"',
  '""',
  '%',
  '%20',
  '%E2%82%AC',
  '%zz',
  '%E2%82',
  '€',
  '\u0000',
  ',',
  'b=c'
)
const pieces = fc.array(piece, { maxLength: 16 }).map((a) => a.join(''))

const pairHeader = fc
  .array(
    fc.tuple(
      fc.constantFrom('', ' ', '\t ', '  '),
      fc.constantFrom('foo', 'a', 'SID', '__proto__', 'constructor', 'hasOwnProperty', 'a b', ''),
      fc.constantFrom('', ' ', '\t'),
      fc.oneof(
        pieces,
        pieces.map((v) => '"' + v + '"')
      ),
      fc.constantFrom('', ' ', '\t')
    ),
    { maxLength: 6 }
  )
  .chain((pairs) =>
    fc
      .constantFrom(';', '; ', ';;', ' ;')
      .map((sep) => pairs.map(([a, k, b, v, c]) => a + k + b + '=' + v + c).join(sep))
  )

const header = fc.oneof(
  { weight: 4, arbitrary: pairHeader },
  { weight: 2, arbitrary: pieces },
  { weight: 1, arbitrary: fc.string({ unit: fc.constantFrom('a', '=', ';', ' ', '"', '%', '\t', 'b') }) }
)

// a function spec: what encode or decode does
const coder = fc.constantFrom(
  { fn: 'identity' },
  { fn: 'upper' },
  { fn: 'throw' },
  { fn: 'number' },
  { fn: 'spaces' },
  { fn: 'base64' },
  { value: 'not a function' },
  { value: 1 },
  { value: true },
  { value: 0 },
  { value: null }
)

const parseOptions = fc.oneof(
  fc.constantFrom({ value: undefined }, { value: null }, { value: 0 }, { value: '' }, { value: false }),
  fc.record({ decode: coder }, { requiredKeys: [] }).map((o) => ({ options: o }))
)

// Every attribute's specs, as lists: the random options pick from them, and
// the "each attribute alone" test goes through all of them.
const SCALARS = [undefined, null, 0, -0, 1, 3.7, -2.5, Number.NaN, Number.POSITIVE_INFINITY, '', '5', 'x', true, false]
const WORDS = ['low', 'LOW', 'Medium', 'high', 'HIGH', 'lax', 'Strict', 'NONE', 'none', 'bogus', '']
const DOMAINS = [
  'example.com',
  '.example.com',
  'a.b-c.d',
  '-bad.com',
  'example.com.',
  'exa mple.com',
  'x'.repeat(64) + '.com',
  'localhost',
  ''
]
const PATHS = ['/', '/a/b', '/a;b', '/a\u0000', '/€', '', 'relative']
const values = (list) => list.map((value) => ({ value }))
const ATTRIBUTES = {
  maxAge: [...values(SCALARS), { valueOf: 7.9 }, { valueOf: Number.NaN }, { valueOf: '3' }],
  domain: [...values(DOMAINS), ...values(SCALARS)],
  path: [...values(PATHS), ...values(SCALARS)],
  expires: [
    { date: 0 },
    { date: 1e12 },
    { date: -1 },
    { date: Number.NaN },
    { date: 8.64e15 },
    { fake: 5, utc: 'Thu, 01 Jan 1970' },
    { fake: 'abc', utc: 'x' },
    { fake: '42', utc: 'y' },
    { fake: Number.NaN, utc: 'z' },
    ...values(SCALARS)
  ],
  httpOnly: values(SCALARS),
  secure: values(SCALARS),
  partitioned: values(SCALARS),
  priority: [...values(WORDS), ...values(SCALARS)],
  sameSite: [...values(WORDS), ...values(SCALARS)]
}

const serializeOptions = fc.oneof(
  fc.constantFrom({ value: undefined }, { value: null }, { value: 0 }, { value: '' }, { value: false }),
  fc
    .record(
      {
        encode: coder,
        maxAge: fc.constantFrom(...ATTRIBUTES.maxAge),
        domain: fc.constantFrom(...ATTRIBUTES.domain),
        path: fc.constantFrom(...ATTRIBUTES.path),
        expires: fc.constantFrom(...ATTRIBUTES.expires),
        httpOnly: fc.constantFrom(...ATTRIBUTES.httpOnly),
        secure: fc.constantFrom(...ATTRIBUTES.secure),
        partitioned: fc.constantFrom(...ATTRIBUTES.partitioned),
        priority: fc.constantFrom(...ATTRIBUTES.priority),
        sameSite: fc.constantFrom(...ATTRIBUTES.sameSite)
      },
      { requiredKeys: [] }
    )
    .map((o) => ({ options: o }))
)

const name = fc.oneof(
  fc.constantFrom('foo', 'SID', '__Host-x', 'a b', 'a;b', 'a=b', '', '€', 'a\tb', "!#$%&'*+-.^_`|~"),
  fc.constantFrom({ value: 42 }, { value: null }, { value: undefined }, { toString: 'foo' })
)

const value = fc.oneof(
  pieces,
  fc.constantFrom('', 'bar', '"quoted"', 'a b', '€', 'a;b', 'a,b', 'a\\b'),
  fc.constantFrom({ value: 42 }, { value: null }, { value: undefined }, { toString: 'bar' })
)

// --- building the arguments ------------------------------------------------------

function makeCoder(spec, log) {
  if (Object.hasOwn(spec, 'value')) return spec.value
  return function coded(v) {
    // each module gets its own objects, so log what the argument is
    log.push(['call', spec.fn, v !== null && typeof v === 'object' ? 'an object' : v])
    switch (spec.fn) {
      case 'identity':
        return v
      case 'upper':
        return String(v).toUpperCase()
      case 'throw':
        throw new Error('coder')
      case 'number':
        return 42
      case 'spaces':
        return 'a b'
      default:
        return Buffer.from(String(v), 'utf8').toString('base64')
    }
  }
}

function makeValue(spec, log) {
  if (typeof spec === 'string') return spec
  if (Object.hasOwn(spec, 'value')) return spec.value
  if (Object.hasOwn(spec, 'toString')) {
    return {
      toString() {
        log.push(['call', 'toString'])
        return spec.toString
      }
    }
  }
  if (Object.hasOwn(spec, 'valueOf')) {
    return {
      valueOf() {
        log.push(['call', 'valueOf'])
        return spec.valueOf
      }
    }
  }
  if (Object.hasOwn(spec, 'date')) return new Date(spec.date)
  // an object that claims to be a Date
  return {
    [Symbol.toStringTag]: 'Date',
    valueOf() {
      log.push(['call', 'valueOf'])
      return spec.fake
    },
    toUTCString() {
      log.push(['call', 'toUTCString'])
      return spec.utc
    }
  }
}

function makeOptions(spec, log) {
  if (!Object.hasOwn(spec, 'options')) return spec.value
  const target = {}
  for (const [key, s] of Object.entries(spec.options)) {
    target[key] = key === 'encode' || key === 'decode' ? makeCoder(s, log) : makeValue(s, log)
  }
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(['get', String(key)])
      return Reflect.get(t, key, receiver)
    }
  })
}

// --- observing ---------------------------------------------------------------

function show(result) {
  if (result === null || typeof result !== 'object') return { value: result }
  const proto = Object.getPrototypeOf(result)
  return {
    proto: proto === Object.prototype ? 'Object.prototype' : String(proto),
    entries: Object.getOwnPropertyNames(result).map((k) => [k, result[k]])
  }
}

function run(module, build) {
  const log = []
  const args = build(log)
  try {
    return { log, result: show(module[args.fn](...args.args)) }
  } catch (err) {
    return { log, threw: err.constructor.name, message: err.message }
  }
}

function same(build) {
  assert.deepStrictEqual(run(fork, build), run(reference, build))
}

// the result, or the error's class and (for 2.0.2's own errors) message
function outcome(module, build) {
  const r = run(module, build)
  delete r.log
  if (r.threw && !/^cookie \w+ is invalid: /.test(r.message)) delete r.message
  return r
}

function sameAs2(build) {
  assert.deepStrictEqual(outcome(fork, build), outcome(reference2, build))
}

// --- the properties ----------------------------------------------------------

describe('parse(str, options)', () => {
  it('gives 0.7.2 results, reads and calls', () => {
    check(
      fc.property(header, parseOptions, (h, o) => {
        same((log) => ({ fn: 'parse', args: [h, makeOptions(o, log)] }))
        same((log) => ({ fn: 'parse', args: [h] }))
      })
    )
  })

  it('throws as 0.7.2 does on values that are not strings', () => {
    for (const v of [undefined, null, 42, {}, ['a=b'], new String('a=b')]) {
      same(() => ({ fn: 'parse', args: [v] }))
    }
  })
})

describe('serialize(name, value, options)', () => {
  it('gives 2.0.2 results and errors', () => {
    check(
      fc.property(name, value, serializeOptions, (n, v, o) => {
        sameAs2((log) => ({ fn: 'serialize', args: [makeValue(n, log), makeValue(v, log), makeOptions(o, log)] }))
      })
    )
  })

  // every listed value of every attribute, on its own, so none is left to
  // chance whatever PROPERTY_RUNS is
  it('writes each attribute alone as 2.0.2 does', () => {
    for (const [key, specs] of Object.entries(ATTRIBUTES)) {
      for (const spec of specs) {
        sameAs2((log) => ({ fn: 'serialize', args: ['foo', 'bar', makeOptions({ options: { [key]: spec } }, log)] }))
      }
    }
  })

  it('writes what parse() reads back, and parse() reads it as 0.7.2 does', () => {
    check(
      fc.property(pieces, serializeOptions, (v, o) => {
        let h
        try {
          h = fork.serialize('foo', v, makeOptions(o, []))
        } catch {
          return
        }
        same(() => ({ fn: 'parse', args: [h] }))
        if (o.value === undefined && !(o.options && 'encode' in o.options)) {
          assert.strictEqual(fork.parse(h).foo, v)
        }
      })
    )
  })
})

// Some libraries add properties to built-in prototypes. With options that
// are falsy but not null (0, '', false), 0.7.2's parse reads nothing from
// them; serialize, as 2.0.2's, reads encode (`options?.encode`).
describe('falsy options', () => {
  it('read from the prototypes what 0.7.2 (parse) and 2.0.2 (serialize) read', () => {
    const protos = [Number.prototype, String.prototype, Boolean.prototype]
    const keys = [
      'decode',
      'encode',
      'maxAge',
      'domain',
      'path',
      'expires',
      'httpOnly',
      'secure',
      'priority',
      'sameSite'
    ]
    let log = []
    try {
      for (const proto of protos) {
        for (const key of keys) {
          Object.defineProperty(proto, key, {
            configurable: true,
            get() {
              log.push(key)
              return key === 'decode' || key === 'encode' ? () => 'x' : 1
            }
          })
        }
      }
      for (const options of [0, '', false]) {
        const seen = {}
        for (const [label, module] of [
          ['fork', fork],
          ['0.7.2', { parse: reference.parse, serialize: reference2.serialize }]
        ]) {
          log = []
          const parsed = module.parse('a=%20b', options)
          const written = module.serialize('a', 'b c', options)
          seen[label] = { parsed, written, log }
        }
        assert.deepStrictEqual(seen.fork, seen['0.7.2'])
      }
    } finally {
      for (const proto of protos) for (const key of keys) delete proto[key]
    }
  })
})

describe('module', () => {
  it('has 0.7.2 exports', () => {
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
  it('import sees the names it sees in 0.7.2', () => {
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
        ['--input-type=module', '-e', script, require.resolve('../../lib/cookie'), require.resolve('cookie-0.7.2')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
