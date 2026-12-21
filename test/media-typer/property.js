'use strict'

// The fork must behave exactly as media-typer 1.1.1 does. `reference` is the
// npm package itself, installed as media-typer-1.1.1.
//
// Each case calls both modules the same way and compares the result, or the
// error thrown (its class and message), and every property read from the
// object given to format(), in order (it is a Proxy that logs each get,
// and its values can be objects that log their conversion to a string).
// A parsed media type is compared by its own properties, its prototype's
// property names, and its constructor's name and length, and that
// constructor is called with and without `new`.
//
// Strings are built from the characters RFC 6838 allows in a type, subtype
// and suffix, the ones it doesn't, characters that lower-case to ASCII,
// spaces, `/` and `+` (several in one subtype too), and names at and past
// the 127-character limit.
//
// fast-check picks the strings with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/media-typer's test/property.js, run with Vitest on
// lib/media-typer.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/media-typer')
const reference = require('media-typer-1.1.1')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

function describeValue(v) {
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) !== Object.prototype) {
    const proto = Object.getPrototypeOf(v)
    return {
      own: Object.entries(v),
      keys: Reflect.ownKeys(v),
      proto: Object.getOwnPropertyNames(proto),
      ctor: [proto.constructor.name, proto.constructor.length]
    }
  }
  return v
}

function outcome(fn, log) {
  try {
    return { value: describeValue(fn()), log }
  } catch (err) {
    return { error: [err.constructor.name, err.message], log }
  }
}

// fn(module, log) for each module, with a fresh log for each
function same(fn) {
  const ourLog = []
  const theirLog = []
  assert.deepStrictEqual(
    outcome(() => fn(fork, ourLog), ourLog),
    outcome(() => fn(reference, theirLog), theirLog)
  )
}

// --- inputs ------------------------------------------------------------------

const piece = fc.constantFrom(
  'a',
  'Z',
  '0',
  '9',
  'text',
  'HTML',
  'svg',
  'xml',
  'vnd.',
  'x-',
  '!',
  '#',
  '$',
  '&',
  '^',
  '_',
  '.',
  '-',
  '+',
  '/',
  ' ',
  '  ',
  '\t',
  ';',
  '"',
  '(',
  '@',
  ',',
  '£',
  'é',
  // lower-case to ASCII letters (K, the Kelvin sign, to k), or not
  '\u212a',
  '\u0130',
  '',
  'a'.repeat(126),
  'a'.repeat(127)
)
const text = fc.oneof(
  fc.array(piece, { maxLength: 8 }).map((p) => p.join('')),
  fc.string()
)

const LIMITS = [125, 126, 127, 128].map((n) => 'a'.repeat(n))

// names made only of what RFC 6838 allows (and `+`), so most of them parse:
// several suffixes, facets, upper case
const nameChar = fc.constantFrom('a', 'B', '7', '!', '#', '$', '&', '^', '_', '.', '-', '+', '\u212a')
const validName = fc
  .tuple(fc.constantFrom('a', 'Z', '0', '\u212a'), fc.array(nameChar, { maxLength: 10 }))
  .map(([first, rest]) => first + rest.join(''))

// a value given to format() as type, subtype or suffix
const field = fc.oneof(
  text,
  validName,
  fc.constantFrom(undefined, null, '', 0, 1, 123, true, false, NaN, ['text'], {}, 'toString', LIMITS[2], LIMITS[3]),
  text.map((s) => ({ toStringOf: s }))
)

// builds the value fresh, logging the conversion of a { toStringOf } spec
function makeField(spec, name, log) {
  if (spec && typeof spec === 'object' && 'toStringOf' in spec) {
    return {
      toString() {
        log.push(['toString', name])
        return spec.toStringOf
      }
    }
  }
  return Array.isArray(spec) ? spec.slice() : spec && typeof spec === 'object' ? { ...spec } : spec
}

function makeObject(spec, log) {
  const target = {}
  for (const name of ['type', 'subtype', 'suffix']) {
    if (name in spec) target[name] = makeField(spec[name], name, log)
  }
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(['get', String(key)])
      return Reflect.get(t, key, receiver)
    }
  })
}

