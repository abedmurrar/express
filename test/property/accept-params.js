'use strict'

// Properties of the type-parameter parser behind res.format's keys
// (utils.normalizeType): without quotes it gives exactly what Express 5.3.0
// gives, and quoted values, which may hold ";", "=" and escaped characters,
// come back whole.

const assert = require('node:assert')
const fc = require('fast-check')
const ours = require('../../lib/utils')
const baseline = require('express-baseline/lib/utils')
const { check } = require('./support')

// Characters that matter to the parser, plus a few ordinary ones; no quote.
const unquoted = fc.string({
  unit: fc.constantFrom('a', 'b', 'q', '/', ';', '=', ' ', '.', '0', '5', '\\', '*', '+'),
  maxLength: 40
})

const token = fc.string({ unit: fc.constantFrom('a', 'b', 'x', '-', '1'), minLength: 1, maxLength: 6 })
// The inside of a quoted string: plain characters, ";", "=", spaces and
// quoted-pairs (a backslash and any character, including a quote or another
// backslash).
const quotedText = fc
  .array(fc.oneof(fc.constantFrom('a', ';', '=', ' ', 'q', '0'), fc.constantFrom('\\"', '\\\\', '\\;', '\\a')), {
    maxLength: 8
  })
  .map(function (parts) {
    return '"' + parts.join('') + '"'
  })
const param = fc.record({ key: token, value: fc.oneof(token, quotedText) })

describe('property: accept params', function () {
  it('matches Express 5.3.0 for a type with unquoted parameters', function () {
    check(
      fc.property(token, unquoted, function (type, rest) {
        const str = 'text/' + type + rest
        assert.deepStrictEqual(ours.normalizeType(str), baseline.normalizeType(str))
      })
    )
  })

  it('keeps every quoted value whole, and the quality outside quotes', function () {
    check(
      fc.property(
        fc.uniqueArray(param, { selector: (p) => p.key, maxLength: 5 }),
        fc.option(fc.constantFrom('0', '0.5', '1'), { nil: undefined }),
        fc.constantFrom(';', '; ', ' ;'),
        function (params, q, separator) {
          const parts = params.map(function (p) {
            return p.key + '=' + p.value
          })
          if (q !== undefined) parts.push('q=' + q)
          const str = 'text/plain' + parts.map((p) => separator + p).join('')

          const expected = {}
          params.forEach(function (p) {
            expected[p.key] = p.value
          })
          assert.deepStrictEqual(ours.normalizeType(str), {
            value: 'text/plain',
            quality: q === undefined ? 1 : Number(q),
            params: expected
          })
        }
      )
    )
  })
})
