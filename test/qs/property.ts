// The fork must give what qs 6.17.2 gives. `reference` is the npm package
// itself, Express's dev dependency `qs` (6.17.2). From abedmurrar/qs's
// test/property.js, with Express's shared property settings (PROPERTY_RUNS,
// PROPERTY_SEED).
//
// Each case is run twice, once with each package, on inputs and options
// built afresh from the same spec, and observed; the two observations must
// be equal (assert.deepStrictEqual: prototypes, array holes and own
// `__proto__` keys included):
//
//   * the value returned, or the error thrown (its class and message);
//   * every read of the options object (through a Proxy, in order), and
//     every call qs makes to a decoder, encoder, filter, sort or
//     serializeDate given in them, with its arguments, in order (including
//     whether the default decoder or encoder it passes is its own
//     utils.decode or utils.encode);
//   * the input afterwards (qs must not change it, or change it the same way);
//   * which of the objects in the result are marked as an array that went
//     over arrayLimit (utils.isOverflow), which later merges read.
//
// parse runs on query strings built from the pieces qs reads specially, on
// keys that repeat (around arrayLimit), and on objects; stringify runs on
// random values (null-prototype objects, sparse arrays, arrays with other
// keys, Dates, Buffers, bigints, symbols, objects with their own toString,
// valueOf or Symbol.toPrimitive, shared references and cycles). Both get
// every option, with valid values and others, so the TypeErrors match too.
// utils' functions are compared directly, as `qs/lib/utils` is importable.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { types } from 'node:util'
import fc from 'fast-check'
import oursIndex from '../../lib/qs'
import oursFormats from '../../lib/qs/formats'
import oursParse from '../../lib/qs/parse'
import oursStringify from '../../lib/qs/stringify'
import oursUtils from '../../lib/qs/utils'
import referenceIndex from 'qs'
import referenceFormats from 'qs/lib/formats'
import referenceParse from 'qs/lib/parse'
import referenceStringify from 'qs/lib/stringify'
import referenceUtils from 'qs/lib/utils'

import { check } from '../property/support'

const MODULES = ['index', 'parse', 'stringify', 'utils', 'formats']

// lib/qs (ours) and the npm package, each file as `require` gives it (Vitest
// leaves both to Node, so these are the instances the files load each other as)
const fork: any = {
  index: oursIndex,
  parse: oursParse,
  stringify: oursStringify,
  utils: oursUtils,
  formats: oursFormats
}
const reference: any = {
  index: referenceIndex,
  parse: referenceParse,
  stringify: referenceStringify,
  utils: referenceUtils,
  formats: referenceFormats
}

// each file's path, for the child processes below
const LIB_QS = path.join(__dirname, '..', '..', 'lib', 'qs')
const REFERENCE_LIB = path.dirname(createRequire(__filename).resolve('qs'))
const files = (dir) => MODULES.map((name) => path.join(dir, name + '.js'))

// --- observing a call ----------------------------------------------------------

// Leaves that are objects with their own toString, valueOf or
// Symbol.toPrimitive, functions and RegExps, made afresh for every run from
// their kind (qs's merge can write to them).
const kinds = new WeakMap()
function makeSpecial(kind) {
  let obj
  switch (kind) {
    case 'toString':
      obj = Object.defineProperty({}, 'toString', { value: () => 'T&S' })
      break
    case 'valueOf':
      obj = Object.defineProperty(Object.create(null), 'valueOf', { value: () => 'V=1' })
      break
    case 'toPrimitive':
      obj = Object.defineProperty({}, Symbol.toPrimitive, { value: () => 'P' })
      break
    case 'bare':
      obj = Object.create(null)
      break
    case 'badToString':
      obj = Object.defineProperty(Object.create(null), 'toString', { value: 'nope' })
      break
    case 'function':
      obj = function named() {}
      break
    default:
      obj = /a+/g
  }
  kinds.set(obj, kind)
  return obj
}

// A deep copy that keeps prototypes, holes, own `__proto__` keys, non-index
// keys on arrays, and shared references and cycles. Every case is copied for
// each run, so neither run sees what the other changed, and fast-check's
// values (which it can hand out again in later cases) stay as generated.
function copy(value, seen = new Map()) {
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
    return value
  }
  if (seen.has(value)) {
    return seen.get(value)
  }
  if (kinds.has(value)) {
    const fresh = makeSpecial(kinds.get(value))
    seen.set(value, fresh)
    return fresh
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.from(value)
  }
  if (value instanceof Date) {
    return new Date(dateTime(value))
  }
  const out = Array.isArray(value) ? new Array(value.length) : Object.create(Object.getPrototypeOf(value))
  seen.set(value, out)
  for (const key of Reflect.ownKeys(value)) {
    if (Array.isArray(value) && key === 'length') {
      continue
    }
    const desc = Object.getOwnPropertyDescriptor(value, key)
    if ('value' in desc) {
      desc.value = copy(desc.value, seen)
    }
    Object.defineProperty(out, key, desc)
  }
  return out
}

// Read through the prototypes: merge can give a Buffer or a Date its own
// `toString` or `getTime` key.
const bufferHex = (buf) => Buffer.prototype.toString.call(buf, 'hex')
const dateTime = (date) => Date.prototype.getTime.call(date)

// In a result, tell a Buffer, Date or RegExp by its internal slots, not its
// prototype chain: merging two arrays assigns the source's own keys, so a
// source array's own `__proto__` key sets the target array's prototype (in
// qs 6.17.2 too), and an array can then be `instanceof Buffer`.
const isBuffer = (value) => types.isUint8Array(value) && Buffer.isBuffer(value)

