'use strict'

// The fork must behave exactly as content-disposition 2.0.1 does.
// `reference` is the npm package itself, installed as
// content-disposition-2.0.1.
//
// Each case calls one exported function of both modules with arguments
// built afresh from the same spec, and compares the result (for parse(),
// `type`, and `parameters`' prototype, keys in order and values) or the
// error thrown (its class and message):
//
//   * create(filename, options): file names over ASCII, Latin-1, other
//     Unicode, lone surrogates, quotes, backslashes, `%`, control
//     characters; `type` and `fallback` of every kind;
//   * parse(header, options): headers built from the pieces the parser
//     reads (types, `;`, `=`, `*`, quoted strings with escapes, RFC 8187
//     values with charsets and percent escapes, whitespace), random strings
//     over them, and headers that create() and format() made; `extended`
//     and `multipart` of every kind;
//   * format(obj, options): types and parameters of every kind, `extended`
//     and `multipart` of every kind;
//   * decodeExtended(str) and encodeExtended(str).
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/content-disposition's test/property.js, run with Vitest
// on lib/content-disposition.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const { Buffer } = require('node:buffer')
const fc = require('fast-check')
const fork = require('../../lib/content-disposition')
const reference = require('content-disposition-2.0.1')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const char = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('a', 'Z', '0', '.', '-', '_', ' ', 'p', 'd', 'f') },
  { weight: 2, arbitrary: fc.constantFrom('"', '\\', '%', "'", ';', '=', '*', ',', '/', '?', '(', ')', '\t') },
  { weight: 2, arbitrary: fc.constantFrom('£', 'é', 'ü', '\u00a0', '\u00ff', '€', '日', '😀', '\u0000', '\u007f') },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      '\ud800',
      '\udc00',
      '\r',
      '\n',
      '%2',
      '%E2%82%AC',
      '%zz',
      '%41',
      '%0D',
      '%0d',
      '%0A',
      '%0a',
      '%22'
    )
  }
)
const text = fc.array(char, { maxLength: 24 }).map((a) => a.join(''))

// what multipart/form-data quoting escapes, and the escapes it reads
const multipartText = fc
  .array(fc.constantFrom('a', ' ', 'é', '"', '\r', '\n', '%', '%22', '%0D', '%0d', '%0A', '%0a', '%2', '%0'), {
    maxLength: 12
  })
  .map((a) => a.join(''))

const typeValue = fc.oneof(
  fc.constantFrom('attachment', 'inline', 'form-data', 'ATTACHMENT', 'x-custom', 'invalid;type', 'in line', ''),
  fc.constantFrom(undefined, null, 0, 42, true)
)

const createOptions = fc.oneof(
  fc.constantFrom(undefined, null),
  fc.record(
    {
      type: typeValue,
      fallback: fc.oneof(fc.constantFrom(true, false, undefined, null, 0, 1, 'x'), text)
    },
    { requiredKeys: [] }
  )
)

const flagOptions = fc.oneof(
  fc.constantFrom(undefined, null),
  fc.record(
    {
      extended: fc.constantFrom(true, false, undefined, 0, 'false'),
      multipart: fc.constantFrom(true, false, undefined, 1, 'true')
    },
    { requiredKeys: [] }
  )
)

const paramName = fc.constantFrom('filename', 'filename*', 'name', 'NAME', 'Filename*', 'x', 'size', 'bad name', '')
// RFC 8187 values: charsets the decoder knows and doesn't, percent escapes
// in either case, and values left raw (malformed escapes, lone surrogates)
const extValue = fc
  .tuple(
    fc.constantFrom('UTF-8', 'utf-8', 'utf8', 'UTF8', 'ISO-8859-1', 'iso-8859-1', 'latin1', 'UTF-16', ''),
    fc.constantFrom('', 'en'),
    text,
    fc.constantFrom('upper', 'lower', 'raw')
  )
  .map(([charset, lang, value, how]) => {
    const encoded = how === 'raw' ? value : encodeURIComponentLoose(value)
    return charset + "'" + lang + "'" + (how === 'lower' ? encoded.toLowerCase() : encoded)
  })

