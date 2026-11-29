'use strict'

// content-type 2.1.0's own tests (src/parse.spec.ts and src/format.spec.ts,
// on vitest), moved to node:test. parse returns `parameters` with a
// prototype that has none, so `plain` copies it into a plain object for
// deepStrictEqual.

const assert = require('node:assert')
const util = require('node:util')
const { format, parse } = require('../../lib/content-type')

function plain(result) {
  return { type: result.type, index: result.index, parameters: { ...result.parameters } }
}

const invalidTypes = [
  ' ',
  'null',
  'undefined',
  '/',
  'text / plain',
  'text/$plain',
  'text/"plain"',
  'text/p£ain',
  'text/(plain)',
  'text/@plain',
  'text/plain,wrong'
]

describe('parse(string)', function () {
  it('should parse empty string', function () {
    const type = parse('')
    assert.deepStrictEqual(plain(type), {
      type: '',
      index: 0,
      parameters: {}
    })
  })

  it('should parse basic type', function () {
    const type = parse('text/html')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 9,
      parameters: {}
    })
  })

  for (const str of invalidTypes) {
    it('should accept invalid types: ' + str, function () {
      assert.deepStrictEqual(plain(parse(str)), {
        type: str.trim().toLowerCase(),
        index: str.length,
        parameters: {}
      })
    })
  }

  it('should parse with suffix', function () {
    const type = parse('image/svg+xml')
    assert.deepStrictEqual(plain(type), {
      type: 'image/svg+xml',
      index: 13,
      parameters: {}
    })
  })

  it('should parse basic type with surrounding OWS', function () {
    const type = parse(' text/html ')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 11,
      parameters: {}
    })
  })

  it('should parse parameters', function () {
    const type = parse('text/html; charset=utf-8; foo=bar')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 33,
      parameters: {
        charset: 'utf-8',
        foo: 'bar'
      }
    })
  })

  it('should parse parameters with extra LWS', function () {
    const type = parse('text/html ; charset=utf-8 ; foo=bar')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 35,
      parameters: {
        charset: 'utf-8',
        foo: 'bar'
      }
    })
  })

  it('should parse empty parameter value', function () {
    const type = parse('text/html; charset=')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 19,
      parameters: {
        charset: ''
      }
    })
  })

  it('should parse empty parameter value with quotes', function () {
    const type = parse('text/html; charset=""')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 21,
      parameters: {
        charset: ''
      }
    })
  })

  it('should parse empty parameter value with OWS', function () {
    const type = parse('text/html; charset= ')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 20,
      parameters: {
        charset: ''
      }
    })
  })

  it('should parse parameters with OWS around equals', function () {
    const type = parse('text/html; charset = utf-8')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 26,
      parameters: {
        charset: 'utf-8'
      }
    })
  })

  it('should lower-case type', function () {
    const type = parse('IMAGE/SVG+XML')
    assert.deepStrictEqual(plain(type), {
      type: 'image/svg+xml',
      index: 13,
      parameters: {}
    })
  })

  it('should lower-case parameter names', function () {
    const type = parse('text/html; Charset=UTF-8')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 24,
      parameters: {
        charset: 'UTF-8'
      }
    })
  })

  it('should unquote parameter values', function () {
    const type = parse('text/html; charset="UTF-8"')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 26,
      parameters: {
        charset: 'UTF-8'
      }
    })
  })

  it('should unquote parameter values with escapes', function () {
    const type = parse('text/html; charset = "UT\\F-\\\\\\"8\\""')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 35,
      parameters: {
        charset: 'UTF-\\"8"'
      }
    })
  })

  it('should handle balanced quotes', function () {
    const type = parse('text/html; param="charset=\\"utf-8\\"; foo=bar"; bar=foo')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 54,
      parameters: {
        param: 'charset="utf-8"; foo=bar',
        bar: 'foo'
      }
    })
  })

  it('should ignore extra semicolons', function () {
    const type = parse('text/html;;;; charset=utf-8;; foo=bar;')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 38,
      parameters: {
        charset: 'utf-8',
        foo: 'bar'
      }
    })
  })

  it('should ignore unterminated quoted parameter', function () {
    assert.deepStrictEqual(plain(parse('text/plain; foo="bar')), {
      type: 'text/plain',
      index: 20,
      parameters: {}
    })
  })

  it('should ignore unterminated quoted parameter with backslash', function () {
    assert.deepStrictEqual(plain(parse('text/plain; foo="bar\\')), {
      type: 'text/plain',
      index: 21,
      parameters: {}
    })
  })

  it('should parse and ignore non-OWS after closing quote', function () {
    assert.deepStrictEqual(plain(parse('text/plain; foo="bar"baz')), {
      type: 'text/plain',
      index: 24,
      parameters: {
        foo: 'bar'
      }
    })
  })

  it('should continue parsing after non-OWS', function () {
    const type = parse('text/plain; foo="bar"baz; charset=utf-8')
    assert.deepStrictEqual(plain(type), {
      type: 'text/plain',
      index: 39,
      parameters: {
        foo: 'bar',
        charset: 'utf-8'
      }
    })
  })

  it('should allow quotes in unquoted parameter values', function () {
    const type = parse('text/plain; foo=bar"baz')
    assert.deepStrictEqual(plain(type), {
      type: 'text/plain',
      index: 23,
      parameters: {
        foo: 'bar"baz'
      }
    })
  })

  it('should allow equals in unquoted parameter values', function () {
    const type = parse('text/plain; foo=bar=baz')
    assert.deepStrictEqual(plain(type), {
      type: 'text/plain',
      index: 23,
      parameters: {
        foo: 'bar=baz'
      }
    })
  })

  it('should ignore duplicate parameters', function () {
    const type = parse('text/html; charset=utf-8; charset=iso-8859-1')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 44,
      parameters: {
        charset: 'utf-8'
      }
    })
  })

  it('should ignore duplicate parameters with different case', function () {
    const type = parse('text/html; Charset=utf-8; charset=iso-8859-1')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 44,
      parameters: {
        charset: 'utf-8'
      }
    })
  })

  it('should ignore duplicate parameters with quotes', function () {
    const type = parse('text/html; Charset="utf-8"; charset="iso-8859-1"')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 48,
      parameters: {
        charset: 'utf-8'
      }
    })
  })

  it('should skip parsing parameters when options.parameters is false', function () {
    const type = parse('text/html; charset=utf-8; foo=bar', {
      parameters: false
    })
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 9,
      parameters: {}
    })
  })

  it('should start parsing at options.start', function () {
    const type = parse('ignored, text/html; charset=utf-8', { start: 9 })
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 33,
      parameters: {
        charset: 'utf-8'
      }
    })
  })

  it('should give an empty type for a start past the end', function () {
    assert.deepStrictEqual(plain(parse('text/html', { start: 9 })), { type: '', index: 9, parameters: {} })
    assert.deepStrictEqual(plain(parse('text/html', { start: 100 })), { type: '', index: 100, parameters: {} })
  })

  it('should treat a null or missing start as 0', function () {
    assert.strictEqual(parse('text/html', { start: null }).type, 'text/html')
    assert.strictEqual(parse('text/html', { start: undefined }).type, 'text/html')
    assert.strictEqual(parse('text/html', {}).type, 'text/html')
  })

  // 2.1.0 never returned on -Infinity, and gave wrong types and indexes for
  // the others (14.5, NaN, a type taken from the end of the header)
  for (const start of [-Infinity, Infinity, NaN, -1, -0.5, 1.5, Number.MAX_SAFE_INTEGER + 1, '3', true, 1n, [3], {}]) {
    it(`should throw on start ${util.inspect(start)}`, function () {
      assert.throws(() => parse('text/html; a=b', { start }), {
        name: 'TypeError',
        message: 'options.start must be a whole number from 0'
      })
    })
  }

  it('should parse successive values in an Accept header', function () {
    const header = 'text/html, application/json;q=0.9, */*;q=0.8'

    assert.deepStrictEqual(plain(parse(header, { comma: true })), {
      type: 'text/html',
      index: 9,
      parameters: {}
    })
    assert.deepStrictEqual(plain(parse(header, { comma: true, start: 10 })), {
      type: 'application/json',
      index: 33,
      parameters: {
        q: '0.9'
      }
    })
    assert.deepStrictEqual(plain(parse(header, { comma: true, start: 34 })), {
      type: '*/*',
      index: 44,
      parameters: {
        q: '0.8'
      }
    })
  })

  it('should exit early on a comma when options.comma is true', function () {
    const type = parse('text/html, application/json', { comma: true })
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 9,
      parameters: {}
    })
  })

  it('should exit early after parameters when options.comma is true', function () {
    const type = parse('text/html; charset=utf-8, application/json; charset=utf-16', { comma: true })
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 24,
      parameters: {
        charset: 'utf-8'
      }
    })
  })

  it('should exit early after an invalid parameter when options.comma is true', function () {
    const type = parse('text/html; invalid, application/json', {
      comma: true
    })
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 18,
      parameters: {}
    })
  })

  it('should not exit on a comma inside quotes', function () {
    const type = parse('text/html; profile="compact,print"; charset=utf-8, application/json', { comma: true })
    assert.deepStrictEqual(plain(type), {
      type: 'text/html',
      index: 49,
      parameters: {
        profile: 'compact,print',
        charset: 'utf-8'
      }
    })
  })

  it('should preserve commas by default', function () {
    const type = parse('text/html, application/json')
    assert.deepStrictEqual(plain(type), {
      type: 'text/html, application/json',
      index: 27,
      parameters: {}
    })
  })
})