function errorOf(err) {
  if (err instanceof Error) {
    return { class: err.constructor.name, message: err.message }
  }
  return { thrown: err }
}

// What a callback is given, for the log: primitives as they are, objects by
// their kind and keys (qs may change them later).
function summary(value) {
  if (typeof value === 'symbol') {
    return value.toString()
  }
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
    return value
  }
  if (isBuffer(value)) {
    return ['Buffer', bufferHex(value)]
  }
  if (types.isDate(value)) {
    return ['Date', dateTime(value)]
  }
  return [
    typeof value,
    Array.isArray(value) ? 'array' : Object.getPrototypeOf(value) === null ? 'null' : 'object',
    Object.keys(value)
  ]
}

// The options object, as a Proxy that logs every read.
function logged(options, log) {
  if (!options || typeof options !== 'object') {
    return options
  }
  return new Proxy(options, {
    get(target, key, receiver) {
      log.push(['get', String(key)])
      return Reflect.get(target, key, receiver)
    },
    has(target, key) {
      log.push(['has', String(key)])
      return Reflect.has(target, key)
    },
    ownKeys(target) {
      log.push(['ownKeys'])
      return Reflect.ownKeys(target)
    },
    getOwnPropertyDescriptor(target, key) {
      log.push(['getOwnPropertyDescriptor', String(key)])
      return Reflect.getOwnPropertyDescriptor(target, key)
    }
  })
}

// Every object or array in a result, with whether utils.isOverflow says it
// went over arrayLimit.
function overflowMarks(impl, value) {
  const marks = []
  const seen = new Set()
  const walk = (v, path) => {
    if (!v || typeof v !== 'object' || seen.has(v)) {
      return
    }
    seen.add(v)
    marks.push([path, impl.utils.isOverflow(v)])
    for (const key of Object.keys(v)) {
      walk(v[key], `${path}[${key}]`)
    }
  }
  walk(value, '')
  return marks
}

// An observation as plain data, for assert.deepStrictEqual: each object as
// its kind, prototype and own keys (in order, holes left out), so the two
// runs' own functions and RegExps compare by what they are; a second visit
// to an object (a shared reference or a cycle) as the number of the first.
function canon(value, seen = new Map()) {
  if (typeof value === 'symbol') {
    return ['symbol', value.toString()]
  }
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
    return value
  }
  if (seen.has(value)) {
    return ['seen', seen.get(value)]
  }
  seen.set(value, seen.size)
  const proto = Object.getPrototypeOf(value)
  const out = {
    kind: isBuffer(value)
      ? `Buffer ${bufferHex(value)}`
      : types.isDate(value)
        ? `Date ${dateTime(value)}`
        : types.isRegExp(value)
          ? `RegExp ${RegExp.prototype.toString.call(value)}`
          : typeof value === 'function'
            ? `function ${value.name}`
            : Array.isArray(value)
              ? `array ${value.length}`
              : 'object',
    proto:
      proto === null
        ? null
        : proto === Object.prototype
          ? 'Object'
          : proto === Array.prototype
            ? 'Array'
            : Array.isArray(value)
              ? canon(proto, seen)
              : 'other',
    entries: []
  }
  if (!isBuffer(value)) {
    for (const k of Object.keys(value)) {
      out.entries.push([k, canon(value[k], seen)])
    }
  }
  return out
}

// Run `call(impl, args, log)` with each package on its own copy of `args`;
// the observations must be equal.
function same(args, call) {
  const observe = (impl) => {
    const input = copy(args)
    const log = []
    let result
    try {
      result = { value: call(impl, input, log) }
    } catch (err) {
      result = { error: errorOf(err) }
    }
    return canon({ result, log, input, overflow: overflowMarks(impl, result.value) })
  }
  assert.deepStrictEqual(observe(fork), observe(reference))
}

// --- options -------------------------------------------------------------------

// Each option: one of its valid values, or now and then another value (most
// of which qs replaces by the default; some make it throw a TypeError).
function option(valid, other) {
  return fc.oneof(
    { arbitrary: fc.constantFrom(...valid), weight: 24 },
    { arbitrary: fc.constantFrom(...other), weight: 1 }
  )
}
const bool = option([true, false], [undefined, null, 0, 1, '', 'true'])
const notOptions = fc.constantFrom(undefined, null, false, 0, '', 'x', 1)

function optionsSpec(fields) {
  return fc.oneof(
    { arbitrary: notOptions, weight: 1 },
    {
      arbitrary: fc
        .tuple(fc.record(fields, { requiredKeys: [] }), fc.boolean())
        .map(([fieldsSpec, nullProto]) => (nullProto ? Object.assign(Object.create(null), fieldsSpec) : fieldsSpec)),
      weight: 8
    }
  )
}

const decoders = {
  // the default decoder, called by name
  passthrough: (log, impl) =>
    function (str, defaultDecoder, charset, type) {
      log.push(['decoder', str, charset, type, defaultDecoder === impl.utils.decode])
      return defaultDecoder(str, defaultDecoder, charset)
    },
  upper: (log) =>
    function (str, defaultDecoder, charset, type) {
      log.push(['decoder', str, charset, type])
      const decoded = defaultDecoder(str, defaultDecoder, charset)
      return type === 'value' ? decoded.toUpperCase() : decoded
    },
  // keys and values that aren't strings
  odd: (log) =>
    function (str, defaultDecoder, charset, type) {
      log.push(['decoder', str, charset, type])
      const decoded = defaultDecoder(str, defaultDecoder, charset)
      if (decoded === 'n') return null
      if (decoded === 'u') return undefined
      if (/^\d+$/.test(decoded)) return Number(decoded)
      if (type === 'value' && decoded === 'o') return { o: 1 }
      return decoded
    },
  throws: (log) =>
    function (str, defaultDecoder, charset, type) {
      log.push(['decoder', str, charset, type])
      if (str.includes('z')) throw new SyntaxError(`no z: ${str}`)
      return str
    }
}

