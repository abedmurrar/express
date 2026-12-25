// The fork must behave exactly as negotiator 1.1.0 does. `reference` is the
// npm package itself, Express's dev dependency `negotiator` (1.1.0). From
// abedmurrar/negotiator's test/property.js, with Express's shared property
// settings (PROPERTY_RUNS, PROPERTY_SEED). Here ours parses with the vendored
// content-type (lib/content-type) and the reference with the npm
// content-type 2.1.0, so this also checks that the two give negotiator the
// same answers.
//
// Each case builds the same request for both, calls every method (and the
// lib/ functions directly) the same way, and compares the result or the
// error thrown (its class and message), and every property read from the
// request, its headers, the provided lists and the options (Proxies that
// log each get, in order).
//
// The fork remembers each parsed Accept* header (at most 100 per header
// kind); 1.1.0 parses it on every call. So the headers repeat across calls
// and cases, callers change the arrays they get back, and more than 100
// distinct headers go through each kind, emptying the fork's maps; the
// answers must stay those of 1.1.0.
//
// Headers are built from media types, charsets, codings and language tags
// (valid, wildcard, mixed case, malformed), parameters (every kind of `q`,
// quoted values with commas and semicolons, broken ones), separators and
// whitespace, plus random strings and values that aren't strings.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fc from 'fast-check'
import fork from '../../lib/negotiator'
import reference from 'negotiator'

import { check, timeout, PROPERTY } from '../property/support'

const LIBS = ['accept', 'charset', 'encoding', 'language', 'mediaType']
const forkLib = Object.fromEntries(LIBS.map((n) => [n, require('../../lib/negotiator/lib/' + n)]))
const referenceLib = Object.fromEntries(LIBS.map((n) => [n, require('negotiator/lib/' + n)]))

const HEADERS = ['accept', 'accept-charset', 'accept-encoding', 'accept-language']

const METHODS = [
  'charset',
  'charsets',
  'encoding',
  'encodings',
  'language',
  'languages',
  'mediaType',
  'mediaTypes',
  'preferredCharset',
  'preferredCharsets',
  'preferredEncoding',
  'preferredEncodings',
  'preferredLanguage',
  'preferredLanguages',
  'preferredMediaType',
  'preferredMediaTypes'
]

// --- comparing ---------------------------------------------------------------

function outcome(fn) {
  try {
    return { value: fn() }
  } catch (err) {
    return { error: [err.constructor.name, err.message] }
  }
}

// a Proxy that logs every property read from `target` into `log`
function logged(target, name, log) {
  if (target === null || typeof target !== 'object') return target
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(name + '.' + String(key))
      return Reflect.get(t, key, receiver)
    }
  })
}

// copies a case's inputs for one module, with fresh arrays and Proxies, so
// that neither module sees what the other did to them
function inputs(spec, log) {
  const headers = {}
  for (const [k, v] of Object.entries(spec.headers)) {
    headers[k] = Array.isArray(v) ? v.slice() : v
  }
  const request = logged({ headers: logged(headers, 'headers', log) }, 'request', log)
  const list = (l, name) => (Array.isArray(l) ? logged(l.slice(), name, log) : l)
  let options = spec.options
  if (options && typeof options === 'object') {
    options = logged({ ...options, preferred: list(options.preferred, 'preferred') }, 'options', log)
  }
  return { request, provided: list(spec.provided, 'provided'), options }
}

// runs `fn(module, inputs)` for each module and compares the outcomes and
// the reads; returns the fork's outcome
function same(spec, fn, label?) {
  const ourLog = []
  const theirLog = []
  const ours = outcome(() => fn(fork, inputs(spec, ourLog), forkLib))
  const theirs = outcome(() => fn(reference, inputs(spec, theirLog), referenceLib))
  assert.deepStrictEqual({ ...ours, log: ourLog }, { ...theirs, log: theirLog }, label)
  return ours
}

