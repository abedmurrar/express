// The fork must behave exactly as accepts 2.0.0 does. `reference` is the
// npm package itself, installed as accepts-2.0.0. From abedmurrar/accepts's
// test/property.js, with Express's shared property settings (PROPERTY_RUNS,
// PROPERTY_SEED). Here ours loads the vendored negotiator and mime-types
// (lib/negotiator, lib/mime-types) and the reference the npm negotiator
// 1.1.0 and mime-types 3.0.2, so this also checks that the two pairs give
// accepts the same answers.
//
// Each case builds the same request for both, calls every method the ways
// 2.0.0 takes them (no arguments, one value, several values, an array,
// empty and falsy ones), and compares the result or the error thrown (its
// class and message), and every property read from the request, its
// headers and the arrays given (Proxies that log each get, in order).
//
// Headers are built from media types, extensions, charsets, codings and
// language tags (valid, wildcard, mixed case, malformed), with `q` and
// other parameters; some are missing or empty. The values asked for are
// the same kinds, plus extensions mime-types knows and doesn't, and values
// that aren't strings.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fc from 'fast-check'
import fork from '../../lib/accepts'
import reference from 'accepts-2.0.0'

import { check, timeout, PROPERTY } from '../property/support'

const HEADERS = ['accept', 'accept-charset', 'accept-encoding', 'accept-language']