const parseFields = {
  allowDots: bool,
  allowEmptyArrays: bool,
  allowPrototypes: bool,
  allowSparse: bool,
  arrayLimit: option([-1, 0, 1, 2, 3, 5, 20, 21, 100], [undefined, 1.5, Number.NaN, Infinity, '5', null]),
  charset: option(['utf-8', 'iso-8859-1'], [undefined, null, 'UTF-8', 'latin1']),
  charsetSentinel: bool,
  comma: bool,
  decodeDotInKeys: bool,
  decoder: option(['passthrough', 'upper', 'odd', 'throws'], [undefined, null, 'not-a-function']),
  delimiter: option(['&', ';', ',', /[&;]/, /[;,] */, '&&'], [undefined, '', 1, null]),
  depth: option([0, 1, 2, 3, 5, false], [undefined, true, -1, 1.5, Number.NaN, Infinity, '2']),
  duplicates: option(['combine', 'first', 'last'], [undefined, null, 'x']),
  ignoreQueryPrefix: bool,
  interpretNumericEntities: bool,
  parameterLimit: option([1, 2, 5, 12, 1000, Infinity], [undefined, 0, -1, 1.5, Number.NaN, '3']),
  parseArrays: bool,
  plainObjects: bool,
  strictDepth: bool,
  strictMerge: bool,
  strictNullHandling: bool,
  throwOnLimitExceeded: bool
}

const stringifyFields = {
  addQueryPrefix: bool,
  allowDots: bool,
  allowEmptyArrays: bool,
  arrayFormat: option(['brackets', 'comma', 'indices', 'repeat'], [undefined, null, 'x', 'toString', 'hasOwnProperty']),
  charset: option(['utf-8', 'iso-8859-1'], [undefined, null, '', 'UTF-8']),
  charsetSentinel: bool,
  commaRoundTrip: bool,
  delimiter: option(['&', ';', '', '%%'], [undefined, 1, null]),
  depth: option([0, 1, 2, 3, 6, Infinity], [undefined, -1, Number.NaN, '3']),
  encode: bool,
  encodeDotInKeys: bool,
  encoder: option(['passthrough', 'tagged', 'odd', 'throws'], [undefined, null, 'not-a-function']),
  encodeValuesOnly: bool,
  filter: option(
    [
      'identity',
      'drop',
      'expand',
      'arrays',
      'replace',
      ['a', 'b'],
      [0, 1, 'a'],
      ['b', 'a', 'c', '0'],
      ['a', null, 0, undefined],
      []
    ],
    [undefined, null, 'a']
  ),
  format: option(['RFC1738', 'RFC3986', 'WHATWG'], [undefined, null, 'rfc1738', 'toString', '__proto__']),
  indices: bool,
  serializeDate: option(['time', 'tagged', 'object'], [undefined, null]),
  skipNulls: bool,
  sort: option(['ascending', 'descending'], [undefined, null, 'not-a-function']),
  strictNullHandling: bool
}

const encoders = {
  passthrough: (log, impl) =>
    function (str, defaultEncoder, charset, type, format) {
      log.push(['encoder', summary(str), charset, type, format, defaultEncoder === impl.utils.encode])
      return defaultEncoder(str, defaultEncoder, charset, type, format)
    },
  tagged: (log) =>
    function (str, defaultEncoder, charset, type, format) {
      log.push(['encoder', summary(str), charset, type, format])
      return `${type}:${defaultEncoder(str, defaultEncoder, charset, type, format)}`
    },
  // results that aren't strings: the formatter is given them
  odd: (log) =>
    function (str, defaultEncoder, charset, type, format) {
      log.push(['encoder', summary(str), charset, type, format])
      if (str === 'n') return null
      if (str === 'a b') return 42
      return defaultEncoder(str, defaultEncoder, charset, type, format)
    },
  throws: (log) =>
    function (str, defaultEncoder, charset, type, format) {
      log.push(['encoder', summary(str), charset, type, format])
      if (str === 'z') throw new Error('no z')
      return defaultEncoder(str, defaultEncoder, charset, type, format)
    }
}

const filters = {
  identity: (log) =>
    function (prefix, value) {
      log.push(['filter', prefix, summary(value)])
      return value
    },
  drop: (log) =>
    function (prefix, value) {
      log.push(['filter', prefix, summary(value)])
      return prefix.includes('b') ? undefined : value
    },
  // primitives turned into objects that hold them again (so stringify's
  // cycle check sees primitives), up to a depth
  expand: (log) =>
    function (prefix, value) {
      log.push(['filter', prefix, summary(value)])
      if ((value === 'x' || value === 1 || value === '') && prefix.split('[').length <= 4) {
        return { k: value, l: [value, 1] }
      }
      return value
    },
  arrays: (log) =>
    function (prefix, value) {
      log.push(['filter', prefix, summary(value)])
      // not a string the comma format joined (stringify passes that to the
      // filter again, at the same prefix)
      if (typeof value === 'string' && value.length > 1 && !value.includes(',')) return value.split('')
      if (value instanceof Date) return value.getTime()
      return value
    },
  // an object whose key repeats its parent's key (`x[k][k]`) swapped for a
  // fresh one, so stringify's cycle check sees an object it then doesn't
  // recurse into, and can meet it again by another path (`x[k][j]`)
  replace: (log) =>
    function (prefix, value) {
      log.push(['filter', prefix, summary(value)])
      if (value && typeof value === 'object' && /\[([^[\]]*)\]\[\1\]$/.test(prefix)) {
        return { r: 1 }
      }
      return value
    }
}