// every method, called the ways 1.1.0 allows; each result is then changed in
// place, as a caller may, before the next call
function allMethods(spec) {
  for (const method of METHODS) {
    for (const make of ['new', 'call']) {
      const args = (i) => (method.includes('ncoding') ? [i.provided, i.options] : [i.provided])
      const result = same(
        spec,
        (M, i) => {
          const n = make === 'new' ? new M(i.request) : M(i.request)
          return n[method](...args(i))
        },
        method + ' ' + JSON.stringify(spec)
      )
      if (Array.isArray(result.value)) {
        result.value.reverse()
        result.value.push('changed')
      }
    }
    same(spec, (M, i) => new M(i.request)[method](), method + '() ' + JSON.stringify(spec))
  }
}

// the lib/ functions, as `require('negotiator/lib/charset')` and the rest
// give them
function allLibs(spec) {
  const pairs = [
    ['charset', 'accept-charset'],
    ['encoding', 'accept-encoding'],
    ['language', 'accept-language'],
    ['mediaType', 'accept']
  ]
  for (const [lib, header] of pairs) {
    const value = spec.headers[header]
    same(
      spec,
      (_M, i, libs) =>
        lib === 'encoding'
          ? libs[lib](value, i.provided, i.options && i.options.preferred)
          : libs[lib](value, i.provided),
      lib + ' ' + JSON.stringify(spec)
    )
  }
  if (typeof spec.headers.accept === 'string') {
    same(spec, (_M, _i, libs) => acceptShape(libs.accept(spec.headers.accept)), 'accept ' + JSON.stringify(spec))
  }
}

// Express only: ours parses with the vendored content-type and the reference
// with the npm one. Each gives every `parameters` object its own module's
// empty, null-prototype prototype, so the two never compare equal as they
// are; the lists are compared by their keys, values and that prototype's
// shape instead.
function acceptShape(list) {
  return list.map((p) => {
    const proto = Object.getPrototypeOf(p.parameters)
    return {
      keys: Reflect.ownKeys(p),
      type: p.type,
      index: p.index,
      parameters: Object.entries(p.parameters),
      parameterKeys: Reflect.ownKeys(p.parameters),
      proto: proto === null ? null : { keys: Reflect.ownKeys(proto), proto: Object.getPrototypeOf(proto) }
    }
  })
}

// --- inputs ------------------------------------------------------------------

const token = fc.constantFrom(
  // media types
  'text/html',
  'TEXT/HTML',
  'text/HTML',
  'text/*',
  'TEXT/*',
  '*/*',
  '*/html',
  'application/json',
  'application/JSON',
  'application/*',
  'application/vnd.api+json',
  'image/png',
  'text/plain',
  'text/',
  '/html',
  'text/html/x',
  'text /html',
  // charsets, codings, languages
  '*',
  'utf-8',
  'UTF-8',
  'iso-8859-1',
  'ISO-8859-1',
  'gzip',
  'GZIP',
  'br',
  'deflate',
  'identity',
  'IDENTITY',
  'compress',
  'en',
  'EN',
  'en-US',
  'en-us',
  'en-GB',
  'fr',
  'fr-CA',
  'zh-Hant-TW',
  'zh',
  'x-',
  '-',
  'a-b-c',
  // malformed
  '',
  'boom',
  '@',
  '"',
  '\u00e9',
  'text/h\u00e9'
)

const param = fc.constantFrom(
  'q=0',
  'q=0.0',
  'q=0.000',
  'q=0.001',
  'q=.5',
  'q=0.5',
  'q=0.8',
  'q=1',
  'q=1.0',
  'q=2',
  'q=-1',
  'q=abc',
  'q=',
  'q=1e-3',
  'q=Infinity',
  'q=NaN',
  'q="0.5"',
  'Q=0.5',
  'q=0.5;q=0.2',
  'level=1',
  'level="1"',
  'LEVEL=1',
  'level=2',
  'charset=utf-8',
  'charset=UTF-8',
  'charset=*',
  'a=*',
  'foo="a,b"',
  'foo="a;b"',
  'foo="a\\"b"',
  'foo="unterminated',
  'foo=',
  '=bar',
  'foo',
  ''
)

const separator = fc.constantFrom(',', ', ', ' ,', ' , ', ',,', ',\t', '\t,', ', ,')
const space = fc.constantFrom('', '', ' ', '\t', '  ')

