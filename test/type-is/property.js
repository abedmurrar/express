'use strict'

// The fork must give exactly what type-is 2.1.0 gives, for every input: the
// same result, or the same error, after the same property reads (of the
// request, its headers and the list of types, in the same order).
// `reference` is the npm package itself, installed as type-is-2.1.0. In
// Express, ours parses with the vendored content-type (lib/content-type) and
// the reference with the npm content-type 2.1.0, so this also checks that
// the two give type-is the same answers. From abedmurrar/type-is's
// test/property.js, with Express's shared property settings (PROPERTY_RUNS,
// PROPERTY_SEED).

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const util = require('node:util')
const fc = require('fast-check')
// npm's mime-types 3.0.2; Express uses its copy, lib/mime-types
const mimeTypes = require('mime-types-3.0.2')
const typeis = require('../../lib/type-is')
const reference = require('type-is-2.1.0')

const { check } = require('../property/support')

// Inputs are specs, built afresh for each module: plain values are used as
// they are; objects and arrays become Proxies that log every property read,
// and throw on the one named `throwOn`.
const obj = (entries, throwOn = null) => ({ $obj: entries, throwOn })
const arr = (items, throwOn = null) => ({ $arr: items, throwOn })
const str = (s) => ({ $str: s })
const FN = { $fn: true }

function build(spec, log, name) {
  if (spec === null || typeof spec !== 'object') return spec
  if (spec.$fn) return function () {}
  if ('$str' in spec) return new String(spec.$str)
  const target = spec.$arr ? [] : {}
  const entries = spec.$arr ? spec.$arr.map((s, i) => [String(i), s]) : spec.$obj
  for (const [key, s] of entries) target[key] = build(s, log, key)
  return new Proxy(target, {
    get(t, key, receiver) {
      const read = name + '.' + String(key)
      log.push(read)
      if (key === spec.throwOn) throw new Error('read ' + read)
      return Reflect.get(t, key, receiver)
    }
  })
}

// what the call returns, or the error it throws, and what it read
function outcome(m, fn, specs) {
  const log = []
  const args = specs.map((s, i) => build(s, log, 'arg' + i))
  const f = fn === 'typeis' ? m : m[fn]
  try {
    const result = f(...args)
    return { result: typeof result + ' ' + util.inspect(result), log }
  } catch (err) {
    return { result: 'throws ' + err.constructor.name + ': ' + err.message, log }
  }
}

// One difference on purpose: when neither header says there is a body, the
// fork's hasBody reads `httpVersionMajor` last, for HTTP/2 (jshttp/type-is#36;
// test/type-is/test.js). These inputs are never HTTP/2, so the result is the
// same and that read is the only extra one.
function same(fn, specs) {
  const ours = outcome(typeis, fn, specs)
  ours.log = ours.log.filter((read) => read !== 'arg0.httpVersionMajor')
  assert.deepStrictEqual(ours, outcome(reference, fn, specs))
}