const sorts = {
  ascending: (log) =>
    function (a, b) {
      log.push(['sort', a, b])
      return a < b ? -1 : a > b ? 1 : 0
    },
  descending: (log) =>
    function (a, b) {
      log.push(['sort', a, b])
      return a < b ? 1 : a > b ? -1 : 0
    }
}

const serializeDates = {
  time: (log) =>
    function (d) {
      log.push(['serializeDate', d.getTime()])
      return d.getTime()
    },
  tagged: (log) =>
    function (d) {
      log.push(['serializeDate', d.getTime()])
      return `D${d.getTime()}`
    },
  object: (log) =>
    function (d) {
      log.push(['serializeDate', d.getTime()])
      return { t: d.getTime() }
    }
}

const callbacks = { decoder: decoders, encoder: encoders, filter: filters, sort: sorts, serializeDate: serializeDates }

// The options for one run: callbacks named in the spec are made for this
// run's log and package.
function buildOptions(spec, log, impl) {
  if (!spec || typeof spec !== 'object') {
    return spec
  }
  const options = Object.getPrototypeOf(spec) === null ? Object.create(null) : {}
  for (const key of Object.keys(spec)) {
    const value = spec[key]
    const made = callbacks[key] && typeof value === 'string' && callbacks[key][value]
    options[key] = made ? made(log, impl) : value
  }
  return logged(options, log)
}

// --- query strings ----------------------------------------------------------------

const piece = fc.oneof(
  {
    arbitrary: fc.constantFrom(
      'a',
      'b',
      'c',
      'x',
      'z',
      'n',
      'u',
      'o',
      '0',
      '1',
      '2',
      '19',
      '20',
      '21',
      '100',
      '[',
      ']',
      '[]',
      '[0]',
      '[1]',
      '[20]',
      '[21]',
      '[a]',
      '[b]',
      '[]=',
      '][',
      '.',
      '..',
      '.a',
      '=',
      '&',
      '&&',
      ';',
      ',',
      '+',
      '?',
      '#',
      '%',
      '%2',
      '%zz',
      '%5B',
      '%5D',
      '%5b',
      '%5d',
      '%2E',
      '%2e',
      '%252E',
      '%252e',
      '%20',
      '%26',
      '%3D',
      '%2C',
      '%E9',
      '%FF',
      '%C3%A9',
      '%E2%9C%93',
      '%F0%9F%98%80',
      '%ED%A0%80',
      '%26%239786%3B',
      '&#9786;',
      '&#128512;',
      '&#1114112;',
      '&#55357;',
      '&#56832;',
      '&#55296;',
      '&#x41;',
      '__proto__',
      '%5F_proto__',
      'constructor',
      'prototype',
      'toString',
      'hasOwnProperty',
      'valueOf',
      'utf8=%E2%9C%93',
      'utf8=%26%2310003%3B',
      'utf8=%e2%9c%93',
      'utf8=%26%2310003%3b',
      'utf8=x',
      '\uD800',
      'é',
      '☃',
      '😀'
    ),
    weight: 6
  },
  { arbitrary: fc.string({ maxLength: 4 }), weight: 1 }
)
const queryString = fc.array(piece, { maxLength: 24 }).map((pieces) => pieces.join(''))

// Strings with several `+`, with and without a `%`: decode() has a path
// for each, and replacing only the first `+` on either path passed every
// other test (queryString rarely has two `+` in one string, and then
// nearly always a `%` too).
const plusString = fc.oneof(
  fc.string({
    unit: fc.constantFrom('+', '+', '+', 'a', ' ', 'é', '%', '2', 'B', '%2B', '%20', '%E9', '%zz'),
    maxLength: 16
  }),
  fc.constantFrom('a+b+c', '++', 'a+b+c%20d', '%2B+%2B+', '+%+', 'a++b')
)

// Pairs whose keys repeat, so arrays reach arrayLimit and duplicates combine.
const repeatedKeys = fc
  .array(
    fc.tuple(
      fc.constantFrom('a', 'a[]', 'a[0]', 'a[1]', 'a[2]', 'a[20]', 'a[b]', 'a.b', 'a[][]', 'a%5B%5D', 'b', 'b[c]'),
      fc.constantFrom('', '=', '=x', '=y,z', '=x,y,z', '=1', '=%2C', '=n', '=o')
    ),
    { maxLength: 30 }
  )
  .map((pairs) => pairs.map(([k, v]) => k + v).join('&'))