const item = fc
  .tuple(space, token, fc.array(fc.tuple(fc.constantFrom(';', '; ', ' ;', ';\t'), param), { maxLength: 3 }), space)
  .map(([before, t, params, after]) => before + t + params.map(([s, p]) => s + p).join('') + after)

const builtHeader = fc
  .tuple(fc.array(item, { minLength: 1, maxLength: 6 }), fc.array(separator, { minLength: 6, maxLength: 6 }))
  .map(([items, seps]) => items.map((it, i) => (i === 0 ? it : seps[i] + it)).join(''))

const header = fc.oneof(
  { weight: 12, arbitrary: builtHeader },
  { weight: 2, arbitrary: fc.string({ maxLength: 20 }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(undefined, '', ' ', ',', ';', 5, 0, true, null, ['text/html'], { length: 2 })
  }
)

const providedValue = fc.oneof(
  { weight: 20, arbitrary: item },
  { weight: 1, arbitrary: fc.constantFrom(5, null, undefined) }
)
const provided = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 4, arbitrary: fc.array(providedValue, { maxLength: 6 }) }
)

const options = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.constant({}),
  fc.record({ preferred: fc.option(fc.array(token, { maxLength: 4 }), { nil: undefined }) })
)

const spec = fc
  .record({
    accept: header,
    'accept-charset': header,
    'accept-encoding': header,
    'accept-language': header,
    absent: fc.subarray(HEADERS),
    provided,
    options
  })
  .map((r) => {
    const headers = {}
    for (const h of HEADERS) {
      if (!r.absent.includes(h)) headers[h] = r[h]
    }
    return { headers, provided: r.provided, options: r.options }
  })

// Headers of one kind made of a few values of that kind only, with the same
// values provided (and preferred, for encodings), so that equal qualities,
// matches on different ranges, case differences and the `preferred` order
// meet often
const KINDS = {
  accept: {
    methods: ['mediaType', 'mediaTypes', 'preferredMediaTypes'],
    value: fc
      .tuple(
        fc.constantFrom('text/html', 'TEXT/HTML', 'text/*', '*/*', 'application/json', 'text/plain'),
        fc.constantFrom(
          '',
          '',
          '',
          '',
          ';level=1',
          ';LEVEL=1',
          ';level=2',
          ';charset=utf-8',
          ';charset=UTF-8',
          ';foo=*'
        )
      )
      .map(([t, p]) => t + p)
  },
  'accept-charset': {
    methods: ['charset', 'charsets', 'preferredCharsets'],
    value: fc.constantFrom('utf-8', 'UTF-8', 'iso-8859-1', 'ISO-8859-1', 'utf-16', '*')
  },
  'accept-encoding': {
    methods: ['encoding', 'encodings', 'preferredEncodings'],
    value: fc.constantFrom('gzip', 'GZIP', 'br', 'deflate', 'identity', 'IDENTITY', 'zstd', '*')
  },
  'accept-language': {
    methods: ['language', 'languages', 'preferredLanguages'],
    value: fc.constantFrom('en', 'EN', 'en-US', 'en-us', 'en-GB', 'fr', 'fr-CA', 'zh-Hant', 'zh-Hant-TW', '*')
  }
}
const quality = fc.constantFrom('', '', ';q=0', ';q=0.5', ';q=0.5', ';q=1', ';q=0.8')
// one case of each kind per run. Each takes its values from a pool of one to
// three, so the same range often comes twice in a header
const kindSpec = (kind) =>
  fc.array(KINDS[kind].value, { minLength: 1, maxLength: 3 }).chain((pool) => {
    const value = fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...pool) }, KINDS[kind].value)
    return fc
      .record({
        header: fc.array(fc.tuple(value, quality), { maxLength: 6 }).map((l) => l.map((v) => v.join('')).join(', ')),
        provided: fc.option(fc.array(value, { maxLength: 5 }), { nil: undefined }),
        preferred: fc.option(fc.array(value, { maxLength: 4 }), { nil: undefined })
      })
      .map((r) => ({ headers: { [kind]: r.header }, provided: r.provided, options: { preferred: r.preferred } }))
  })
const focused = fc.record(Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, kindSpec(kind)])))