const objectSpec = fc.record({ type: field, subtype: field, suffix: field }, { requiredKeys: [] })

const NOT_STRINGS = [undefined, null, 0, 1, true, {}, [], ['text/html'], () => 'text/html', Symbol('x')]

// --- tests -------------------------------------------------------------------

describe('parse(string) and test(string)', () => {
  it('give 1.1.1 results and errors for generated strings', () => {
    check(
      fc.property(text, text, fc.constantFrom('', ' ', '  '), (type, subtype, pad) => {
        for (const s of [type, type + '/' + subtype, pad + type + '/' + subtype + pad]) {
          same((m) => m.parse(s))
          same((m) => m.test(s))
        }
      })
    )
  })

  it('give 1.1.1 results for generated valid-looking types', () => {
    check(
      fc.property(validName, validName, (type, subtype) => {
        for (const s of [type + '/' + subtype, type + '/' + subtype + '+' + type, ' ' + type + '/' + subtype]) {
          same((m) => m.parse(s))
          same((m) => m.test(s))
        }
      })
    )
  })

  it('give 1.1.1 results at the length limits', () => {
    for (const t of LIMITS) {
      for (const s of LIMITS) {
        for (const v of [t + '/' + s, t + '/' + s + '+xml', 'a/' + s + '+' + t, ' ' + t + '/b ']) {
          same((m) => m.parse(v))
          same((m) => m.test(v))
        }
      }
    }
  })

  it('give 1.1.1 errors for values that aren’t strings', () => {
    for (const v of NOT_STRINGS) {
      same((m) => m.parse(v))
      same((m) => m.test(v))
    }
    same((m) => m.parse())
    same((m) => m.test())
  })
})

describe('format(obj)', () => {
  it('gives 1.1.1 results, errors and reads for generated objects', () => {
    check(
      fc.property(objectSpec, (spec) => {
        same((m, log) => m.format(makeObject(spec, log)))
      })
    )
  })

  // all three names valid-looking, so each name's own check decides: in
  // objectSpec, a valid type and subtype with a suffix that only the subtype
  // check allows (a `.` or `+` in it) come up about once in 3,000 runs
  it('gives 1.1.1 results and errors for valid-looking names', () => {
    check(
      fc.property(validName, validName, fc.option(validName, { nil: undefined }), (type, subtype, suffix) => {
        same((m, log) => m.format(makeObject({ type, subtype, suffix }, log)))
      })
    )
  })

  it('gives 1.1.1 errors for values that aren’t objects', () => {
    for (const v of [...NOT_STRINGS, 'text/html', [], Object.create(null)]) {
      same((m) => m.format(v))
    }
    same((m) => m.format())
  })

  it('formats what parse() returns as 1.1.1 does', () => {
    check(
      fc.property(text, text, (type, subtype) => {
        same((m) => m.format(m.parse(type + '/' + subtype)))
      })
    )
  })
})

describe('MediaType', () => {
  // parse() results expose the constructor, which isn't exported
  it('is called with and without new as in 1.1.1', () => {
    for (const args of [[], ['text', 'html'], ['image', 'svg', 'xml']]) {
      same((m) => new (m.parse('a/b').constructor)(...args))
      same((m) => m.parse('a/b').constructor(...args))
      same((m) => m.parse('a/b').constructor.call({}, ...args))
    }
  })
})

describe('module', () => {
  it('has 1.1.1 exports', () => {
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    assert.deepStrictEqual(Object.getOwnPropertyNames(fork), Object.getOwnPropertyNames(reference))
    assert.strictEqual(fork.__esModule, reference.__esModule)
    assert.strictEqual(Object.getPrototypeOf(fork), Object.getPrototypeOf(reference))
    for (const name of Object.keys(reference)) {
      assert.strictEqual(fork[name].name, reference[name].name)
      assert.strictEqual(fork[name].length, reference[name].length)
    }
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 1.1.1', () => {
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
          require.resolve('../../lib/media-typer'),
          require.resolve('media-typer-1.1.1')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