// Whole key=value pairs: keys with brackets, dots and encoded dots at any
// depth, values with commas, encoded non-ASCII and encoded numeric entities,
// and the two charset sentinels, joined by & (or ;).
const segment = fc.constantFrom(
  'a',
  'b',
  '0',
  '1',
  '21',
  '',
  'b.c',
  'b%2Ec',
  'b%2ec',
  'b%252Ec',
  'b%252ec',
  '__proto__',
  'toString'
)
const pairKey = fc.oneof(
  fc.constantFrom(
    'a',
    'a.b',
    'a%2Eb',
    'a%252Eb',
    'a%252eb',
    'a.b.c',
    'a..b',
    '.a',
    'a[]',
    'a[b.c]',
    '[a]',
    '[]',
    ']a',
    'a]',
    '?a',
    'utf8',
    '__proto__',
    'toString'
  ),
  fc
    .tuple(
      fc.constantFrom('a', 'b', 'a.b', ''),
      fc.array(segment, { maxLength: 8 }),
      fc.constantFrom('', '[]', '.c', ']', '[')
    )
    .map(([head, segments, tail]) => head + segments.map((s) => `[${s}]`).join('') + tail)
)
const pairValue = fc.constantFrom(
  '',
  'x',
  'y,z',
  ',x',
  'x,',
  '%2C',
  '+',
  '%20a',
  '%E9',
  '%C3%A9',
  '%FF',
  '%26%239786%3B',
  '%26%23128512%3B',
  '%26%231114111%3B',
  '%26%231114112%3B',
  '%26%2355357%3B%26%2356832%3B',
  '%26%2355296%3B',
  '%26%2356832%3B',
  '%26%2365%3B,%26%2366%3B',
  'n',
  'o',
  'z',
  '1',
  '~*()',
  'toString',
  '__proto__',
  'hasOwnProperty'
)
const pairs = fc
  .tuple(
    fc.array(
      fc.oneof(
        {
          arbitrary: fc.tuple(pairKey, fc.option(pairValue)).map(([k, v]) => (v === null ? k : `${k}=${v}`)),
          weight: 8
        },
        {
          arbitrary: fc.constantFrom(
            'utf8=%E2%9C%93',
            'utf8=%26%2310003%3B',
            'utf8=%e2%9c%93',
            'utf8=%26%2310003%3b',
            'utf8=x',
            ''
          ),
          weight: 1
        }
      ),
      { maxLength: 12 }
    ),
    fc.constantFrom('&', '&', ';')
  )
  .map(([list, delimiter]) => list.join(delimiter))

const parseInput = fc.oneof(queryString, repeatedKeys, pairs, fc.constantFrom('', null, undefined))

// --- values --------------------------------------------------------------------

const key = fc.oneof(
  {
    arbitrary: fc.constantFrom(
      'a',
      'b',
      'c',
      'x',
      'a.b',
      'a.b.c',
      'a..b',
      'a[b]',
      '[]',
      '0',
      '1',
      '20',
      '21',
      '',
      ' ',
      'é',
      '__proto__',
      'constructor',
      'toString',
      'null',
      'undefined'
    ),
    weight: 5
  },
  { arbitrary: fc.string({ maxLength: 3 }), weight: 1 }
)

const special = fc
  .constantFrom('toString', 'valueOf', 'toPrimitive', 'bare', 'badToString', 'function', 'regexp')
  .map(makeSpecial)

const leaf = fc.oneof(
  { arbitrary: fc.string({ maxLength: 6 }), weight: 3 },
  {
    arbitrary: fc.constantFrom(
      '',
      'x',
      'z',
      'n',
      'a b',
      'é',
      '😀',
      '\uD800',
      '\uDC00x',
      '+',
      '%',
      '&=',
      '.',
      ',',
      'a.b',
      '[]',
      "~*()!'",
      'toString',
      '__proto__',
      'constructor'
    ),
    weight: 4
  },
  fc.integer(),
  fc.double(),
  fc.boolean(),
  fc.constantFrom(null, undefined, 1, 0, -0),
  fc.date(),
  fc.bigInt(),
  fc.constantFrom(Symbol('s'), Symbol.iterator),
  fc.uint8Array({ maxLength: 4 }).map((bytes) => Buffer.from(bytes)),
  special
)

function define(target, k, v) {
  Object.defineProperty(target, k, { configurable: true, enumerable: true, value: v, writable: true })
  return target
}

const tree = fc.letrec((tie) => ({
  node: fc.oneof({ depthSize: 'small', withCrossShrink: true }, leaf, tie('object'), tie('array')),
  object: fc
    .tuple(fc.array(fc.tuple(key, tie('node')), { maxLength: 4 }), fc.boolean())
    .map(([entries, nullProto]) =>
      entries.reduce((obj, [k, v]) => define(obj, k, v), nullProto ? Object.create(null) : {})
    ),
  array: fc
    .tuple(fc.sparseArray(tie('node'), { maxLength: 5 }), fc.option(fc.tuple(key, tie('node')), { freq: 5 }))
    .map(([arr, extra]) => (extra ? define(arr, extra[0], extra[1]) : arr))
}))

// The objects and arrays inside a value, in depth-first order.
function containers(value, list = []) {
  if (value && typeof value === 'object' && !kinds.has(value) && !Buffer.isBuffer(value) && !(value instanceof Date)) {
    if (list.includes(value)) return list
    list.push(value)
    for (const k of Object.keys(value)) {
      containers(value[k], list)
    }
  }
  return list
}

// A value where one container gets a property pointing at another: an
// ancestor (a cycle), itself, or a sibling (a shared reference).
const linked = fc.tuple(tree.object, fc.nat(), fc.nat(), key, fc.boolean()).map(([value, from, to, k, link]) => {
  if (link) {
    const list = containers(value)
    define(list[from % list.length], k, list[to % list.length])
  }
  return value
})

const stringifyInput = fc.oneof({ arbitrary: linked, weight: 8 }, tree.array, leaf)

// An object that holds itself at two keys, so it is reached again by
// another path after the `replace` filter swaps an inner occurrence of it;
// `linked` makes one link only.
const twoPaths = fc.tuple(tree.object, key, key).map(([value, first, second]) => {
  define(value, first, value)
  define(value, second, value)
  return value
})

// Object input whose cyclic values meet in a merge: two values that each
// hold themselves at the same key, or one such value twice, merged at one
// index by a bracket key next to them. `linked` makes one link only, so
// merge never met the same pair again while merging it there.
const meetingCycles = fc
  .tuple(tree.object, tree.object, key, fc.boolean(), fc.constantFrom('a[0]', 'a[1]', 'a[]', 'a[b]', 'a'), fc.boolean())
  .map(([first, second, k, twice, bracketKey, bracketFirst]) => {
    define(first, k, first)
    const other = twice ? first : define(second, k, second)
    const input = {}
    if (bracketFirst) define(input, bracketKey, 'x')
    define(input, 'a', [first, other])
    if (!bracketFirst) define(input, bracketKey, 'x')
    return input
  })