// media types: names media-typer accepts and ones it rejects (token
// characters it does not allow, a missing or extra '/', names over 127
// characters), wildcards, +suffixes, odd casing and characters that change
// when lower-cased (U+0130, U+212A)
const tokenChar = fc.constantFrom(..."abcjsxyzAZ09!#$&^_.+-%'*`|~".split(''))
const token = fc.string({ unit: tokenChar, minLength: 1, maxLength: 8 })
const typeName = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('text', 'application', 'image', 'multipart', 'TEXT', 'Application', '*') },
  { weight: 2, arbitrary: token },
  { weight: 1, arbitrary: fc.constantFrom('a'.repeat(127), 'a'.repeat(128), '', 'İmage', 'İ') }
)
const subtypeName = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      'html',
      'HTML',
      'json',
      'vnd+json',
      'vnd.api+json',
      'x-www-form-urlencoded',
      'form-data',
      'png',
      'svg+xml',
      'html+xml',
      'plain',
      '*',
      '*+json',
      '+json',
      'json+',
      'Kml'
    )
  },
  { weight: 2, arbitrary: token },
  { weight: 1, arbitrary: fc.constantFrom('a'.repeat(126), 'a'.repeat(127), 'a'.repeat(128), '') }
)
const special = fc.constantFrom(
  ' ',
  '\t',
  ';',
  ',',
  '/',
  '"',
  '=',
  '(',
  '@',
  '\u0000',
  '\u007f',
  'é',
  'İ',
  'K',
  '\ud83d'
)
const junk = fc.string({ unit: fc.oneof(tokenChar, special), maxLength: 12 })
const ows = fc.constantFrom('', ' ', '\t', '  ')
const mediaType = fc.oneof(
  { weight: 8, arbitrary: fc.tuple(typeName, subtypeName).map(([t, s]) => t + '/' + s) },
  { weight: 1, arbitrary: fc.tuple(typeName, subtypeName, subtypeName).map(([t, s, u]) => t + '/' + s + '/' + u) },
  { weight: 1, arbitrary: typeName },
  { weight: 1, arbitrary: junk }
)
const params = fc
  .array(fc.tuple(fc.constantFrom(';', '; ', ' ;', ',', ', '), junk), { maxLength: 3 })
  .map((ps) => ps.map(([sep, p]) => sep + p).join(''))
const headerString = fc.tuple(ows, mediaType, ows, params).map((parts) => parts.join(''))

// every media type mime-types knows, in random case
const knownType = fc.constantFrom(...new Set(Object.values(mimeTypes.types)))
const oddCase = (arb) =>
  fc
    .tuple(arb, fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }))
    .map(([s, flips]) => [...s].map((c, i) => (flips[i % 8] ? c.toUpperCase() : c)).join(''))
const realHeader = fc
  .tuple(ows, fc.oneof({ weight: 3, arbitrary: knownType }, { weight: 1, arbitrary: oddCase(knownType) }), ows, params)
  .map((parts) => parts.join(''))

// values that are not strings (Symbol.for, so both modules get the same one)
const odd = fc.constantFrom(undefined, null, '', 0, 5, NaN, true, false, 1n, Symbol.for('type-is'), FN)
// now and then, a read that throws
const rarely = (...keys) =>
  fc.oneof({ weight: 15, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: fc.constantFrom(...keys) })
const throwKey = rarely('headers', 'content-type', '0', 'length')

// a Content-Type header, or what else a caller could pass as one
const headerValue = fc.oneof(
  { weight: 8, arbitrary: realHeader },
  { weight: 8, arbitrary: headerString },
  { weight: 1, arbitrary: odd },
  { weight: 1, arbitrary: headerString.map(str) },
  { weight: 1, arbitrary: headerString.map((h) => arr([h])) },
  {
    weight: 1,
    arbitrary: fc.tuple(headerString, throwKey).map(([h, t]) => obj([['headers', obj([['content-type', h]], t)]], t))
  }
)

// what goes in a list of types: extensions (every one mime-types knows, and
// ones it does not), the shortcuts, wildcards and +suffixes, media types,
// junk, and values that are not strings
const extension = fc.constantFrom(...Object.keys(mimeTypes.types))
const typeString = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      'json',
      'html',
      'png',
      '.png',
      'jpeg',
      '.jpeg',
      'urlencoded',
      'multipart',
      'Multipart',
      'urlencoded ',
      'bogus',
      'JSON',
      '.JSON',
      'a.json',
      'json/',
      '',
      '*',
      '+',
      '+json',
      '+xml',
      '+JSON',
      '*/*',
      'text/*',
      '*/html',
      '*/*+json',
      '*/*+xml',
      'application/*+json',
      '*+json',
      'image/*',
      'multipart/*',
      'text/html/',
      'something/bogus*'
    )
  },
  { weight: 2, arbitrary: extension },
  { weight: 4, arbitrary: mediaType },
  { weight: 1, arbitrary: fc.tuple(fc.constantFrom('', '+', '.', '*/', '*/*+', '*/x+'), token).map(([a, b]) => a + b) },
  { weight: 1, arbitrary: junk }
)
const typeEntry = fc.oneof(
  { weight: 12, arbitrary: typeString },
  { weight: 1, arbitrary: odd },
  { weight: 1, arbitrary: typeString.map(str) },
  { weight: 1, arbitrary: typeString.map((t) => arr([t])) },
  { weight: 1, arbitrary: fc.constant(obj([['length', 1]])) }
)
const typeList = fc
  .tuple(fc.array(typeEntry, { maxLength: 5 }), rarely('length', '0', '1', '2'))
  .map(([items, t]) => arr(items, t))