// --- tests -------------------------------------------------------------------

describe('property: Negotiator gives what negotiator 1.1.0 gives', function () {
  this.timeout(timeout(PROPERTY.numRuns, 40))

  it('answers as 1.1.0 does, with the same reads', () => {
    check(
      fc.property(spec, (s) => {
        allMethods(s)
      })
    )
  })

  it('orders the values of one kind as 1.1.0 does', () => {
    check(
      fc.property(focused, (specs) => {
        for (const [kind, s] of Object.entries(specs)) {
          // the header as it is, then in other cases, then as it is again
          const header = s.headers[kind]
          for (const h of [header, header.toLowerCase(), header.toUpperCase(), header]) {
            const t = { ...s, headers: { [kind]: h } }
            for (const method of KINDS[kind].methods) {
              same(t, (M, i) => new M(i.request)[method](i.provided, i.options), method + ' ' + JSON.stringify(t))
              same(t, (M, i) => new M(i.request)[method](undefined, i.options), method + ' ' + JSON.stringify(t))
            }
          }
        }
      })
    )
  })

  it('ranks language tags that match by prefix, either way round, as 1.1.0 does', () => {
    // A provided tag can match a header tag in full (`en-US`, `en-US`), by
    // the header tag's prefix (`fr` for `fr-CA`) or by its own prefix
    // (`en-US` for `en`), and each way ranks differently at equal quality.
    // The pools above rarely hold two families matched different ways, so
    // swapping the last two ranks passed every other test (with
    // `en, fr-CA` and `['en-US', 'fr']`, 1.1.0 gives `['fr', 'en-US']`).
    const tag = fc
      .tuple(fc.constantFrom('en', 'fr', 'zh', 'EN'), fc.constantFrom('', '', '-US', '-CA', '-Hant', '-us'))
      .map(([base, region]) => base + region)
    check(
      fc.property(
        fc.array(fc.tuple(tag, fc.constantFrom('', '', '', ';q=0.5', ';q=0.8', ';q=0')), {
          minLength: 1,
          maxLength: 4
        }),
        fc.array(tag, { minLength: 1, maxLength: 5 }),
        (entries, provided) => {
          const t = {
            headers: { 'accept-language': entries.map((e) => e.join('')).join(', ') },
            provided: provided,
            options: {}
          }
          for (const method of KINDS['accept-language'].methods) {
            same(t, (M, i) => new M(i.request)[method](i.provided, i.options), method + ' ' + JSON.stringify(t))
          }
        }
      )
    )
    const pinned = { headers: { 'accept-language': 'en, fr-CA' }, provided: ['en-US', 'fr'], options: {} }
    same(pinned, (M, i) => new M(i.request).languages(i.provided), 'languages ' + JSON.stringify(pinned))
  })

  it('answers as 1.1.0 does when the same headers come again', () => {
    // a few headers, each used many times, between distinct ones
    check(
      fc.property(
        fc.array(spec, { minLength: 2, maxLength: 4 }),
        fc.array(fc.nat(), { maxLength: 12 }),
        (pool, picks) => {
          for (const p of picks) {
            allMethods(pool[p % pool.length])
          }
        }
      )
    )
  })

  it('answers as 1.1.0 does across more distinct headers than the fork keeps', () => {
    const common = {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-charset': 'utf-8, iso-8859-1;q=0.5',
      'accept-encoding': 'gzip, deflate, br',
      'accept-language': 'en-US,en;q=0.9'
    }
    const provided = ['text/html', 'application/json', 'utf-8', 'gzip', 'br', 'identity', 'en', 'fr']
    for (let i = 0; i < 250; i++) {
      const headers = {
        accept: 'application/x-t' + i + ', text/*;q=0.' + (i % 10),
        'accept-charset': 'x-c' + i + ';q=0.' + (i % 10) + ', utf-8',
        'accept-encoding': 'x-e' + i + ', gzip;q=0.' + (i % 10),
        'accept-language': 'x-l' + i + ', en;q=0.' + (i % 10)
      }
      for (const h of [headers, common]) {
        for (const method of ['charsets', 'encodings', 'languages', 'mediaTypes']) {
          same({ headers: h, provided, options: { preferred: ['br'] } }, (M, i) =>
            new M(i.request)[method](i.provided, i.options)
          )
          same({ headers: h }, (M, i) => new M(i.request)[method]())
        }
      }
    }
  })

  it('is called with and without new, and on other objects, as in 1.1.0', () => {
    const s = { headers: { accept: 'text/html' } }
    const shape = (n) => ({
      own: Object.keys(n),
      proto: Object.getPrototypeOf(n) === Object.prototype ? 'Object' : 'Negotiator',
      media: n.mediaTypes()
    })
    same(s, (M, i) => shape(new M(i.request)))
    same(s, (M, i) => shape(M(i.request)))
    same(s, (M, i) => {
      const n = Object.create(M.prototype)
      return [M.call(n, i.request), shape(n)]
    })
    same(s, (M, i) => shape(M.call({}, i.request)))
    same(s, (M) => shape(M.call(undefined, { headers: {} })))
    same(s, (M) => new M().mediaTypes())
    same(s, (M) => new M({}).mediaTypes())
    same(s, (M) => new M(null).request)
  })
})