// --- the properties ------------------------------------------------------------------

describe('qs matches qs 6.17.2', () => {
  it('parse(string, options)', () => {
    check(
      fc.property(parseInput, optionsSpec(parseFields), (str, spec) => {
        same([str], (impl, [input], log) => impl.index.parse(input, buildOptions(spec, log, impl)))
      })
    )
  })

  it('parse(string) on keys and values with several `+`', () => {
    check(
      fc.property(plusString, plusString, optionsSpec(parseFields), (k, v, spec) => {
        const str = k + '=' + v + '&' + v + '=' + k
        same([str], (impl, [input], log) => impl.index.parse(input, buildOptions(spec, log, impl)))
      })
    )
  })

  it('parse(string) with the options Express and body-parser set', () => {
    check(
      fc.property(
        parseInput,
        fc.record(
          {
            allowPrototypes: fc.constant(true),
            arrayLimit: fc.integer({ min: -1, max: 25 }),
            depth: fc.oneof(fc.integer({ min: 0, max: 8 }), fc.constant(32)),
            parameterLimit: fc.oneof(fc.integer({ min: 1, max: 12 }), fc.constant(1000), fc.constant(Infinity)),
            charset: fc.constantFrom('utf-8', 'iso-8859-1'),
            charsetSentinel: fc.boolean(),
            interpretNumericEntities: fc.boolean(),
            strictDepth: fc.boolean(),
            throwOnLimitExceeded: fc.boolean()
          },
          { requiredKeys: ['allowPrototypes'] }
        ),
        (str, spec) => {
          same([str], (impl, [input], log) => impl.parse(input, buildOptions(spec, log, impl)))
        }
      )
    )
  })

  // Keys that differ only in the hex case of an escape that decodeDotInKeys
  // decodes later (`a%252eb` and `a%252Eb`) are one key for `duplicates`:
  // the random strings above hold both spellings with decodeDotInKeys and
  // `duplicates: 'first'` or `'last'` too rarely to notice a change there.
  it('parse(string) with decodeDotInKeys and duplicates, on keys whose escapes differ in case', () => {
    const dotPairs = fc
      .array(
        fc.tuple(
          fc.constantFrom('a%252eb', 'a%252Eb', 'a.b', 'a%2Eb', 'a[b%252ec]', 'a[b%252Ec]', 'a[b.c]', 'a%252e'),
          fc.constantFrom('', '=x', '=y', '=y,z')
        ),
        { minLength: 1, maxLength: 6 }
      )
      .map((list) => list.map(([k, v]) => k + v).join('&'))
    check(
      fc.property(
        dotPairs,
        fc.record({
          allowDots: fc.boolean(),
          comma: fc.boolean(),
          decodeDotInKeys: fc.constant(true),
          duplicates: fc.constantFrom('combine', 'first', 'last'),
          strictMerge: fc.boolean()
        }),
        (str, spec) => {
          same([str], (impl, [input], log) => impl.parse(input, buildOptions(spec, log, impl)))
        }
      )
    )
  })

  it('parse(object, options)', () => {
    check(
      fc.property(linked, optionsSpec(parseFields), (value, spec) => {
        same([value], (impl, [input], log) => impl.index.parse(input, buildOptions(spec, log, impl)))
      })
    )
    check(
      fc.property(meetingCycles, optionsSpec(parseFields), (value, spec) => {
        same([value], (impl, [input], log) => impl.index.parse(input, buildOptions(spec, log, impl)))
      })
    )
  })

  it('stringify(value, options), with shared references and cycles', () => {
    check(
      fc.property(stringifyInput, optionsSpec(stringifyFields), (value, spec) => {
        same([value], (impl, [input], log) => impl.index.stringify(input, buildOptions(spec, log, impl)))
      })
    )
  })

  it('parse(string) with the options about arrays, always set', () => {
    check(
      fc.property(
        fc.oneof(pairs, repeatedKeys),
        fc.record({
          allowEmptyArrays: fc.boolean(),
          allowSparse: fc.boolean(),
          arrayLimit: fc.integer({ min: -1, max: 4 }),
          comma: fc.boolean(),
          duplicates: fc.constantFrom('combine', 'first', 'last'),
          parseArrays: fc.boolean(),
          plainObjects: fc.boolean(),
          strictMerge: fc.boolean(),
          strictNullHandling: fc.boolean(),
          throwOnLimitExceeded: fc.boolean()
        }),
        (str, spec) => {
          same([str], (impl, [input], log) => impl.parse(input, buildOptions(spec, log, impl)))
        }
      )
    )
  })

  it('stringify(value) with the options about dots, arrays and formats, always set', () => {
    check(
      fc.property(
        stringifyInput,
        fc.record({
          allowDots: fc.boolean(),
          allowEmptyArrays: fc.boolean(),
          arrayFormat: fc.constantFrom('brackets', 'comma', 'indices', 'repeat'),
          commaRoundTrip: fc.boolean(),
          encodeDotInKeys: fc.boolean(),
          encodeValuesOnly: fc.boolean(),
          format: fc.constantFrom('RFC1738', 'RFC3986', 'WHATWG'),
          skipNulls: fc.boolean(),
          strictNullHandling: fc.boolean()
        }),
        (value, spec) => {
          same([value], (impl, [input], log) => impl.stringify(input, buildOptions(spec, log, impl)))
        }
      )
    )
  })

  // Empty arrays with `arrayFormat: 'comma'`, `commaRoundTrip` and
  // `allowEmptyArrays` all set: the random options above meet all three only
  // once in 32 cases, and the tree rarely holds an empty array then, so a
  // change to how commaRoundTrip treats an empty array (`length <= 1` for
  // `length === 1`) passed every other test.
  it('stringify(value) with empty arrays, comma format, commaRoundTrip and allowEmptyArrays', () => {
    const withEmptyArrays = fc.dictionary(
      key,
      fc.oneof(fc.constant([]), fc.constant([[]]), fc.constant({ x: [] }), leaf, tree.array),
      { minKeys: 1, maxKeys: 4 }
    )
    check(
      fc.property(
        withEmptyArrays,
        fc.record({
          allowDots: fc.boolean(),
          encodeDotInKeys: fc.boolean(),
          encodeValuesOnly: fc.boolean(),
          format: fc.constantFrom('RFC1738', 'RFC3986', 'WHATWG'),
          skipNulls: fc.boolean(),
          strictNullHandling: fc.boolean()
        }),
        (value, spec) => {
          const options = { ...spec, arrayFormat: 'comma', commaRoundTrip: true, allowEmptyArrays: true }
          same([value], (impl, [input], log) => impl.stringify(input, buildOptions(options, log, impl)))
        }
      )
    )
  })

  it('stringify(parse(string)) with the same options', () => {
    check(
      fc.property(parseInput, optionsSpec(parseFields), optionsSpec(stringifyFields), (str, parseSpec, spec) => {
        same([str], (impl, [input], log) => {
          const parsed = impl.parse(input, buildOptions(parseSpec, log, impl))
          return [parsed, impl.stringify(parsed, buildOptions(spec, log, impl))]
        })
      })
    )
  })

  it('stringify(value) where a filter swaps an occurrence of an object reached by two paths', () => {
    check(
      fc.property(
        twoPaths,
        fc.record({
          allowDots: fc.boolean(),
          arrayFormat: fc.constantFrom('brackets', 'comma', 'indices', 'repeat'),
          depth: fc.constantFrom(3, 5, Infinity),
          filter: fc.constant('replace'),
          skipNulls: fc.boolean()
        }),
        (value, spec) => {
          same([{ x: value }], (impl, [input], log) => impl.stringify(input, buildOptions(spec, log, impl)))
        }
      )
    )
  })

  // The error must be the cycle's whenever the value stringifies without the
  // cycle: an invalid Date met before the cycle throws its own RangeError.
  it('a cycle throws the same RangeError', () => {
    check(
      fc.property(tree.object, key, (value, k) => {
        let acyclic = true
        try {
          fork.stringify({ root: value })
        } catch {
          acyclic = false
        }
        define(value, k, value)
        same([value], (impl, [input]) => impl.stringify({ root: input }))
        if (acyclic) {
          assert.throws(() => fork.stringify({ root: value }), /^RangeError: Cyclic object value$/)
        }
      })
    )
  })

  it('formatters', () => {
    check(
      fc.property(fc.constantFrom('RFC1738', 'RFC3986', 'WHATWG'), leaf, (format, value) => {
        same([value], (impl, [input]) => impl.formats.formatters[format](input))
      })
    )
  })
})

