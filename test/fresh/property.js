'use strict'

// The fork must give exactly what fresh 2.0.0 gives, for every input: the
// same boolean, or the same error. `reference` is the npm package itself,
// installed as fresh-2.0.0. From abedmurrar/fresh's test/property.js, with
// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED).
//
// One exception, on purpose: like upstream's unreleased "Add HTAB as optional
// whitespace" (jshttp/fresh#77), the fork treats a tab in an If-None-Match
// list as 2.0.0 treats a space. So when the If-None-Match string has a tab,
// the expected result is fresh 2.0.0's on the same headers with the tabs
// that are whitespace turned into spaces (`spaceTabs`): those in a run of
// spaces and tabs that touches a comma or either end of the header. A tab
// between two other characters of a list member, such as `"a\tb"`, is part
// of the ETag for upstream, as an inner space is for 2.0.0, so it stays a
// tab: turning every tab into a space would give the wrong answer there
// (`"a\tb"` would no longer match the ETag `"a\tb"`). Checked against
// upstream's index.js at ee73673 on every list of up to 6 characters from
// `a`, space, tab, comma and `"`, against every ETag of up to 3. Without a
// tab in If-None-Match, the comparison with 2.0.0 is as before. Cache-Control
// needs no exception: 2.0.0's `\s` already matches a tab, and #77 left it.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fresh = require('../../lib/fresh')
const reference = require('fresh-2.0.0')

const { check } = require('../property/support')

// what fresh() returns, or the error it throws
function outcome(fn, reqHeaders, resHeaders) {
  try {
    return fn(reqHeaders, resHeaders)
  } catch (err) {
    return 'throws ' + err.constructor.name + ': ' + err.message
  }
}

// the request headers with each If-None-Match tab that #77 drops as
// whitespace turned into a space, which 2.0.0 drops there too
function spaceTabs(reqHeaders) {
  const noneMatch = reqHeaders['if-none-match']
  if (typeof noneMatch !== 'string' || !noneMatch.includes('\t')) return reqHeaders
  const spaced = noneMatch.replace(/(^|,)[ \t]+|[ \t]+(?=,|$)/g, (ws) => ws.replace(/\t/g, ' '))
  return { ...reqHeaders, 'if-none-match': spaced }
}

function same(reqHeaders, resHeaders) {
  assert.strictEqual(outcome(fresh, reqHeaders, resHeaders), outcome(reference, spaceTabs(reqHeaders), resHeaders))
}

const tag = fc.oneof(
  fc.constantFrom('"a"', '"b"', 'W/"a"', 'W/"b"', '""', 'W/""', '*', 'a', 'W/a', '"a\tb"', 'W/"a\tb"', '"a b"'),
  fc.string({ maxLength: 12 }).map((s) => '"' + s + '"'),
  fc.string({ maxLength: 12 }).map((s) => 'W/"' + s + '"')
)
// lists with every separator 2.0.0 sees: commas, spaces, tabs, empty entries
const separator = fc.constantFrom(',', ', ', ' ,', ' , ', ',,', ' ', '\t,', ',\t', '\t,\t', ' \t, \t', ',\t,', '\t', '')
const tagList = fc
  .tuple(fc.array(tag, { minLength: 1, maxLength: 4 }), fc.array(separator, { minLength: 4, maxLength: 4 }))
  .map(([tags, seps]) => tags.reduce((acc, t, i) => (i === 0 ? t : acc + seps[i - 1] + t), ''))
const padded = (arb) =>
  fc
    .tuple(fc.constantFrom('', ' ', '  ', '\t', ' \t', '\t\t'), arb, fc.constantFrom('', ' ', '\t', '\t '))
    .map(([a, s, b]) => a + s + b)
// any short string of the characters the list parser treats differently
const rawList = fc.string({ unit: fc.constantFrom('"', 'a', ' ', '\t', ',', 'W', '/', '*'), maxLength: 10 })