describe('property: lib/ gives what negotiator 1.1.0 gives', function () {
  this.timeout(timeout(PROPERTY.numRuns, 10))

  it('answers as 1.1.0 does', () => {
    check(
      fc.property(spec, (s) => {
        allLibs(s)
        allLibs(s)
      })
    )
  })
})

describe('property: negotiator module', function () {
  const describeFunction = (f) => ({
    name: f.name,
    length: f.length,
    keys: Object.getOwnPropertyNames(f),
    descriptors: Object.entries(Object.getOwnPropertyDescriptors(f))
      .filter(([k]) => k !== 'prototype' && k !== 'name' && k !== 'length')
      .map(([k, d]) => [k, d.enumerable, d.writable, d.configurable, typeof d.value]),
    proto: f.prototype && Object.getOwnPropertyNames(f.prototype),
    protoDescriptors:
      f.prototype &&
      Object.entries(Object.getOwnPropertyDescriptors(f.prototype)).map(([k, d]) => [
        k,
        d.enumerable,
        d.writable,
        d.configurable,
        typeof d.value === 'function' ? d.value.name + '/' + d.value.length : typeof d.value
      ])
  })

  it('has 1.1.0 exports', () => {
    assert.deepStrictEqual(describeFunction(fork), describeFunction(reference))
    assert.strictEqual(fork.Negotiator, fork)
    assert.strictEqual(fork.__esModule, reference.__esModule)
    // the aliases are the same functions, as in 1.1.0
    for (const m of METHODS.filter((m) => m.startsWith('preferred'))) {
      const plain = m[9].toLowerCase() + m.slice(10)
      assert.strictEqual(fork.prototype[m], fork.prototype[plain])
    }
  })

  it('has 1.1.0 lib/ exports', () => {
    for (const n of LIBS) {
      assert.deepStrictEqual(describeFunction(forkLib[n]), describeFunction(referenceLib[n]), n)
      for (const k of Object.keys(forkLib[n])) {
        assert.strictEqual(forkLib[n][k], forkLib[n], n + '.' + k)
      }
    }
  })

  // Node's own import, in a child process (Vitest's import of a file it
  // transforms adds `default` to the keys). Node.js 22's import lists no
  // `module.exports` name, so the two are compared with each other only.
  it('import sees the names it sees in 1.1.0', () => {
    const script = [
      "import { pathToFileURL } from 'node:url'",
      'const files = process.argv.slice(1)',
      'const out = []',
      'for (const f of files) out.push(Object.keys(await import(pathToFileURL(f).href)))',
      'console.log(JSON.stringify(out))'
    ].join('\n')
    const names = ['', ...LIBS.map((n) => '/lib/' + n)]
    const run = (base) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ['--input-type=module', '-e', script, ...names.map((n) => require.resolve(base + n))],
          {
            encoding: 'utf8'
          }
        )
      )
    assert.deepStrictEqual(run(path.join(__dirname, '..', '..', 'lib', 'negotiator')), run('negotiator'))
  })
})