// --- utils --------------------------------------------------------------------------

const anyValue = fc.oneof(leaf, tree.object, tree.array)
const mergeOptions = fc.option(
  fc.record(
    {
      allowPrototypes: fc.boolean(),
      arrayLimit: fc.integer({ min: -1, max: 6 }),
      plainObjects: fc.boolean(),
      strictMerge: fc.boolean(),
      throwOnLimitExceeded: fc.boolean()
    },
    { requiredKeys: [] }
  )
)

const encodeInput = fc.oneof(
  { arbitrary: fc.string({ unit: 'binary', maxLength: 40 }), weight: 4 },
  fc.string({ unit: fc.constantFrom('a', '😀', '\uD83D', '\uDE00', 'é'), minLength: 1015, maxLength: 1030 }),
  leaf,
  tree.array,
  fc.constantFrom(undefined, null, '', [], ['a', ['b', 'c']], "~*()!'", 'a b+c', '~a*b(c)')
)

describe('utils matches qs 6.17.2', () => {
  it('merge(target, source, options), and with parse results that went over arrayLimit', () => {
    check(
      fc.property(anyValue, anyValue, mergeOptions, (target, source, options) => {
        same([target, source], (impl, [t, s]) => impl.utils.merge(t, s, options && { ...options }))
      })
    )
    check(
      fc.property(repeatedKeys, repeatedKeys, mergeOptions, (a, b, options) => {
        same([], (impl) => {
          const parseOptions = { arrayLimit: 2, ...options, throwOnLimitExceeded: false }
          const t = impl.parse(a, parseOptions)
          const s = impl.parse(b, parseOptions)
          return impl.utils.merge(t, s, options && { ...options })
        })
      })
    )
  })

  it('encode(value, defaultEncoder, charset, kind, format)', () => {
    check(
      fc.property(
        encodeInput,
        fc.constantFrom('utf-8', 'iso-8859-1', undefined),
        fc.constantFrom('key', 'value', undefined),
        fc.constantFrom('RFC1738', 'RFC3986', 'WHATWG', undefined),
        (value, charset, kind, format) => {
          same([value], (impl, [input]) => impl.utils.encode(input, undefined, charset, kind, format))
        }
      )
    )
  })

  it('decode(string, decoder, charset)', () => {
    check(
      fc.property(
        fc.oneof(queryString, fc.string({ unit: 'binary', maxLength: 12 }), plusString),
        fc.constantFrom('utf-8', 'iso-8859-1', undefined),
        (str, charset) => {
          same([str], (impl, [input]) => impl.utils.decode(input, undefined, charset))
        }
      )
    )
  })

  it('compact, combine, arrayToObject, assign and maybeMap', () => {
    check(
      fc.property(
        anyValue,
        anyValue,
        fc.integer({ min: -1, max: 6 }),
        fc.boolean(),
        fc.boolean(),
        (a, b, limit, plain, throws) => {
          same([a], (impl, [input]) => impl.utils.compact(input))
          same([a, b], (impl, [x, y]) => impl.utils.combine(x, y, limit, plain, throws))
          same([a, b], (impl, [x, y]) => impl.utils.combine(x, y))
          // appending to an object that went over arrayLimit
          same([a, b], (impl, [x, y]) => {
            const overflowed = impl.utils.markOverflow(impl.utils.arrayToObject([x, 'v']), 1)
            return impl.utils.combine(overflowed, y, limit, plain, throws)
          })
          same([a], (impl, [input]) => impl.utils.arrayToObject(input, { plainObjects: plain }))
          same([a, b], (impl, [x, y]) => impl.utils.assign(x, y))
          same([a], (impl, [input]) => impl.utils.maybeMap(input, (v) => [summary(v)]))
        }
      )
    )
  })

  it('toCoercible, isBuffer, isPrimitive, isRegExp, isOverflow and setProperty', () => {
    const fakeBuffers = fc.constantFrom(
      { constructor: { isBuffer: () => true } },
      { constructor: { isBuffer: () => 1 } },
      { constructor: { isBuffer: true } },
      { constructor: null },
      { constructor: {} }
    )
    check(
      fc.property(fc.oneof(anyValue, fakeBuffers), key, leaf, (value, k, v) => {
        same([value], (impl, [input]) => {
          // an array that holds itself joins as ''
          if (Array.isArray(input) && input.length > 0) input[0] = input
          return impl.utils.toCoercible(input)
        })
        same([value], (impl, [input]) => [
          impl.utils.isBuffer(input),
          impl.utils.isPrimitive(input),
          impl.utils.isRegExp(input),
          impl.utils.isOverflow(input)
        ])
        same([{}], (impl, [obj]) => {
          impl.utils.setProperty(obj, k, v)
          return obj
        })
        same([{ a: 1 }], (impl, [obj]) => {
          const marked = impl.utils.markOverflow(obj, 3)
          return [marked === obj, impl.utils.isOverflow(obj)]
        })
      })
    )
  })
})