const quoted = text.map((v) => '"' + v.replace(/"/g, '\\"') + '"')
const paramValue = fc.oneof(text, quoted, extValue, fc.constantFrom('', '"', '"unterminated', 'a"b', '\\'))
const ows = fc.constantFrom('', ' ', '  ', '\t')

const builtHeader = fc
  .tuple(
    fc.constantFrom('attachment', 'inline', 'form-data', '"attachment"', 'attach ment', '', ' attachment'),
    fc.array(fc.tuple(ows, paramName, ows, paramValue, ows), { maxLength: 5 }),
    fc.constantFrom('', ';', '; ', ';;')
  )
  .map(([type, params, tail]) => type + params.map(([a, n, b, v, c]) => ';' + a + n + b + '=' + v + c).join('') + tail)

const header = fc.oneof(
  { weight: 4, arbitrary: builtHeader },
  { weight: 1, arbitrary: text },
  {
    weight: 1,
    arbitrary: fc.string({ unit: fc.constantFrom('a', ';', '=', '"', '\\', '*', "'", '%', ' ', 'f', 'é', '€') })
  }
)

const params = fc.oneof(
  fc.constantFrom(undefined, null),
  fc.dictionary(paramName, fc.oneof(text, fc.constantFrom(undefined, null, 5)), { maxKeys: 4 })
)

// a loose percent-encoding that leaves some characters as they are, and
// keeps lone surrogates (encodeURIComponent throws on them)
function encodeURIComponentLoose(value) {
  let out = ''
  for (const ch of value) {
    if (/[A-Za-z0-9._~-]/.test(ch)) out += ch
    else if (ch.length === 1 && ch.charCodeAt(0) >= 0xd800 && ch.charCodeAt(0) <= 0xdfff) out += ch
    else
      out += Array.from(Buffer.from(ch, 'utf8'))
        .map((b) => '%' + b.toString(16).toUpperCase().padStart(2, '0'))
        .join('')
  }
  return out
}

// --- observing ---------------------------------------------------------------

function describeResult(value) {
  if (value === null || typeof value !== 'object') return { value }
  const p = value.parameters
  return {
    keys: Object.keys(value),
    type: value.type,
    parametersProto: p && Object.getPrototypeOf(p) === null ? 'null' : typeof p,
    parametersProtoKeys: p ? Object.getOwnPropertyNames(Object.getPrototypeOf(p) || {}) : null,
    parameters: p ? Object.keys(p).map((k) => [k, p[k]]) : p
  }
}

function call(module, name, args) {
  try {
    return { result: describeResult(module[name](...args)) }
  } catch (err) {
    return { threw: err.constructor.name, message: err.message }
  }
}

function same(name, args) {
  assert.deepStrictEqual(call(fork, name, args), call(reference, name, args))
}

// --- the properties ----------------------------------------------------------

describe('create(filename, options)', () => {
  it('gives 2.0.1 results and errors', () => {
    check(
      fc.property(fc.oneof(text, fc.constantFrom(undefined, null, 42, '')), createOptions, (filename, options) => {
        same('create', options === undefined ? [filename] : [filename, options])
      })
    )
  })

  it('takes a fallback equal to the name as 2.0.1 does', () => {
    check(
      fc.property(text, (filename) => {
        same('create', [filename, { fallback: filename }])
      })
    )
  })
})

describe('parse(header, options)', () => {
  it('gives 2.0.1 results and errors', () => {
    check(
      fc.property(header, flagOptions, (h, options) => {
        same('parse', [h, options])
      })
    )
  })

  it('reads what create() and format() write as 2.0.1 does', () => {
    check(
      fc.property(text, createOptions, flagOptions, flagOptions, (filename, cOptions, fOptions, pOptions) => {
        let h
        try {
          h = reference.create(filename, cOptions)
        } catch {
          h = 'attachment'
        }
        same('parse', [h, pOptions])
        let parsed
        try {
          parsed = reference.parse(h)
        } catch {
          return
        }
        same('format', [parsed, fOptions])
        let f
        try {
          f = reference.format(parsed, fOptions)
        } catch {
          return
        }
        same('parse', [f, pOptions])
      })
    )
  })

  // multipart/form-data quoting: `%22`, `%0D` and `%0A` escapes in either
  // case, which only `multipart: true` reads
  it('reads multipart quoted values as 2.0.1 does', () => {
    check(
      fc.property(fc.array(fc.tuple(paramName, multipartText), { maxLength: 4 }), (pairs) => {
        const h = 'form-data' + pairs.map(([n, v]) => '; ' + n + '="' + v + '"').join('')
        same('parse', [h, { multipart: true }])
      })
    )
  })

  it('throws as 2.0.1 does on values that are not strings', () => {
    for (const value of [undefined, null, 42, {}, ['attachment']]) same('parse', [value])
  })
})

describe('format(obj, options)', () => {
  it('gives 2.0.1 results and errors', () => {
    check(
      fc.property(typeValue, params, flagOptions, (type, parameters, options) => {
        same('format', [{ type, parameters }, options])
      })
    )
  })

  it('writes multipart values as 2.0.1 does', () => {
    check(
      fc.property(fc.dictionary(paramName, multipartText, { maxKeys: 4 }), (parameters) => {
        same('format', [{ type: 'form-data', parameters }, { multipart: true }])
      })
    )
  })
})

describe('decodeExtended(str) and encodeExtended(str)', () => {
  it('give 2.0.1 results and errors', () => {
    check(
      fc.property(fc.oneof(extValue, text, header), (str) => {
        same('decodeExtended', [str])
        same('encodeExtended', [str])
      })
    )
  })

  // UTF-8 values left raw, so that malformed escapes reach decodeURIComponent
  it('decode raw UTF-8 values as 2.0.1 does', () => {
    check(
      fc.property(fc.constantFrom('UTF-8', 'utf-8', 'utf8'), text, (charset, value) => {
        same('decodeExtended', [charset + "''" + value])
      })
    )
  })
})

describe('module', () => {
  it('has 2.0.1 exports', () => {
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    for (const name of Object.keys(reference)) {
      assert.strictEqual(typeof fork[name], typeof reference[name], name)
      assert.strictEqual(fork[name].name, reference[name].name, name)
      assert.strictEqual(fork[name].length, reference[name].length, name)
    }
    assert.strictEqual(fork.__esModule, reference.__esModule)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 2.0.1', () => {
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
          require.resolve('../../lib/content-disposition'),
          require.resolve('content-disposition-2.0.1')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
