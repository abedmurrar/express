// The fork must behave exactly as parseurl 1.3.3 does. `reference` is the
// npm package itself, installed as parseurl-1.3.3. From abedmurrar/parseurl's
// test/property.js, on lib/parseurl.
//
// Each case is run twice, once with each module, on objects built afresh
// from the same spec, and observed; the two observations must be equal:
//
//   * Scripts on request-like objects (Proxies that log every operation
//     made on them): parseurl() and parseurl.original() calls, `url` and
//     `originalUrl` changed (to strings of any kind, url.Url objects, other
//     values, getters), the cached `_parsedUrl` and `_parsedOriginalUrl`
//     replaced (by url.Url objects with the same or another `_raw`, objects
//     that only look like one, other values) or deleted, and results tagged
//     with a property. Recorded: each result (its prototype and every own
//     property, deeply) or error (name, code, message), which object it is
//     (a result seen before, a value the script put on the request, or new),
//     every operation on the request, and afterwards its own properties.
//   * Other values as the request: the result or the error.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import url from 'node:url'
import fc from 'fast-check'
import fork from '../../lib/parseurl'
import reference from 'parseurl-1.3.3'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY } from '../property/support'

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property, numRuns) {
  return fc.assert(property, { numRuns: numRuns, seed: SEED })
}

// --- describing values -------------------------------------------------------

// `labels` names the objects a case made (and the results seen so far), so
// that which object a result is, not only what it holds, is compared
function describeValue(value, labels, depth) {
  if (value === null) return 'null'
  if (labels.has(value)) return labels.get(value)
  switch (typeof value) {
    case 'undefined':
      return 'undefined'
    case 'string':
      return 'string:' + JSON.stringify(value)
    case 'number':
      return Object.is(value, -0) ? 'number:-0' : 'number:' + String(value)
    case 'bigint':
    case 'boolean':
    case 'symbol':
      return typeof value + ':' + String(value)
    case 'function':
      return 'function:' + value.name + '/' + value.length
  }
  if (depth > 3) return 'object:deep'
  const proto = Object.getPrototypeOf(value)
  const protoName =
    proto === (url as any).Url.prototype
      ? 'Url'
      : proto === Object.prototype
        ? 'Object'
        : proto === null
          ? 'null'
          : labels.has(proto)
            ? labels.get(proto)
            : 'other'
  const props = Reflect.ownKeys(value).map((key) => {
    const desc = Object.getOwnPropertyDescriptor(value, key)
    return [
      String(key),
      'value' in desc ? describeValue(desc.value, labels, depth + 1) : 'accessor',
      desc.enumerable,
      desc.writable
    ]
  })
  return { proto: protoName, props: props, frozen: Object.isFrozen(value), extensible: Object.isExtensible(value) }
}

function describeError(err) {
  if (!(err instanceof Error)) return { thrown: describeValue(err, new Map(), 0) }
  return { name: err.name, code: err.code, message: err.message, ctor: err.constructor.name }
}

// --- building values from specs ---------------------------------------------

// pieces that the fast path and url.parse() treat differently
const PIECES = [
  '/',
  '//',
  '?',
  '#',
  ' ',
  '\t',
  '\n',
  '\f',
  '\r',
  '\v',
  ' ',
  '﻿',
  ' ',
  '\\',
  '@',
  ':',
  '.',
  '..',
  '%',
  '%2F',
  '%zz',
  '&',
  '=',
  'a',
  'foo',
  'http:',
  'https://',
  'localhost',
  ':8080',
  'user:pass@',
  'javascript:',
  'mailto:',
  '[::1]',
  '"',
  "'",
  '<',
  '>',
  '{',
  '}',
  '|',
  '^',
  '`',
  '\u0000',
  '\ud800',
  '\udfff',
  '😀',
  'é',
  'ÿ'
]

const urlString = fc.oneof(
  { weight: 4, arbitrary: fc.array(fc.constantFrom(...PIECES), { maxLength: 10 }).map((p) => p.join('')) },
  { weight: 2, arbitrary: fc.array(fc.constantFrom(...PIECES), { maxLength: 10 }).map((p) => '/' + p.join('')) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 20 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 20 }).map((s) => '/' + s) },
  { weight: 1, arbitrary: fc.webUrl({ withQueryParameters: true, withFragments: true }) },
  { weight: 1, arbitrary: fc.webPath().map((p) => p || '/') }
)

