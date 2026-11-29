'use strict'

// The fork must give exactly what content-type 2.1.0 gives, for every input:
// the same result, or the same error. `reference` is the npm package itself,
// installed as content-type-2.1.0. From abedmurrar/content-type's
// test/property.js, with Express's shared property settings (PROPERTY_RUNS,
// PROPERTY_SEED).

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const util = require('node:util')
const fc = require('fast-check')
const contentType = require('../../lib/content-type')
const reference = require('content-type-2.1.0')

const { check } = require('../property/support')

// a result, down to its keys, their order and the prototypes of
// `parameters` (2.1.0's is an object with no keys and no prototype)
function shape(result) {
  if (result === null || typeof result !== 'object') {
    return typeof result + ' ' + util.inspect(result)
  }
  const params = result.parameters
  const proto = Object.getPrototypeOf(params)
  return util.inspect(
    {
      keys: Reflect.ownKeys(result),
      type: result.type,
      index: result.index,
      parameters: Object.entries(params),
      parameterKeys: Reflect.ownKeys(params),
      proto:
        proto === Object.prototype
          ? 'Object.prototype'
          : proto === null
            ? 'null'
            : { keys: Reflect.ownKeys(proto), proto: Object.getPrototypeOf(proto) }
    },
    { depth: 4 }
  )
}

// what the call returns, or the error it throws
function outcome(fn, args) {
  try {
    return shape(fn(...args))
  } catch (err) {
    return 'throws ' + err.constructor.name + ': ' + err.message
  }
}

function sameParse(...args) {
  assert.strictEqual(outcome(contentType.parse, args), outcome(reference.parse, args))
}

function sameFormat(...args) {
  assert.strictEqual(outcome(contentType.format, args), outcome(reference.format, args))
}

// random upper and lower case
function oddCase(arb) {
  return fc
    .tuple(arb, fc.array(fc.boolean(), { minLength: 16, maxLength: 16 }))
    .map(([s, flips]) => [...s].map((c, i) => (flips[i % 16] ? c.toUpperCase() : c.toLowerCase())).join(''))
}

const tokenChar = fc.constantFrom(..."!#$%&'*+-.^_`|~09AZaz".split(''), ...'abcdefghijklmnopqrstuvwxyz'.split(''))
const token = oddCase(fc.string({ unit: tokenChar, minLength: 1, maxLength: 8 }))
// characters the parser and format treat specially, and some that change
// length or meaning when lower-cased (U+0130, U+212A)
const special = fc.constantFrom(
  ' ',
  '\t',
  ';',
  '=',
  '"',
  '\\',
  ',',
  '/',
  '(',
  '@',
  '£',
  'é',
  '\u0000',
  '\u000b',
  '\u007f',
  '\u0080',
  'ÿ',
  'Ā',
  'İ',
  'K',
  '\ud83d',
  '😀',
  'a',
  'Z'
)
const junk = fc.string({ unit: fc.oneof(tokenChar, special), maxLength: 10 })
const ows = fc.constantFrom('', ' ', '\t', '  ', ' \t ')

const mediaType = fc
  .tuple(
    ows,
    fc.oneof(
      { weight: 5, arbitrary: fc.tuple(token, token).map(([t, s]) => t + '/' + s) },
      { weight: 1, arbitrary: token },
      { weight: 2, arbitrary: junk },
      { weight: 1, arbitrary: fc.constant('') }
    ),
    ows
  )
  .map((parts) => parts.join(''))

// the inside of a quoted string: plain text, escapes (\\, \", \x) and the
// separators a quoted string may hold
const quotedChar = fc.oneof(
  { weight: 4, arbitrary: tokenChar },
  { weight: 2, arbitrary: fc.constantFrom(' ', '\t', ';', ',', '=', '/', '£', 'Ā') },
  { weight: 2, arbitrary: fc.constantFrom('\\\\', '\\"', '\\a', '\\;', '\\,', '\\ ') }
)
const quoted = fc
  .tuple(
    fc.array(quotedChar, { maxLength: 8 }).map((cs) => cs.join('')),
    // closed, unterminated, closed with text after it, or ending in a backslash
    fc.constantFrom('"', '', '"x', '" ', '"x y', '\\', '"\\')
  )
  .map(([body, end]) => '"' + body + end)

const paramValue = fc.oneof(
  { weight: 4, arbitrary: token },
  { weight: 4, arbitrary: quoted },
  { weight: 1, arbitrary: fc.constant('') },
  { weight: 2, arbitrary: junk }
)
const param = fc
  .tuple(
    ows,
    fc.oneof({ weight: 4, arbitrary: token }, { weight: 1, arbitrary: junk }),
    ows,
    fc.constantFrom('=', '=', '=', '', '=='),
    ows,
    paramValue,
    ows
  )
  .map((parts) => parts.join(''))
const separator = fc.constantFrom(';', ';', ';', '; ', ' ;', ';;', ' ; ', ';\t', ',', ', ', ',;')