// what follows the request or the media type: nothing, a list, the types
// spread out, a list and more, or a falsy value and more
const typeArgs = fc.oneof(
  fc.constant([]),
  typeList.map((l) => [l]),
  fc.array(typeEntry, { minLength: 1, maxLength: 4 }),
  fc.tuple(typeList, fc.array(typeEntry, { minLength: 1, maxLength: 2 })).map(([l, more]) => [l, ...more]),
  fc.tuple(odd, fc.array(typeEntry, { maxLength: 2 })).map(([o, more]) => [o, ...more])
)

// requests: headers with and without a body (Transfer-Encoding, and
// Content-Length values that are numbers only to isNaN, or not at all),
// and values that are not requests
const transferEncoding = fc.constantFrom('chunked', 'gzip, chunked', 'identity', '', undefined, null, 0)
const contentLength = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.constantFrom('0', '1', '12', ' 12 ', '', ' ', 'bogus', '0x10', '1e3', '-1', 'Infinity', 'NaN', '1.5')
  },
  { weight: 1, arbitrary: odd },
  { weight: 1, arbitrary: fc.constantFrom(arr([]), arr(['3']), arr(['1', '2']), obj([])) }
)
const headers = fc
  .tuple(
    fc.record(
      { 'content-type': headerValue, 'transfer-encoding': transferEncoding, 'content-length': contentLength },
      { requiredKeys: [] }
    ),
    rarely('content-type', 'transfer-encoding', 'content-length')
  )
  .map(([h, t]) => obj(Object.entries(h), t))
const request = fc.oneof(
  { weight: 12, arbitrary: fc.tuple(headers, throwKey).map(([h, t]) => obj([['headers', h]], t)) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      undefined,
      null,
      'text/html',
      0,
      obj([]),
      obj([['headers', null]]),
      obj([['headers', undefined]]),
      obj([['headers', 'text/html']])
    )
  }
)

// types that match, or nearly match, a header's media type: itself in
// other cases, a wildcard for either half, its +suffix, its extensions, and
// near misses; with random types before or after them, as a list or spread
function related(header) {
  const t = reference.is(header)
  if (!t) return ['*/*', 'json', 'text/*']
  const [type, sub] = t.split('/')
  const out = [t, t.toUpperCase(), type + '/*', '*/' + sub, '*/*', t + 'x', type + '/*/', 'x' + t]
  const plus = sub.lastIndexOf('+')
  if (plus !== -1) {
    const suffix = sub.slice(plus)
    out.push(suffix, '*/*' + suffix, type + '/*' + suffix, '*/x' + suffix, suffix + 'x', suffix.slice(1))
  }
  for (const ext of mimeTypes.extensions[t] || []) out.push(ext, '.' + ext, ext.toUpperCase())
  return out
}
const relatedArgs = (header) =>
  fc
    .tuple(fc.shuffledSubarray(related(header)), fc.array(typeEntry, { maxLength: 2 }), fc.boolean(), fc.boolean())
    .map(([rel, extra, first, spread]) => {
      const types = first ? [...extra, ...rel] : [...rel, ...extra]
      return spread ? types : [arr(types)]
    })
const body = fc.constantFrom(
  [['transfer-encoding', 'chunked']],
  [['content-length', '12']],
  [['content-length', '0']],
  [['content-length', 'bogus']],
  []
)