// url.parse() throws for some strings (Node.js 24 rejects a host such as
// `&\ré&= `), so a url.Url value is made only from a string it parses
function parses(s) {
  try {
    url.parse(s)
    return true
  } catch {
    return false
  }
}

// a value for `url` or `originalUrl`
const valueSpec = fc.oneof(
  { weight: 8, arbitrary: urlString.map((s) => ({ kind: 'string', s })) },
  { weight: 2, arbitrary: urlString.filter(parses).map((s) => ({ kind: 'Url', s })) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      { kind: 'undefined' },
      { kind: 'null' },
      { kind: 'number' },
      { kind: 'boolean' },
      { kind: 'bigint' },
      { kind: 'symbol' },
      { kind: 'object' },
      { kind: 'array' },
      { kind: 'function' },
      { kind: 'inheritsUrl' }
    )
  },
  { weight: 1, arbitrary: urlString.map((s) => ({ kind: 'String', s })) }
)

// a value for `_parsedUrl` or `_parsedOriginalUrl`; `raw` is the `_raw` it
// gets: the request's url at the time (same) or another one
const cacheSpec = fc.oneof(
  fc.constantFrom({ kind: 'undefined' }, { kind: 'null' }, { kind: 'number' }, { kind: 'string' }),
  fc.record({
    kind: fc.constantFrom('Url', 'inheritsUrl', 'plain', 'frozenUrl', 'proxyUrl', 'function'),
    raw: fc.oneof(
      fc.constant({ same: true }),
      valueSpec.map((v) => ({ same: false, value: v }))
    )
  })
)

function makeValue(spec, labels, name) {
  let value
  switch (spec.kind) {
    case 'string':
      return spec.s
    case 'Url':
      value = url.parse(spec.s)
      break
    case 'String':
      // a String object on purpose
      value = new String(spec.s)
      break
    case 'undefined':
      return undefined
    case 'null':
      return null
    case 'number':
      return 42
    case 'boolean':
      return true
    case 'bigint':
      return 10n
    case 'symbol':
      return Symbol.for('url')
    case 'object':
      value = { pathname: '/object' }
      break
    case 'array':
      value = ['/array']
      break
    case 'function':
      value = function urlFunction() {}
      break
    case 'inheritsUrl':
      value = Object.create((url as any).Url.prototype)
      break
  }
  labels.set(value, name)
  return value
}

function makeCache(spec, current, labels, name) {
  let value
  switch (spec.kind) {
    case 'undefined':
      return undefined
    case 'null':
      return null
    case 'number':
      return 7
    case 'string':
      return typeof current === 'string' ? current : '/cached'
  }
  const raw = spec.raw.same ? current : makeValue(spec.raw.value, labels, name + '._raw')
  switch (spec.kind) {
    case 'Url':
      value = Object.assign(new (url as any).Url(), { pathname: '/cached', _raw: raw })
      break
    case 'inheritsUrl':
      value = Object.create((url as any).Url.prototype)
      value._raw = raw
      break
    case 'plain':
      value = { pathname: '/cached', _raw: raw }
      break
    case 'frozenUrl':
      value = Object.freeze(Object.assign(new (url as any).Url(), { pathname: '/cached', _raw: raw }))
      break
    case 'proxyUrl':
      // a Proxy of a url.Url: instanceof sees through it
      value = new Proxy(Object.assign(new (url as any).Url(), { pathname: '/cached', _raw: raw }), {})
      break
    case 'function':
      value = Object.assign(function cachedFunction() {}, { _raw: raw })
      break
  }
  labels.set(value, name)
  return value
}

// --- scripts on request-like objects -----------------------------------------

const TRAPS = ['get', 'set', 'has', 'defineProperty', 'deleteProperty', 'getOwnPropertyDescriptor', 'ownKeys']

const field = fc.option(valueSpec, { nil: null })