describe('format(obj)', function () {
  it('should format basic type', function () {
    const str = format({ type: 'text/html' })
    assert.strictEqual(str, 'text/html')
  })

  it('should format type with suffix', function () {
    const str = format({ type: 'image/svg+xml' })
    assert.strictEqual(str, 'image/svg+xml')
  })

  it('should keep type case', function () {
    const str = format({ type: 'IMAGE/SVG+XML' })
    assert.strictEqual(str, 'IMAGE/SVG+XML')
  })

  it('should keep parameter case', function () {
    const str = format({
      type: 'text/html',
      parameters: { Charset: 'utf-8' }
    })
    assert.strictEqual(str, 'text/html; Charset=utf-8')
  })

  it('should keep duplicate parameters case', function () {
    const str = format({
      type: 'text/html',
      parameters: { Charset: 'utf-8', charset: 'iso-8859-1' }
    })
    assert.strictEqual(str, 'text/html; Charset=utf-8; charset=iso-8859-1')
  })

  it('should format type with parameter', function () {
    const str = format({
      type: 'text/html',
      parameters: { charset: 'utf-8' }
    })
    assert.strictEqual(str, 'text/html; charset=utf-8')
  })

  it('should format type with parameter that needs quotes', function () {
    const str = format({
      type: 'text/html',
      parameters: { foo: 'bar or "baz"' }
    })
    assert.strictEqual(str, 'text/html; foo="bar or \\"baz\\""')
  })

  it('should format type with parameter with empty value', function () {
    const str = format({
      type: 'text/html',
      parameters: { foo: '' }
    })
    assert.strictEqual(str, 'text/html; foo=""')
  })

  it('should format type with multiple parameters', function () {
    const str = format({
      type: 'text/html',
      parameters: { charset: 'utf-8', foo: 'bar', bar: 'baz' }
    })
    assert.strictEqual(str, 'text/html; charset=utf-8; foo=bar; bar=baz')
  })

  it('should reject invalid type', function () {
    const obj = { type: 'text/' }
    assert.throws(format.bind(null, obj), /Invalid type: text\//)
  })

  it('should reject invalid type with LWS', function () {
    const obj = { type: ' text/html' }
    assert.throws(format.bind(null, obj), /Invalid type:  text\/html/)
  })

  it('should reject invalid parameter name', function () {
    const obj = { type: 'image/svg', parameters: { 'foo/': 'bar' } }
    assert.throws(format.bind(null, obj), /Invalid parameter name: foo\//)
  })

  it('should reject invalid parameter value', function () {
    const obj = { type: 'image/svg', parameters: { foo: 'bar\u0000' } }
    assert.throws(format.bind(null, obj), /Invalid parameter value: bar\u0000/)
  })

  it('should quote parameter value containing HTAB', function () {
    const str = format({
      type: 'text/html',
      parameters: { foo: 'bar\tbaz' }
    })
    assert.strictEqual(str, 'text/html; foo="bar\tbaz"')
  })

  it('should reject parameter value containing vertical tab', function () {
    const obj = { type: 'text/html', parameters: { foo: 'bar\u000bbaz' } }
    assert.throws(format.bind(null, obj), /Invalid parameter value/)
  })
})