// --- the modules ---------------------------------------------------------------------

describe('the modules are shaped as in 6.17.2', () => {
  function shape(value, seen = new Set()) {
    if (typeof value === 'function') {
      return { name: value.name, length: value.length, own: Object.getOwnPropertyNames(value).sort() }
    }
    if (!value || typeof value !== 'object' || seen.has(value)) {
      return value
    }
    seen.add(value)
    const out = { keys: Object.keys(value) }
    for (const k of out.keys) {
      out[`.${k}`] = shape(value[k], seen)
    }
    return out
  }

  for (const name of MODULES) {
    it(`lib/${name}`, () => {
      assert.deepStrictEqual(shape(fork[name]), shape(reference[name]))
    })
  }

  it('the files load each other', () => {
    assert.strictEqual(fork.index.parse, fork.parse)
    assert.strictEqual(fork.index.stringify, fork.stringify)
    assert.strictEqual(fork.index.formats, fork.formats)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 6.17.2', () => {
    const script = [
      "import { pathToFileURL } from 'node:url'",
      'const out = []',
      'for (const file of process.argv.slice(1)) {',
      '  out.push(Object.keys(await import(pathToFileURL(file).href)))',
      '}',
      'console.log(JSON.stringify(out))'
    ].join('\n')
    const run = (dir) =>
      JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '-e', script, ...files(dir)], { encoding: 'utf8' })
      )
    const ours = run(LIB_QS)
    assert.deepStrictEqual(ours, run(REFERENCE_LIB))
    assert.ok(!ours.flat().includes('__esModule'))
  })
})

// --- where the fork differs ----------------------------------------------------------

// 6.17.2 keeps the arrays that went over arrayLimit in a side-channel, which
// stores a primitive in a module-wide list for the life of the process. So
// `utils.markOverflow('a', 3)` (qs itself only marks objects) makes every
// later parse treat the string 'a' as such an array: `parse('x=a&x=b')`
// then throws "Cannot create property '4' on string 'a'". The fork keeps
// them in a WeakMap, so markOverflow throws a TypeError for a primitive and
// later parses are unaffected. Run in a child process, so this process's
// qs stays as it was.
describe('utils.markOverflow with a primitive', () => {
  it('6.17.2 keeps it for every later parse; the fork throws and keeps nothing', () => {
    const script = [
      'const [dir] = process.argv.slice(1)',
      "const utils = require(dir + '/utils.js')",
      "const qs = require(dir + '/index.js')",
      'const out = {}',
      "try { utils.markOverflow('a', 3); out.mark = 'stored' } catch (e) { out.mark = e.constructor.name }",
      "out.isOverflow = utils.isOverflow('a')",
      "try { out.parse = qs.parse('x=a&x=b') } catch (e) { out.parse = e.constructor.name + ': ' + e.message }",
      'console.log(JSON.stringify(out))'
    ].join('\n')
    const run = (dir) => JSON.parse(execFileSync(process.execPath, ['-e', script, dir], { encoding: 'utf8' }))
    assert.deepStrictEqual(run(REFERENCE_LIB), {
      mark: 'stored',
      isOverflow: true,
      parse: "TypeError: Cannot create property '4' on string 'a'"
    })
    assert.deepStrictEqual(run(LIB_QS), { mark: 'TypeError', isOverflow: false, parse: { x: ['a', 'b'] } })
  })
})