const METHODS = [
  'type',
  'types',
  'encoding',
  'encodings',
  'charset',
  'charsets',
  'lang',
  'langs',
  'language',
  'languages'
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

// copies a case's request and arguments for one module, with fresh objects
// and Proxies, so that neither module sees what the other did to them
function inputs(spec, log) {
  const headers = logged({ ...spec.headers }, 'headers', log)
  const request = logged({ headers }, 'request', log)
  const args = spec.args.map((a, n) => (Array.isArray(a) ? logged(a.slice(), 'args' + n, log) : a))
  return { request, headers, args }
}

// runs `fn(module, inputs)` for each module and compares the outcomes and
// the reads; returns the fork's outcome
function same(spec, fn, label?) {
  const ourLog = []
  const theirLog = []
  const ours = outcome(() => fn(fork, inputs(spec, ourLog)))
  const theirs = outcome(() => fn(reference, inputs(spec, theirLog)))
  assert.deepStrictEqual({ ...ours, log: ourLog }, { ...theirs, log: theirLog }, label)
  return ours
}

// --- inputs ------------------------------------------------------------------

const value = fc.constantFrom(
  // media types and extensions
  'text/html',
  'TEXT/HTML',
  'text/*',
  '*/*',
  'application/json',
  'application/*',
  'image/png',
  'text/plain',
  'text/html;level=1',
  'text/html; charset=UTF-8',
  'html',
  'json',
  'JSON',
  'png',
  'txt',
  'xml',
  '.html',
  'bogus',
  'text/',
  '/html',
  // charsets, codings, languages
  '*',
  'utf-8',
  'UTF-8',
  'iso-8859-1',
  'gzip',
  'GZIP',
  'br',
  'deflate',
  'identity',
  'en',
  'EN',
  'en-US',
  'en-us',
  'fr',
  'fr-CA',
  'zh-Hant-TW',
  // malformed
  '',
  'boom',
  '@',
  '"'
)

const quality = fc.constantFrom('', '', '', ';q=0', ';q=0.5', ';q=1', ';q=0.8', ';q=abc', ';level=1')

const header = fc.oneof(
  {
    weight: 10,
    arbitrary: fc.array(fc.tuple(value, quality), { maxLength: 5 }).map((l) => l.map((v) => v.join('')).join(', '))
  },
  { weight: 1, arbitrary: fc.string({ maxLength: 12 }) },
  { weight: 1, arbitrary: fc.constantFrom(undefined, '', ' ', ',') }
)

// what a method is called with: nothing, one or more values, an array (as
// the only argument or the first), and falsy or non-string first values
const arg = fc.oneof({ weight: 20, arbitrary: value }, { weight: 1, arbitrary: fc.constantFrom(5, null, undefined) })
const args = fc.oneof(
  fc.constant([]),
  fc.array(arg, { minLength: 1, maxLength: 4 }),
  fc.array(value, { maxLength: 4 }).map((l) => [l]),
  fc.tuple(fc.array(value, { maxLength: 4 }), value).map(([l, v]) => [l, v]),
  fc.tuple(fc.constantFrom(undefined, null, '', 0, false), fc.array(value, { maxLength: 3 })).map(([f, l]) => [f, ...l])
)

const spec = fc
  .record({
    accept: header,
    'accept-charset': header,
    'accept-encoding': header,
    'accept-language': header,
    absent: fc.subarray(HEADERS),
    args
  })
  .map((r) => {
    const headers = {}
    for (const h of HEADERS) {
      if (!r.absent.includes(h)) headers[h] = r[h]
    }
    return { headers, args: r.args }
  })

// --- tests -------------------------------------------------------------------

describe('property: accepts gives what accepts 2.0.0 gives', function () {
  this.timeout(timeout(PROPERTY.numRuns, 20))

  it('answers as 2.0.0 does, with the same reads', () => {
    check(
      fc.property(spec, (s) => {
        for (const method of METHODS) {
          const label = method + ' ' + JSON.stringify(s)
          const result = same(s, (A, i) => A(i.request)[method](...i.args), label)
          if (Array.isArray(result.value)) result.value.push('changed')
          same(s, (A, i) => new A(i.request)[method](...i.args), label)
        }
      })
    )
  })

  it('reads the headers it has when a method is called, as 2.0.0 does', () => {
    check(
      fc.property(spec, header, (s, later) => {
        for (const method of METHODS) {
          same(
            s,
            (A, i) => {
              const a = A(i.request)
              a.headers = { accept: later }
              return a[method](...i.args)
            },
            method + ' ' + JSON.stringify([s, later])
          )
        }
      })
    )
  })

  it('is called with and without new, and on other objects, as in 2.0.0', () => {
    const s = { headers: { accept: 'text/html', 'accept-language': 'en' }, args: [] }
    const shape = (a, i) => ({
      own: Object.keys(a),
      proto: Object.getPrototypeOf(a) === Object.prototype ? 'Object' : 'Accepts',
      headers: a.headers === i.headers,
      request: a.negotiator && a.negotiator.request === i.request,
      negotiator: a.negotiator && a.negotiator.constructor.name,
      types: typeof a.types === 'function' ? a.types() : null
    })
    same(s, (A, i) => shape(new A(i.request), i))
    same(s, (A, i) => shape(A(i.request), i))
    same(s, (A, i) => {
      const a = Object.create(A.prototype)
      return [A.call(a, i.request), shape(a, i)]
    })
    same(s, (A, i) => {
      const o = {}
      return [A.call(o, i.request) === undefined, shape(A.call(o, i.request), i)]
    })
    same(s, (A) => A())
    same(s, (A) => A(null))
    same(s, (A) => A({}).types('json'))
    same(s, (A) => A({}).types())
  })
})

describe('property: accepts module', function () {
  const describeFunction = (f) => ({
    name: f.name,
    length: f.length,
    keys: Object.getOwnPropertyNames(f),
    descriptors: Object.entries(Object.getOwnPropertyDescriptors(f))
      .filter(([k]) => k !== 'prototype' && k !== 'name' && k !== 'length')
      .map(([k, d]) => [k, d.enumerable, d.writable, d.configurable, typeof d.value]),
    proto: Object.entries(Object.getOwnPropertyDescriptors(f.prototype)).map(([k, d]) => [
      k,
      d.enumerable,
      d.writable,
      d.configurable,
      typeof d.value === 'function' ? d.value.name + '/' + d.value.length : typeof d.value
    ])
  })

  it('has 2.0.0 exports', () => {
    assert.deepStrictEqual(describeFunction(fork), describeFunction(reference))
    assert.strictEqual(fork.__esModule, reference.__esModule)
    // the aliases are the same functions, as in 2.0.0
    const groups = [['type', 'types'], ['encoding', 'encodings'], ['charset', 'charsets'], METHODS.slice(6)]
    for (const g of groups) {
      for (const m of g) {
        assert.strictEqual(fork.prototype[m], fork.prototype[g[0]], m)
      }
    }
  })

  // Node's own import, in a child process (Vitest's import of a file it
  // transforms adds `default` to the keys). Node.js 22's import lists no
  // `module.exports` name, so the two are compared with each other only.
  it('import sees the names it sees in 2.0.0', () => {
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
          require.resolve(path.join(__dirname, '..', '..', 'lib', 'accepts')),
          require.resolve('accepts-2.0.0')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