const header = fc
  .tuple(mediaType, fc.array(fc.tuple(separator, param), { maxLength: 5 }), fc.constantFrom('', ';', ' ', ','))
  .map(([type, params, end]) => type + params.map(([sep, p]) => sep + p).join('') + end)

// anything a caller could pass as options. The fork throws a TypeError on a
// start that isn't a whole number from 0, where 2.1.0 never returned
// (-Infinity) or gave wrong results, so those are tested apart below.
const startValue = fc.oneof(
  { weight: 6, arbitrary: fc.nat(40) },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, Number.MAX_SAFE_INTEGER) }
)
const badStart = fc.oneof(
  fc.integer({ max: -1 }),
  fc.double({ noInteger: true }),
  fc.constantFrom(-Infinity, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, '2', '', true, false, 1n, [3], {})
)
const flag = fc.oneof(
  { weight: 6, arbitrary: fc.boolean() },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, 0, 1, 'true', '') }
)
const options = fc.oneof(
  { weight: 2, arbitrary: fc.constant(undefined) },
  {
    weight: 6,
    arbitrary: fc.record({ parameters: flag, comma: flag, start: startValue }, { requiredKeys: [] })
  },
  { weight: 1, arbitrary: fc.constantFrom(null, {}, 0, 'comma', true, []) }
)

// what isn't a string: requests and responses (content-type 1.x took them),
// and other values
const nonString = fc.oneof(
  header.map((h) => ({ headers: { 'content-type': h } })),
  header.map((h) => ({ getHeader: () => h })),
  header.map((h) => ({ headers: { 'content-type': [h] } })),
  header.map((h) => [h]),
  header.map((h) => new String(h)),
  fc.constantFrom(
    undefined,
    null,
    0,
    42,
    true,
    {},
    [],
    { headers: {} },
    { getHeader: () => undefined },
    { length: 2 },
    Symbol('header')
  )
)

// a format() argument: a type, parameters, and odd values for each
const formatType = fc.oneof(
  { weight: 14, arbitrary: fc.tuple(token, token).map(([t, s]) => t + '/' + s) },
  { weight: 2, arbitrary: mediaType },
  { weight: 2, arbitrary: junk },
  {
    weight: 1,
    arbitrary: fc.constantFrom(undefined, null, '', 0, 1, true, ['text/html'], ['a', 'b'], {
      toString: () => 'text/html'
    })
  }
)
const formatValue = fc.oneof(
  { weight: 4, arbitrary: token },
  { weight: 4, arbitrary: fc.string({ unit: fc.oneof(tokenChar, special), maxLength: 12 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 6 }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(undefined, null, '', 0, 1.5, true, {}, [], ['a b'], ['x'], { toString: () => 'a "b"' })
  }
)
const formatParameters = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.dictionary(fc.oneof({ weight: 5, arbitrary: token }, { weight: 1, arbitrary: junk }), formatValue, {
      maxKeys: 4
    })
  },
  {
    weight: 1,
    arbitrary: fc.dictionary(token, formatValue, { maxKeys: 3, noNullPrototype: false })
  },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, '', 'ab', 0, 5, true, ['x', 'y b'], {}) }
)
const formatObject = fc.oneof(
  { weight: 8, arbitrary: fc.record({ type: formatType, parameters: formatParameters }, { requiredKeys: ['type'] }) },
  { weight: 2, arbitrary: fc.record({ type: formatType, parameters: formatParameters }, { requiredKeys: [] }) },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, 'text/html', 0, [], {}) }
)