// match()'s arguments: what normalize() returns, media types, junk, and
// values that are not strings
const matchArg = fc.oneof(
  { weight: 2, arbitrary: fc.constant(false) },
  { weight: 4, arbitrary: typeString.map((t) => reference.normalize(t)) },
  { weight: 4, arbitrary: mediaType },
  { weight: 1, arbitrary: odd },
  { weight: 1, arbitrary: mediaType.map(str) }
)

describe('property: the same result as type-is 2.1.0', function () {
  it('typeis(req, ...): random requests and types', function () {
    check(fc.property(request, typeArgs, (req, args) => same('typeis', [req, ...args])))
  })

  it('typeis(req, ...): types related to the Content-Type', function () {
    check(
      fc.property(
        fc.oneof(realHeader, headerString).chain((h) => fc.tuple(fc.constant(h), body, relatedArgs(h))),
        ([h, b, args]) => same('typeis', [obj([['headers', obj([['content-type', h], ...b])]]), ...args])
      )
    )
  })

  it('typeis.is(value, ...): types related to the media type', function () {
    check(
      fc.property(
        fc.oneof(realHeader, headerString).chain((h) => fc.tuple(fc.constant(h), relatedArgs(h))),
        ([h, args]) => same('is', [h, ...args])
      )
    )
  })

  it('typeis.is(value, ...): random media types and types', function () {
    check(fc.property(headerValue, typeArgs, (value, args) => same('is', [value, ...args])))
  })

  it('typeis.is(req, ...): requests passed to is()', function () {
    check(fc.property(request, typeArgs, (req, args) => same('is', [req, ...args])))
  })

  it('typeis.is(value, ...): any string', function () {
    check(
      fc.property(fc.string({ unit: 'binary', maxLength: 30 }), typeArgs, (value, args) => same('is', [value, ...args]))
    )
  })

  it('typeis.hasBody(req)', function () {
    check(fc.property(request, (req) => same('hasBody', [req])))
  })

  it('typeis.normalize(type)', function () {
    check(fc.property(typeEntry, (type) => same('normalize', [type])))
    check(fc.property(fc.string({ unit: 'binary', maxLength: 12 }), (type) => same('normalize', [type])))
  })

  it('typeis.match(expected, actual)', function () {
    check(fc.property(matchArg, matchArg, (expected, actual) => same('match', [expected, actual])))
    // as is() calls it: a normalized type against a valid media type
    check(
      fc.property(typeString, headerString, (type, header) => {
        same('match', [reference.normalize(type), reference.is(header) || 'text/html'])
      })
    )
    // and against types related to the media type
    check(
      fc.property(
        realHeader.chain((h) => fc.tuple(fc.constant(h), fc.constantFrom(...related(h)))),
        ([header, type]) => same('match', [reference.normalize(type), reference.is(header) || 'text/html'])
      )
    )
  })

  it('fixed cases', function () {
    const req = (h, t) => obj([['headers', obj(Object.entries(h), t)]])
    const cases = [
      ['typeis', [req({ 'content-type': 'text/html', 'transfer-encoding': 'chunked' }), arr(['html'])]],
      ['typeis', [req({ 'content-type': 'text/html', 'content-length': '' }), 'html']],
      ['typeis', [req({ 'content-type': 'text/html', 'content-length': ' 0x10 ' }), 'html', 'json']],
      ['typeis', [req({ 'content-type': 'text/html', 'content-length': Symbol.for('type-is') }), 'html']],
      ['typeis', [req({ 'content-type': 'text/html', 'content-length': 1n }), 'html']],
      ['typeis', [req({ 'content-type': 'text/html', 'transfer-encoding': null }), arr(['*/*'])]],
      ['typeis', [req({ 'content-type': arr(['text/html']), 'transfer-encoding': '' }), arr(['html'])]],
      ['typeis', [req({ 'content-type': 5, 'transfer-encoding': '' }), arr(['html'])]],
      ['typeis', [req({ 'content-type': FN, 'transfer-encoding': '' })]],
      ['typeis', [req({ 'content-type': 'text/html', 'transfer-encoding': '' }), undefined, 'html']],
      ['typeis', [req({ 'content-type': 'text/html', 'transfer-encoding': '' }), arr([]), 'html']],
      ['typeis', [req({ 'content-type': 'text/html', 'transfer-encoding': '' }, 'content-type'), 'html']],
      ['typeis', [obj([['headers', null]])]],
      ['typeis', [null]],
      ['is', ['TEXT/İ', 'text/*']],
      ['is', ['text/html', '']],
      ['is', ['text/html', 0, 'html']],
      ['is', ['text/html', str('html')]],
      ['is', ['text/html', obj([['length', 2]])]],
      ['is', ['text/html', arr(['html', 'json'], '1')]],
      ['is', ['application/vnd+json', '+json', 'json']],
      ['is', ['application/json', '*/*+json']],
      ['is', ['application/x+json', '*/x+json']],
      ['is', ['application/+json', '*/*+json']],
      ['is', ['a/' + 'b'.repeat(127), '*/*']],
      ['is', [str('text/html'), 'html']],
      ['is', [Symbol.for('type-is'), 'html']],
      ['is', [1n]],
      ['is', [arr(['text/html'])]],
      ['hasBody', [obj([['headers', obj([['content-length', arr(['1', '2'])]])]])]],
      ['hasBody', [obj([['headers', obj([['content-length', obj([])]])]])]],
      ['hasBody', [undefined]],
      ['normalize', [str('json')]],
      ['normalize', ['+']],
      ['normalize', ['.']],
      ['normalize', ['constructor']],
      ['normalize', ['__proto__']],
      ['match', ['*/*+json', 'text']],
      ['match', ['*/*+json', 'application/+json']],
      ['match', ['*/*+json', 'application/json']],
      ['match', ['*/+json', 'a/b+json']],
      ['match', ['*/*+', 'a/b+']],
      ['match', ['text/*', null]],
      ['match', [null, 'text/html']],
      ['match', [5, 'text/html']],
      ['match', [true, 5]],
      ['match', ['text/html', str('text/html')]]
    ]
    for (const [fn, specs] of cases) {
      same(fn, specs)
    }
  })

  it('the same exports object', async function () {
    const describeValue = (v) => {
      if (typeof v === 'function') return 'function ' + v.name + '/' + v.length
      if (v !== null && typeof v === 'object') return { keys: Reflect.ownKeys(v), proto: Object.getPrototypeOf(v) }
      return v
    }
    const describeExports = (m) => ({
      type: typeof m,
      keys: Reflect.ownKeys(m),
      descriptors: Object.entries(Object.getOwnPropertyDescriptors(m)).map(([k, d]) => [
        k,
        describeValue(d.value),
        d.writable,
        d.enumerable,
        d.configurable
      ]),
      proto: Object.getPrototypeOf(m) === Function.prototype
    })
    assert.deepStrictEqual(describeExports(typeis), describeExports(reference))

    // what `import` sees: the same names (no `__esModule` among them).
    // Node's own import, in a child process: Vitest's import of a file it
    // transforms adds `default` to the keys
    const script = [
      "import { createRequire } from 'node:module'",
      "import { pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      "const path = require.resolve('./lib/type-is')",
      'const ours = await import(pathToFileURL(path).href)',
      "const theirs = await import(pathToFileURL(require.resolve('type-is-2.1.0')).href)",
      'console.log(JSON.stringify({',
      '  ours: Object.keys(ours),',
      '  theirs: Object.keys(theirs),',
      '  default: ours.default === require(path),',
      '  is: ours.is === require(path).is',
      '}))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: path.join(__dirname, '..', '..'),
        encoding: 'utf8'
      })
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.default, true)
    assert.strictEqual(out.is, true)
  })
})