const requestSpec = fc.record({
  url: field,
  originalUrl: field,
  // `url` as a getter instead of a data property
  urlGetter: fc.boolean(),
  parsedUrl: fc.option(cacheSpec, { nil: null }),
  parsedOriginalUrl: fc.option(cacheSpec, { nil: null }),
  lock: fc.constantFrom('none', 'none', 'none', 'preventExtensions', 'seal', 'freeze')
})

const step = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom({ op: 'parseurl' }, { op: 'original' }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('setUrl'), value: valueSpec }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('setOriginalUrl'), value: valueSpec }) },
  {
    weight: 1,
    arbitrary: fc.record({
      op: fc.constantFrom('setParsedUrl', 'setParsedOriginalUrl'),
      cache: cacheSpec
    })
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      { op: 'deleteUrl' },
      { op: 'deleteOriginalUrl' },
      { op: 'deleteParsedUrl' },
      { op: 'deleteParsedOriginalUrl' },
      { op: 'tagLast' },
      { op: 'rawLast' }
    )
  }
)

const script = fc.record({ req: requestSpec, steps: fc.array(step, { minLength: 1, maxLength: 12 }) })

function runScript(parseurl, spec) {
  const labels = new Map()
  const log = []
  const target: Record<string, any> = {}
  const r = spec.req

  if (r.url !== null) {
    const value = makeValue(r.url, labels, 'url0')
    if (r.urlGetter) {
      Object.defineProperty(target, 'url', {
        configurable: true,
        enumerable: true,
        get() {
          log.push('getter url')
          return value
        }
      })
    } else {
      target.url = value
    }
  }
  if (r.originalUrl !== null) target.originalUrl = makeValue(r.originalUrl, labels, 'originalUrl0')
  if (r.parsedUrl !== null) target._parsedUrl = makeCache(r.parsedUrl, target.url, labels, 'parsedUrl0')
  if (r.parsedOriginalUrl !== null) {
    target._parsedOriginalUrl = makeCache(r.parsedOriginalUrl, target.originalUrl, labels, 'parsedOriginalUrl0')
  }
  log.length = 0
  if (r.lock === 'preventExtensions') Object.preventExtensions(target)
  if (r.lock === 'seal') Object.seal(target)
  if (r.lock === 'freeze') Object.freeze(target)

  const handler = {}
  for (const trap of TRAPS) {
    handler[trap] = function (t, ...args) {
      const key = trap === 'ownKeys' ? '' : String(args[0])
      log.push(trap + ' ' + key)
      return Reflect[trap](t, ...args)
    }
  }
  const req = new Proxy(target, handler)
  labels.set(target, 'target')
  labels.set(req, 'req')

  const out = []
  let results = 0
  let last
  // without logging: the script's own reads and writes
  const raw = target

  spec.steps.forEach((s, i) => {
    log.length = 0
    let entry
    try {
      switch (s.op) {
        case 'parseurl':
        case 'original': {
          const fn = s.op === 'parseurl' ? parseurl : parseurl.original
          const result = fn(req)
          let described
          if (result !== null && typeof result === 'object' && !labels.has(result)) {
            described = describeValue(result, labels, 0)
            labels.set(result, 'result' + results++)
            described = { new: labels.get(result), value: described }
          } else {
            described = { seen: describeValue(result, labels, 0) }
            // what a result seen before holds now
            if (result !== null && typeof result === 'object') {
              described.value = describeValue(result, new Map([[raw, 'target']]), 0)
            }
          }
          if (result !== null && typeof result === 'object') last = result
          entry = { op: s.op, result: described }
          break
        }
        case 'setUrl':
          raw.url = makeValue(s.value, labels, 'url' + i)
          entry = { op: s.op }
          break
        case 'setOriginalUrl':
          raw.originalUrl = makeValue(s.value, labels, 'originalUrl' + i)
          entry = { op: s.op }
          break
        case 'setParsedUrl':
          raw._parsedUrl = makeCache(s.cache, raw.url, labels, 'parsedUrl' + i)
          entry = { op: s.op }
          break
        case 'setParsedOriginalUrl':
          raw._parsedOriginalUrl = makeCache(s.cache, raw.originalUrl, labels, 'parsedOriginalUrl' + i)
          entry = { op: s.op }
          break
        case 'deleteUrl':
          entry = { op: s.op, deleted: delete raw.url }
          break
        case 'deleteOriginalUrl':
          entry = { op: s.op, deleted: delete raw.originalUrl }
          break
        case 'deleteParsedUrl':
          entry = { op: s.op, deleted: delete raw._parsedUrl }
          break
        case 'deleteParsedOriginalUrl':
          entry = { op: s.op, deleted: delete raw._parsedOriginalUrl }
          break
        case 'tagLast':
          // as 1.3.3's tests do with `_token`: is the next result this one?
          if (last && Object.isExtensible(last)) last._token = i
          entry = { op: s.op }
          break
        case 'rawLast':
          // the last result no longer matches the url it was parsed from
          if (last && Object.isExtensible(last) && !Object.isFrozen(last)) last._raw = 'changed' + i
          entry = { op: s.op }
          break
      }
    } catch (err) {
      entry = { op: s.op, error: describeError(err) }
    }
    entry.log = log.slice()
    out.push(entry)
  })

  out.push({ after: describeValue(raw, new Map([...labels].filter(([k]) => k !== target)), 0) })
  return out
}