describe('property: the same result as content-type 2.1.0', function () {
  it('parse: random headers', function () {
    check(fc.property(header, sameParse))
  })

  it('parse: random headers with random options', function () {
    check(fc.property(header, options, sameParse))
  })

  it('parse: random strings of special characters', function () {
    check(fc.property(fc.string({ unit: fc.oneof(tokenChar, special), maxLength: 30 }), options, sameParse))
  })

  it('parse: any string', function () {
    check(fc.property(fc.string({ unit: 'binary', maxLength: 30 }), options, sameParse))
  })

  it('parse: Accept-style lists, value by value', function () {
    check(
      fc.property(
        fc.array(header, { minLength: 1, maxLength: 4 }),
        fc.constantFrom(',', ', ', ' ,\t'),
        (values, sep) => {
          const list = values.join(sep)
          let start = 0
          for (let i = 0; i < 6 && start <= list.length; i++) {
            sameParse(list, { comma: true, start })
            start = reference.parse(list, { comma: true, start }).index + 1
          }
        }
      )
    )
  })

  it('parse: a start that is not a whole number from 0 throws a TypeError', function () {
    check(
      fc.property(header, badStart, flag, flag, (h, start, parameters, comma) => {
        assert.throws(() => contentType.parse(h, { start, parameters, comma }), {
          name: 'TypeError',
          message: 'options.start must be a whole number from 0'
        })
      })
    )
  })

  it('parse: requests, responses and other values that are not strings', function () {
    check(fc.property(nonString, options, sameParse))
  })

  it('format: random objects', function () {
    check(fc.property(formatObject, sameFormat))
  })

  it('format: what parse returns', function () {
    check(fc.property(header, (h) => sameFormat(reference.parse(h))))
  })

  it('fixed cases', function () {
    const parseCases = [
      [''],
      [' '],
      [';'],
      ['text/html;'],
      ['text/html; ;'],
      ['text/html;='],
      ['text/html; =v'],
      ['text/html; k'],
      ['text/html; k ='],
      ['text/html; k="'],
      ['text/html; k="\\'],
      ['text/html; k="\\"'],
      ['text/html; k="a\\'],
      ['text/html; k="a";k=b'],
      ['text/html; K=a; k=b'],
      ['text/html; k=a ; k="b"'],
      ['text/html; constructor=a; __proto__=b; toString=c; hasOwnProperty=d'],
      ['text/html; k="a,b", x/y', { comma: true }],
      ['text/html; k=a, x/y', { comma: true }],
      ['text/html; k, x/y', { comma: true }],
      [', text/html', { comma: true }],
      ['text/html,', { comma: true, start: 10 }],
      ['text/html; a=b', { parameters: false }],
      ['text/html; a=b', { parameters: false, comma: true, start: 4 }],
      ['text/html; a=b', { start: 100 }],
      ['text/html; a=b', { start: 14 }],
      ['text/html; a=b', { start: null }],
      ['TEXT/İK; A=İ'],
      ['\ud83d/\ude00; \ud83d=\ude00'],
      ['text/html\u0000; a=\u0000'],
      [{ headers: { 'content-type': 'text/html' } }],
      [{ getHeader: () => 'text/html' }],
      [new String('text/html; charset=utf-8')],
      [['text/html']],
      [null],
      [undefined],
      [0],
      ['text/html', null],
      ['text/html', 0]
    ]
    for (const args of parseCases) {
      sameParse(...args)
    }

    const formatCases = [
      [{ type: 'text/html' }],
      [{ type: 'text/html', parameters: {} }],
      [{ type: 'text/html', parameters: { a: '' } }],
      [{ type: 'text/html', parameters: { a: '"' } }],
      [{ type: 'text/html', parameters: { a: '\\' } }],
      [{ type: 'text/html', parameters: { a: 'a\\"b' } }],
      [{ type: 'text/html', parameters: { a: '\t' } }],
      [{ type: 'text/html', parameters: { a: 'ÿ' } }],
      [{ type: 'text/html', parameters: { a: 'Ā' } }],
      [{ type: 'text/html', parameters: { a: '\u007f' } }],
      [{ type: 'text/html', parameters: { a: 'x\ny' } }],
      [{ type: 'text/html', parameters: { a: 1 } }],
      [{ type: 'text/html', parameters: { a: null } }],
      [{ type: 'text/html', parameters: { a: undefined } }],
      [{ type: 'text/html', parameters: { a: {} } }],
      [{ type: 'text/html', parameters: { a: Symbol('v') } }],
      [{ type: 'text/html', parameters: { '': 'a' } }],
      [{ type: 'text/html', parameters: 'ab' }],
      [{ type: 'text/html', parameters: ['x'] }],
      [{ type: ['text/html'] }],
      [{ type: ['text/html'], parameters: { a: 'b' } }],
      [{ type: 'text/html ' }],
      [{ type: '/html' }],
      [{ type: 'text/html/x' }],
      [{ type: Symbol('t') }],
      [{}],
      ['text/html'],
      [null],
      [undefined]
    ]
    for (const args of formatCases) {
      sameFormat(...args)
    }
  })

  it('the same exports object', async function () {
    const describeExports = (m) => ({
      keys: Reflect.ownKeys(m),
      descriptors: Object.entries(Object.getOwnPropertyDescriptors(m)).map(([k, d]) => [
        k,
        typeof d.value === 'function' ? 'function ' + d.value.name + '/' + d.value.length : d.value,
        d.writable,
        d.enumerable,
        d.configurable
      ]),
      proto: Object.getPrototypeOf(m) === Object.prototype
    })
    assert.deepStrictEqual(describeExports(contentType), describeExports(reference))

    // what `import` sees: the same named exports. Node's own import, in a
    // child process: vitest's import of a file it transforms adds `default`
    // to the keys, and 2.1.0 (in node_modules) isn't transformed.
    const script = [
      "import { createRequire } from 'node:module'",
      "import { pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      "const path = require.resolve('./lib/content-type')",
      'const ours = await import(pathToFileURL(path).href)',
      "const theirs = await import(pathToFileURL(require.resolve('content-type-2.1.0')).href)",
      'console.log(JSON.stringify({',
      '  ours: Object.keys(ours),',
      '  theirs: Object.keys(theirs),',
      '  parse: ours.parse === require(path).parse,',
      '  default: ours.default === require(path)',
      '}))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: path.join(__dirname, '..', '..'),
        encoding: 'utf8'
      })
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.parse, true)
    assert.strictEqual(out.default, true)
  })
})