const date = fc.date({
  min: new Date('1960-01-01T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true
})
const httpDate = fc.oneof(
  { weight: 6, arbitrary: date.map((d) => d.toUTCString()) },
  { weight: 1, arbitrary: date.map((d) => d.toISOString()) },
  { weight: 1, arbitrary: fc.constantFrom('not a date', '0', '', 'Thu, 01 Jan 1970 00:00:00 GMT', 'Invalid Date') }
)
const cacheControl = fc.oneof(
  fc.constantFrom(
    'no-cache',
    ' no-cache ',
    'max-age=0, no-cache',
    'no-cache, private',
    'no-cache=foo',
    'x-no-cache',
    'no-cachex',
    'NO-CACHE',
    'max-age=0',
    '\tno-cache',
    'private,no-cache,public'
  ),
  fc.string({ maxLength: 20 })
)
// a header value: usually a string, sometimes what Node or an app could put there
const odd = fc.oneof(
  fc.constant(undefined),
  fc.constant(''),
  fc.constant(0),
  fc.nat(),
  fc.array(fc.string(), { maxLength: 2 })
)
function value(arb) {
  return fc.oneof({ weight: 8, arbitrary: arb }, { weight: 1, arbitrary: odd })
}

const reqHeaders = fc.record(
  {
    'if-none-match': value(fc.oneof(padded(tagList), rawList, fc.constant('*'), fc.constant('\t*'))),
    'if-modified-since': value(httpDate),
    'cache-control': value(cacheControl)
  },
  { requiredKeys: [] }
)
const resHeaders = fc.record(
  {
    etag: value(fc.oneof(tag, rawList)),
    'last-modified': value(httpDate)
  },
  { requiredKeys: [] }
)

describe('property: the same result as fresh 2.0.0 (with tabs as spaces where #77 says so)', function () {
  it('random request and response headers', function () {
    check(fc.property(reqHeaders, resHeaders, same))
  })

  it('an If-None-Match list that contains the ETag, weak or strong, in any position', function () {
    check(
      fc.property(
        fc.array(tag, { maxLength: 3 }),
        tag,
        fc.nat(3),
        separator,
        fc.boolean(),
        (others, etag, at, sep, weak) => {
          const list = others.slice()
          list.splice(Math.min(at, list.length), 0, weak ? 'W/' + etag : etag)
          same({ 'if-none-match': list.join(sep || ',') }, { etag: etag })
        }
      )
    )
  })

  it('dates on both sides of Last-Modified', function () {
    check(
      fc.property(date, fc.integer({ min: -5000, max: 5000 }), (d, deltaMs) => {
        same(
          { 'if-modified-since': new Date(d.getTime() + deltaMs).toUTCString() },
          { 'last-modified': d.toUTCString() }
        )
      })
    )
  })

  it('fixed cases', function () {
    const cases = [
      [{}, {}],
      [{ 'if-none-match': '*' }, {}],
      [{ 'if-none-match': ['*'] }, { etag: '"a"' }],
      [{ 'if-none-match': ['"a"'] }, { etag: '"a"' }],
      [{ 'if-none-match': '"a"' }, { etag: ['"a"'] }],
      [{ 'if-none-match': '"a"', 'cache-control': ['no-cache'] }, { etag: '"a"' }],
      [
        { 'if-modified-since': ['Thu, 01 Jan 1970 00:00:00 GMT'] },
        { 'last-modified': 'Thu, 01 Jan 1970 00:00:00 GMT' }
      ],
      [{ 'if-modified-since': 1 }, { 'last-modified': 0 }],
      [{ 'if-none-match': ',' }, { etag: '' }],
      [{ 'if-none-match': ' , ' }, { etag: 'W/' }],
      [{ 'if-none-match': '"a",' }, { etag: '"a"' }],
      [{ 'if-none-match': '\t"a"' }, { etag: '"a"' }],
      [{ 'if-none-match': '"a"\t' }, { etag: '"a"' }],
      [{ 'if-none-match': '"b",\t"a"' }, { etag: '"a"' }],
      [{ 'if-none-match': '"b"\t"a"' }, { etag: '"a"' }],
      [{ 'if-none-match': '"a\tb"' }, { etag: '"a\tb"' }],
      [{ 'if-none-match': '"a\tb"' }, { etag: '"a b"' }],
      [{ 'if-none-match': ',\t' }, { etag: '\t' }],
      [{ 'if-none-match': '"a"', 'cache-control': 'max-age=0,\tno-cache' }, { etag: '"a"' }],
      [{ 'if-none-match': ['"a",\t"b"'] }, { etag: '"b"' }]
    ]
    for (const [req, res] of cases) {
      same(req, res)
    }
  })
})

describe('property: what `import` sees, as fresh 2.0.0', function () {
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
        ['--input-type=module', '-e', script, require.resolve('../../lib/fresh'), require.resolve('fresh-2.0.0')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