describe('property: parseurl() and parseurl.original() as parseurl 1.3.3', function () {
  it('the same results, errors, objects and request operations, for random scripts', function () {
    check(
      fc.property(script, (spec) => {
        assert.deepStrictEqual(runScript(fork, spec), runScript(reference, spec))
      }),
      RUNS
    )
  })

  it('the same for every piece alone, as url and as originalUrl, cached and changed', function () {
    for (const piece of PIECES) {
      for (const s of [piece, '/' + piece, '/a' + piece + 'b', '/a?' + piece, piece + '/a']) {
        const spec = {
          req: {
            url: { kind: 'string', s },
            originalUrl: { kind: 'string', s: s + s },
            urlGetter: false,
            parsedUrl: null,
            parsedOriginalUrl: null,
            lock: 'none'
          },
          steps: [
            { op: 'parseurl' },
            { op: 'parseurl' },
            { op: 'original' },
            { op: 'tagLast' },
            { op: 'original' },
            { op: 'setUrl', value: { kind: 'string', s: s + '?' } },
            { op: 'parseurl' },
            { op: 'setOriginalUrl', value: { kind: 'Url', s } },
            { op: 'original' },
            { op: 'parseurl' }
          ]
        }
        assert.deepStrictEqual(runScript(fork, spec), runScript(reference, spec))
      }
    }
  })

  it('the same when the request is not an object', function () {
    for (const value of [undefined, null, 0, 1, '', '/str', true, 10n, Symbol.for('req'), () => {}, [], ['/a']]) {
      for (const lib of ['parseurl', 'original']) {
        const outcome = (parseurl) => {
          const fn = lib === 'parseurl' ? parseurl : parseurl.original
          try {
            return { result: describeValue(fn(value), new Map(), 0) }
          } catch (err) {
            return { error: describeError(err) }
          }
        }
        assert.deepStrictEqual(outcome(fork), outcome(reference))
      }
    }
  })
})

describe('property: the export object, as parseurl 1.3.3', function () {
  it('the same own properties, names and lengths', function () {
    const shape = (lib) => ({
      type: typeof lib,
      keys: Reflect.ownKeys(lib),
      name: lib.name,
      length: lib.length,
      original: [typeof lib.original, lib.original.name, lib.original.length, Reflect.ownKeys(lib.original)],
      descriptors: Reflect.ownKeys(lib).map((key) => {
        const { value, ...rest } = Object.getOwnPropertyDescriptor(lib, key)
        return [key, typeof value, rest]
      })
    })
    assert.deepStrictEqual(shape(fork), shape(reference))
  })
})

describe('property: what `import` sees, as parseurl 1.3.3', function () {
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
        ['--input-type=module', '-e', script, require.resolve('../../lib/parseurl'), require.resolve('parseurl-1.3.3')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
