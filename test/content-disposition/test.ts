// content-disposition 2.0.1's own tests (src/parse.spec.ts, create.spec.ts
// and format.spec.ts), from abedmurrar/content-disposition's test/test.js,
// run with Vitest on lib/content-disposition. vitest's (chai's)
// assert.deepEqual ignores prototypes, and parse() returns `parameters`
// with a prototype that has none, so `deepEqual` copies such objects into
// plain ones before assert.deepStrictEqual.

import nodeAssert from 'node:assert'
import { create, format, parse } from '../../lib/content-disposition'

function plain(value) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(plain)
  const copy = {}
  for (const key of Object.keys(value)) copy[key] = plain(value[key])
  return copy
}

// typed, so TypeScript takes strictEqual as the assertion it is
const assert: {
  deepEqual: (actual: unknown, expected: unknown) => void
  strictEqual: typeof nodeAssert.strictEqual
  throws: typeof nodeAssert.throws
} = {
  deepEqual: (actual, expected) => nodeAssert.deepStrictEqual(plain(actual), plain(expected)),
  strictEqual: nodeAssert.strictEqual,
  throws: nodeAssert.throws
}

// --- src/parse.spec.ts ---

describe('parse(string)', function () {
  describe('with only type', function () {
    it('should parse quoted value leniently', function () {
      assert.deepEqual(parse('"attachment"'), {
        type: '"attachment"',
        parameters: {}
      })
    })

    it('should ignore trailing semicolon', function () {
      assert.deepEqual(parse('attachment;'), {
        type: 'attachment',
        parameters: {}
      })
    })

    it('should parse "attachment"', function () {
      assert.deepEqual(parse('attachment'), {
        type: 'attachment',
        parameters: {}
      })
    })

    it('should parse "inline"', function () {
      assert.deepEqual(parse('inline'), {
        type: 'inline',
        parameters: {}
      })
    })

    it('should parse "form-data"', function () {
      assert.deepEqual(parse('form-data'), {
        type: 'form-data',
        parameters: {}
      })
    })

    it('should parse with trailing LWS', function () {
      assert.deepEqual(parse('attachment \t '), {
        type: 'attachment',
        parameters: {}
      })
    })

    it('should normalize to lower-case', function () {
      assert.deepEqual(parse('ATTACHMENT'), {
        type: 'attachment',
        parameters: {}
      })
    })
  })

  describe('with parameters', function () {
    it('should ignore trailing semicolon', function () {
      assert.deepEqual(parse('attachment; filename="rates.pdf";'), {
        type: 'attachment',
        parameters: { filename: 'rates.pdf' }
      })
    })

    it('should preserve invalid parameter name', function () {
      assert.deepEqual(parse('attachment; filename@="rates.pdf"'), {
        type: 'attachment',
        parameters: { 'filename@': 'rates.pdf' }
      })
    })

    it('should treat missing parameter value as empty', function () {
      assert.deepEqual(parse('attachment; filename='), {
        type: 'attachment',
        parameters: { filename: '' }
      })
    })

    it('should preserve invalid parameter value', function () {
      assert.deepEqual(parse('attachment; filename=trolly,trains'), {
        type: 'attachment',
        parameters: { filename: 'trolly,trains' }
      })
    })

    it('should preserve otherwise invalid parameters', function () {
      assert.deepEqual(parse('attachment; filename=total/; foo=bar'), {
        type: 'attachment',
        parameters: { filename: 'total/', foo: 'bar' }
      })
    })

    it('should keep the first duplicate parameter', function () {
      assert.deepEqual(parse('attachment; filename=foo; filename=bar'), {
        type: 'attachment',
        parameters: { filename: 'foo' }
      })
    })

    it('should parse missing type leniently', function () {
      assert.deepEqual(parse('filename="plans.pdf"'), {
        type: 'filename="plans.pdf"',
        parameters: {}
      })
      assert.deepEqual(parse('; filename="plans.pdf"'), {
        type: '',
        parameters: { filename: 'plans.pdf' }
      })
    })

    it('should lower-case parameter name', function () {
      assert.deepEqual(parse('attachment; FILENAME="plans.pdf"'), {
        type: 'attachment',
        parameters: { filename: 'plans.pdf' }
      })
    })

    it('should parse quoted parameter value', function () {
      assert.deepEqual(parse('attachment; filename="plans.pdf"'), {
        type: 'attachment',
        parameters: { filename: 'plans.pdf' }
      })
    })

    it('should parse & unescape quoted value', function () {
      assert.deepEqual(parse('attachment; filename="the \\"plans\\".pdf"'), {
        type: 'attachment',
        parameters: { filename: 'the "plans".pdf' }
      })
    })

    it('should include all parameters', function () {
      assert.deepEqual(parse('attachment; filename="plans.pdf"; foo=bar'), {
        type: 'attachment',
        parameters: { filename: 'plans.pdf', foo: 'bar' }
      })
    })

    it('should parse parameters separated with any LWS', function () {
      assert.deepEqual(parse('attachment;filename="plans.pdf" \t;    \t\t foo=bar'), {
        type: 'attachment',
        parameters: { filename: 'plans.pdf', foo: 'bar' }
      })
    })

    it('should parse token filename', function () {
      assert.deepEqual(parse('attachment; filename=plans.pdf'), {
        type: 'attachment',
        parameters: { filename: 'plans.pdf' }
      })
    })

    it('should parse ISO-8859-1 filename', function () {
      assert.deepEqual(parse('attachment; filename="£ rates.pdf"'), {
        type: 'attachment',
        parameters: { filename: '£ rates.pdf' }
      })
    })
  })

  describe('with extended parameters', function () {
    it('should preserve quoted extended parameter value', function () {
      assert.deepEqual(parse('attachment; filename*="UTF-8\'\'%E2%82%AC%20rates.pdf"'), {
        type: 'attachment',
        parameters: { 'filename*': "UTF-8''%E2%82%AC%20rates.pdf" }
      })
    })

    it('should parse UTF-8 extended parameter value', function () {
      assert.deepEqual(parse("attachment; filename*=UTF-8''%E2%82%AC%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "UTF-8''%E2%82%AC%20rates.pdf"
        }
      })
    })

    it('should parse UTF8 extended parameter value', function () {
      assert.deepEqual(parse("attachment; filename*=utf8''%E2%82%AC%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "utf8''%E2%82%AC%20rates.pdf"
        }
      })
    })

    it('should parse UTF-8 extended parameter value', function () {
      assert.deepEqual(parse("attachment; filename*=UTF-8''%E2%82%AC%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "UTF-8''%E2%82%AC%20rates.pdf"
        }
      })
    })

    it('should ignore invalid percent-encodings in UTF-8 extended parameter value', function () {
      assert.deepEqual(parse("attachment; filename*=UTF-8''%E4%20rates.pdf"), {
        type: 'attachment',
        parameters: { 'filename*': "UTF-8''%E4%20rates.pdf" }
      })
    })

    it('should parse ISO-8859-1 extended parameter value', function () {
      assert.deepEqual(parse("attachment; filename*=ISO-8859-1''%A3%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '£ rates.pdf',
          'filename*': "ISO-8859-1''%A3%20rates.pdf"
        }
      })
    })

    it('should retain invalid latin1 bytes in ISO-8859-1 extended parameter value', function () {
      assert.deepEqual(parse("attachment; filename*=ISO-8859-1''%82%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '\x82 rates.pdf',
          'filename*': "ISO-8859-1''%82%20rates.pdf"
        }
      })
    })

    it('should parse iso-8859-1 extended parameter value containing ASCII only', function () {
      assert.deepEqual(parse("attachment; filename*=ISO-8859-1''ABC.pdf"), {
        type: 'attachment',
        parameters: {
          filename: 'ABC.pdf',
          'filename*': "ISO-8859-1''ABC.pdf"
        }
      })
    })

    it('should not be case-sensitive for charset', function () {
      assert.deepEqual(parse("attachment; filename*=utf-8''%E2%82%AC%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "utf-8''%E2%82%AC%20rates.pdf"
        }
      })
    })

    it('should preserve unsupported charset as the original parameter', function () {
      assert.deepEqual(parse("attachment; filename*=ISO-8859-2''%A4%20rates.pdf"), {
        type: 'attachment',
        parameters: { 'filename*': "ISO-8859-2''%A4%20rates.pdf" }
      })
    })

    it('should parse with embedded language', function () {
      assert.deepEqual(parse("attachment; filename*=UTF-8'en'%E2%82%AC%20rates.pdf"), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "UTF-8'en'%E2%82%AC%20rates.pdf"
        }
      })
    })

    it('should prefer extended parameter value', function () {
      assert.deepEqual(parse('attachment; filename="EURO rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf'), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "UTF-8''%E2%82%AC%20rates.pdf"
        }
      })
      assert.deepEqual(parse('attachment; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf; filename="EURO rates.pdf"'), {
        type: 'attachment',
        parameters: {
          filename: '€ rates.pdf',
          'filename*': "UTF-8''%E2%82%AC%20rates.pdf"
        }
      })
    })

    it('should keep the first duplicate extended filename', function () {
      assert.deepEqual(parse("attachment; filename*=UTF-8''first.html; filename*=UTF-8''second.html"), {
        type: 'attachment',
        parameters: {
          filename: 'first.html',
          'filename*': "UTF-8''first.html"
        }
      })
    })

    it('should not decode a second duplicate extended filename when the first cannot be decoded', function () {
      assert.deepEqual(parse("attachment; filename*=UTF-8''%E4%20rates.pdf; filename*=UTF-8''second.html"), {
        type: 'attachment',
        parameters: { 'filename*': "UTF-8''%E4%20rates.pdf" }
      })
    })

    it('should keep fallback filename when extended parameter cannot be decoded', function () {
      assert.deepEqual(parse('attachment; filename="EURO rates.pdf"; filename*=ISO-8859-2\'\'%A4%20rates.pdf'), {
        type: 'attachment',
        parameters: {
          filename: 'EURO rates.pdf',
          'filename*': "ISO-8859-2''%A4%20rates.pdf"
        }
      })
    })

    describe('when "extended" option is false', function () {
      it('should preserve extended parameter value without decoding', function () {
        assert.deepEqual(
          parse("attachment; filename*=UTF-8''%E2%82%AC%20rates.pdf", {
            extended: false
          }),
          {
            type: 'attachment',
            parameters: { 'filename*': "UTF-8''%E2%82%AC%20rates.pdf" }
          }
        )
      })

      it('should preserve both fallback and extended parameter values', function () {
        assert.deepEqual(
          parse('attachment; filename="EURO rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf', { extended: false }),
          {
            type: 'attachment',
            parameters: {
              filename: 'EURO rates.pdf',
              'filename*': "UTF-8''%E2%82%AC%20rates.pdf"
            }
          }
        )
      })
    })
  })

  describe('from TC 2231', function () {
    describe('Disposition-Type Inline', function () {
      it('should parse "inline"', function () {
        assert.deepEqual(parse('inline'), {
          type: 'inline',
          parameters: {}
        })
      })

      it('should parse ""inline"" leniently', function () {
        assert.deepEqual(parse('"inline"'), {
          type: '"inline"',
          parameters: {}
        })
      })

      it('should parse "inline; filename="foo.html""', function () {
        assert.deepEqual(parse('inline; filename="foo.html"'), {
          type: 'inline',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should parse "inline; filename="Not an attachment!""', function () {
        assert.deepEqual(parse('inline; filename="Not an attachment!"'), {
          type: 'inline',
          parameters: { filename: 'Not an attachment!' }
        })
      })

      it('should parse "inline; filename="foo.pdf""', function () {
        assert.deepEqual(parse('inline; filename="foo.pdf"'), {
          type: 'inline',
          parameters: { filename: 'foo.pdf' }
        })
      })
    })

    describe('Disposition-Type Attachment', function () {
      it('should parse "attachment"', function () {
        assert.deepEqual(parse('attachment'), {
          type: 'attachment',
          parameters: {}
        })
      })

      it('should parse ""attachment"" leniently', function () {
        assert.deepEqual(parse('"attachment"'), {
          type: '"attachment"',
          parameters: {}
        })
      })

      it('should parse "ATTACHMENT"', function () {
        assert.deepEqual(parse('ATTACHMENT'), {
          type: 'attachment',
          parameters: {}
        })
      })

      it('should parse "attachment; filename="foo.html""', function () {
        assert.deepEqual(parse('attachment; filename="foo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should parse "attachment; filename="0000000000111111111122222""', function () {
        assert.deepEqual(parse('attachment; filename="0000000000111111111122222"'), {
          type: 'attachment',
          parameters: { filename: '0000000000111111111122222' }
        })
      })

      it('should parse "attachment; filename="00000000001111111111222222222233333""', function () {
        assert.deepEqual(parse('attachment; filename="00000000001111111111222222222233333"'), {
          type: 'attachment',
          parameters: { filename: '00000000001111111111222222222233333' }
        })
      })

      it('should parse "attachment; filename="f\\oo.html""', function () {
        assert.deepEqual(parse('attachment; filename="f\\oo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should parse "attachment; filename="\\"quoting\\" tested.html""', function () {
        assert.deepEqual(parse('attachment; filename="\\"quoting\\" tested.html"'), {
          type: 'attachment',
          parameters: { filename: '"quoting" tested.html' }
        })
      })

      it('should parse "attachment; filename="Here\'s a semicolon;.html""', function () {
        assert.deepEqual(parse('attachment; filename="Here\'s a semicolon;.html"'), {
          type: 'attachment',
          parameters: { filename: "Here's a semicolon;.html" }
        })
      })

      it('should parse "attachment; foo="bar"; filename="foo.html""', function () {
        assert.deepEqual(parse('attachment; foo="bar"; filename="foo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html', foo: 'bar' }
        })
      })

      it('should parse "attachment; foo="\\"\\\\";filename="foo.html""', function () {
        assert.deepEqual(parse('attachment; foo="\\"\\\\";filename="foo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html', foo: '"\\' }
        })
      })

      it('should parse "attachment; FILENAME="foo.html""', function () {
        assert.deepEqual(parse('attachment; FILENAME="foo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should parse "attachment; filename=foo.html"', function () {
        assert.deepEqual(parse('attachment; filename=foo.html'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should preserve commas in token values', function () {
        assert.deepEqual(parse('attachment; filename=foo,bar.html'), {
          type: 'attachment',
          parameters: { filename: 'foo,bar.html' }
        })
      })

      it('should ignore trailing semicolon after value', function () {
        assert.deepEqual(parse('attachment; filename=foo.html ;'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should skip empty parameter slots', function () {
        assert.deepEqual(parse('attachment; ;filename=foo'), {
          type: 'attachment',
          parameters: { filename: 'foo' }
        })
      })

      it('should preserve spaces in token values', function () {
        assert.deepEqual(parse('attachment; filename=foo bar.html'), {
          type: 'attachment',
          parameters: { filename: 'foo bar.html' }
        })
      })

      it("should parse \"attachment; filename='foo.bar'", function () {
        assert.deepEqual(parse("attachment; filename='foo.bar'"), {
          type: 'attachment',
          parameters: { filename: "'foo.bar'" }
        })
      })

      it('should parse "attachment; filename="foo-ä.html""', function () {
        assert.deepEqual(parse('attachment; filename="foo-ä.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo-ä.html' }
        })
      })

      it('should parse "attachment; filename="foo-Ã¤.html""', function () {
        assert.deepEqual(parse('attachment; filename="foo-Ã¤.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo-Ã¤.html' }
        })
      })

      it('should parse "attachment; filename="foo-%41.html""', function () {
        assert.deepEqual(parse('attachment; filename="foo-%41.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo-%41.html' }
        })
      })

      it('should parse "attachment; filename="50%.html""', function () {
        assert.deepEqual(parse('attachment; filename="50%.html"'), {
          type: 'attachment',
          parameters: { filename: '50%.html' }
        })
      })

      it('should parse "attachment; filename="foo-%\\41.html""', function () {
        assert.deepEqual(parse('attachment; filename="foo-%\\41.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo-%41.html' }
        })
      })

      it('should parse "attachment; name="foo-%41.html""', function () {
        assert.deepEqual(parse('attachment; name="foo-%41.html"'), {
          type: 'attachment',
          parameters: { name: 'foo-%41.html' }
        })
      })

      it('should parse "attachment; filename="ä-%41.html""', function () {
        assert.deepEqual(parse('attachment; filename="ä-%41.html"'), {
          type: 'attachment',
          parameters: { filename: 'ä-%41.html' }
        })
      })

      it('should parse "attachment; filename="foo-%c3%a4-%e2%82%ac.html""', function () {
        assert.deepEqual(parse('attachment; filename="foo-%c3%a4-%e2%82%ac.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo-%c3%a4-%e2%82%ac.html' }
        })
      })

      it('should parse "attachment; filename ="foo.html""', function () {
        assert.deepEqual(parse('attachment; filename ="foo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should keep the first duplicate quoted filename', function () {
        assert.deepEqual(parse('attachment; filename="foo.html"; filename="bar.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should preserve bracket characters in token values', function () {
        assert.deepEqual(parse('attachment; filename=foo[1](2).html'), {
          type: 'attachment',
          parameters: { filename: 'foo[1](2).html' }
        })
      })

      it('should preserve latin1 token values', function () {
        assert.deepEqual(parse('attachment; filename=foo-ä.html'), {
          type: 'attachment',
          parameters: { filename: 'foo-ä.html' }
        })
      })

      it('should preserve mojibake token values', function () {
        assert.deepEqual(parse('attachment; filename=foo-Ã¤.html'), {
          type: 'attachment',
          parameters: { filename: 'foo-Ã¤.html' }
        })
      })

      it('should treat a bare parameter as the type', function () {
        assert.deepEqual(parse('filename=foo.html'), {
          type: 'filename=foo.html',
          parameters: {}
        })
      })

      it('should preserve invalid type token with parameters', function () {
        assert.deepEqual(parse('x=y; filename=foo.html'), {
          type: 'x=y',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should stop at the first recoverable parameter after a quoted type', function () {
        assert.deepEqual(parse('"foo; filename=bar;baz"; filename=qux'), {
          type: '"foo',
          parameters: { filename: 'bar' }
        })
      })

      it('should preserve commas in a malformed type token', function () {
        assert.deepEqual(parse('filename=foo.html, filename=bar.html'), {
          type: 'filename=foo.html, filename=bar.html',
          parameters: {}
        })
      })

      it('should allow an empty type when parameters follow', function () {
        assert.deepEqual(parse('; filename=foo.html'), {
          type: '',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should preserve leading punctuation in the type', function () {
        assert.deepEqual(parse(': inline; attachment; filename=foo.html'), {
          type: ': inline',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should skip bare parameters without values', function () {
        assert.deepEqual(parse('inline; attachment; filename=foo.html'), {
          type: 'inline',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should skip bare attachment parameters without values', function () {
        assert.deepEqual(parse('attachment; inline; filename=foo.html'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should ignore a suffix after a quoted filename', function () {
        assert.deepEqual(parse('attachment; filename="foo.html".txt'), {
          type: 'attachment',
          parameters: { filename: 'foo.html' }
        })
      })

      it('should treat an unterminated quoted as omitted', function () {
        assert.deepEqual(parse('attachment; filename="bar'), {
          type: 'attachment',
          parameters: {}
        })
      })

      it('should stop a token value at the next semicolon', function () {
        assert.deepEqual(parse('attachment; filename=foo"bar;baz"qux'), {
          type: 'attachment',
          parameters: { filename: 'foo"bar' }
        })
      })

      it('should preserve a comma-separated header fragment in the first value', function () {
        assert.deepEqual(parse('attachment; filename=foo.html, attachment; filename=bar.html'), {
          type: 'attachment',
          parameters: { filename: 'foo.html, attachment' }
        })
      })

      it('should keep an unseparated parameter assignment inside the value', function () {
        assert.deepEqual(parse('attachment; foo=foo filename=bar'), {
          type: 'attachment',
          parameters: { foo: 'foo filename=bar' }
        })
      })

      it('should keep trailing assignments inside the filename value', function () {
        assert.deepEqual(parse('attachment; filename=bar foo=foo'), {
          type: 'attachment',
          parameters: { filename: 'bar foo=foo' }
        })
      })

      it('should treat missing semicolon after the type as part of the type', function () {
        assert.deepEqual(parse('attachment filename=bar'), {
          type: 'attachment filename=bar',
          parameters: {}
        })
      })

      it('should keep the first malformed type segment', function () {
        assert.deepEqual(parse('filename=foo.html; attachment'), {
          type: 'filename=foo.html',
          parameters: {}
        })
      })

      it('should parse "attachment; xfilename=foo.html"', function () {
        assert.deepEqual(parse('attachment; xfilename=foo.html'), {
          type: 'attachment',
          parameters: { xfilename: 'foo.html' }
        })
      })

      it('should parse "attachment; filename="/foo.html""', function () {
        assert.deepEqual(parse('attachment; filename="/foo.html"'), {
          type: 'attachment',
          parameters: { filename: '/foo.html' }
        })
      })

      it('should parse "attachment; filename="\\\\foo.html""', function () {
        assert.deepEqual(parse('attachment; filename="\\\\foo.html"'), {
          type: 'attachment',
          parameters: { filename: '\\foo.html' }
        })
      })
    })

    describe('Additional Parameters', function () {
      it('should parse "attachment; creation-date="Wed, 12 Feb 1997 16:29:51 -0500""', function () {
        assert.deepEqual(parse('attachment; creation-date="Wed, 12 Feb 1997 16:29:51 -0500"'), {
          type: 'attachment',
          parameters: { 'creation-date': 'Wed, 12 Feb 1997 16:29:51 -0500' }
        })
      })

      it('should parse "attachment; modification-date="Wed, 12 Feb 1997 16:29:51 -0500""', function () {
        assert.deepEqual(parse('attachment; modification-date="Wed, 12 Feb 1997 16:29:51 -0500"'), {
          type: 'attachment',
          parameters: {
            'modification-date': 'Wed, 12 Feb 1997 16:29:51 -0500'
          }
        })
      })
    })

    describe('Disposition-Type Extension', function () {
      it('should parse "foobar"', function () {
        assert.deepEqual(parse('foobar'), {
          type: 'foobar',
          parameters: {}
        })
      })

      it('should parse "attachment; example="filename=example.txt""', function () {
        assert.deepEqual(parse('attachment; example="filename=example.txt"'), {
          type: 'attachment',
          parameters: { example: 'filename=example.txt' }
        })
      })
    })

    describe('RFC 8187 Encoding: Character Sets', function () {
      it('should parse "attachment; filename*=iso-8859-1\'\'foo-%E4.html"', function () {
        assert.deepEqual(parse("attachment; filename*=iso-8859-1''foo-%E4.html"), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä.html',
            'filename*': "iso-8859-1''foo-%E4.html"
          }
        })
      })

      it('should parse "attachment; filename*=UTF-8\'\'foo-%c3%a4-%e2%82%ac.html"', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8''foo-%c3%a4-%e2%82%ac.html"), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä-€.html',
            'filename*': "UTF-8''foo-%c3%a4-%e2%82%ac.html"
          }
        })
      })

      it('should preserve extended values without a charset', function () {
        assert.deepEqual(parse("attachment; filename*=''foo-%c3%a4-%e2%82%ac.html"), {
          type: 'attachment',
          parameters: { 'filename*': "''foo-%c3%a4-%e2%82%ac.html" }
        })
      })

      it('should parse "attachment; filename*=UTF-8\'\'foo-a%cc%88.html"', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8''foo-a%cc%88.html"), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä.html',
            'filename*': "UTF-8''foo-a%cc%88.html"
          }
        })
      })

      it('should parse iso-8859-1 extended parameter value with invalid bytes', function () {
        assert.deepEqual(parse("attachment; filename*=iso-8859-1''foo-%c3%a4-%e2%82%ac.html"), {
          type: 'attachment',
          parameters: {
            filename: 'foo-Ã¤-â\x82¬.html',
            'filename*': "iso-8859-1''foo-%c3%a4-%e2%82%ac.html"
          }
        })
      })

      it('should preserve spaces before the star in the parameter name', function () {
        assert.deepEqual(parse("attachment; filename *=UTF-8''foo-%c3%a4.html"), {
          type: 'attachment',
          parameters: {
            'filename ': 'foo-ä.html',
            'filename *': "UTF-8''foo-%c3%a4.html"
          }
        })
      })

      it('should parse "attachment; filename*= UTF-8\'\'foo-%c3%a4.html"', function () {
        assert.deepEqual(parse("attachment; filename*= UTF-8''foo-%c3%a4.html"), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä.html',
            'filename*': "UTF-8''foo-%c3%a4.html"
          }
        })
      })

      it('should parse "attachment; filename* =UTF-8\'\'foo-%c3%a4.html"', function () {
        assert.deepEqual(parse("attachment; filename* =UTF-8''foo-%c3%a4.html"), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä.html',
            'filename*': "UTF-8''foo-%c3%a4.html"
          }
        })
      })

      it('should preserve quoted UTF-8 extended values verbatim', function () {
        assert.deepEqual(parse('attachment; filename*="UTF-8\'\'foo-%c3%a4.html"'), {
          type: 'attachment',
          parameters: { 'filename*': "UTF-8''foo-%c3%a4.html" }
        })
      })

      it('should preserve quoted extended values without charset verbatim', function () {
        assert.deepEqual(parse('attachment; filename*="foo%20bar.html"'), {
          type: 'attachment',
          parameters: { 'filename*': 'foo%20bar.html' }
        })
      })

      it('should preserve extended values without both apostrophes', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8'foo-%c3%a4.html"), {
          type: 'attachment',
          parameters: { 'filename*': "UTF-8'foo-%c3%a4.html" }
        })
      })

      it('should ignore malformed trailing percent escapes', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8''foo%"), {
          type: 'attachment',
          parameters: { 'filename*': "UTF-8''foo%" }
        })
      })

      it('should ignore malformed percent escapes inside the value', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8''f%oo.html"), {
          type: 'attachment',
          parameters: { 'filename*': "UTF-8''f%oo.html" }
        })
      })

      it('should parse "attachment; filename*=UTF-8\'\'A-%2541.html"', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8''A-%2541.html"), {
          type: 'attachment',
          parameters: {
            filename: 'A-%41.html',
            'filename*': "UTF-8''A-%2541.html"
          }
        })
      })

      it('should parse "attachment; filename*=UTF-8\'\'%5cfoo.html"', function () {
        assert.deepEqual(parse("attachment; filename*=UTF-8''%5cfoo.html"), {
          type: 'attachment',
          parameters: {
            filename: '\\foo.html',
            'filename*': "UTF-8''%5cfoo.html"
          }
        })
      })
    })

    describe('RFC2231 Encoding: Continuations', function () {
      it('should parse "attachment; filename*0="foo."; filename*1="html""', function () {
        assert.deepEqual(parse('attachment; filename*0="foo."; filename*1="html"'), {
          type: 'attachment',
          parameters: { 'filename*0': 'foo.', 'filename*1': 'html' }
        })
      })

      it('should parse "attachment; filename*0="foo"; filename*1="\\b\\a\\r.html""', function () {
        assert.deepEqual(parse('attachment; filename*0="foo"; filename*1="\\b\\a\\r.html"'), {
          type: 'attachment',
          parameters: { 'filename*0': 'foo', 'filename*1': 'bar.html' }
        })
      })

      it('should parse "attachment; filename*0*=UTF-8\'\'foo-%c3%a4; filename*1=".html""', function () {
        assert.deepEqual(parse('attachment; filename*0*=UTF-8\'\'foo-%c3%a4; filename*1=".html"'), {
          type: 'attachment',
          parameters: {
            'filename*0': 'foo-ä',
            'filename*0*': "UTF-8''foo-%c3%a4",
            'filename*1': '.html'
          }
        })
      })

      it('should parse "attachment; filename*0="foo"; filename*01="bar""', function () {
        assert.deepEqual(parse('attachment; filename*0="foo"; filename*01="bar"'), {
          type: 'attachment',
          parameters: { 'filename*0': 'foo', 'filename*01': 'bar' }
        })
      })

      it('should parse "attachment; filename*0="foo"; filename*2="bar""', function () {
        assert.deepEqual(parse('attachment; filename*0="foo"; filename*2="bar"'), {
          type: 'attachment',
          parameters: { 'filename*0': 'foo', 'filename*2': 'bar' }
        })
      })

      it('should parse "attachment; filename*1="foo."; filename*2="html""', function () {
        assert.deepEqual(parse('attachment; filename*1="foo."; filename*2="html"'), {
          type: 'attachment',
          parameters: { 'filename*1': 'foo.', 'filename*2': 'html' }
        })
      })

      it('should parse "attachment; filename*1="bar"; filename*0="foo""', function () {
        assert.deepEqual(parse('attachment; filename*1="bar"; filename*0="foo"'), {
          type: 'attachment',
          parameters: { 'filename*1': 'bar', 'filename*0': 'foo' }
        })
      })
    })

    describe('RFC2231 Encoding: Fallback Behaviour', function () {
      it('should parse "attachment; filename="foo-ae.html"; filename*=UTF-8\'\'foo-%c3%a4.html"', function () {
        assert.deepEqual(parse('attachment; filename="foo-ae.html"; filename*=UTF-8\'\'foo-%c3%a4.html'), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä.html',
            'filename*': "UTF-8''foo-%c3%a4.html"
          }
        })
      })

      it('should parse "attachment; filename*=UTF-8\'\'foo-%c3%a4.html; filename="foo-ae.html"', function () {
        assert.deepEqual(parse('attachment; filename*=UTF-8\'\'foo-%c3%a4.html; filename="foo-ae.html"'), {
          type: 'attachment',
          parameters: {
            filename: 'foo-ä.html',
            'filename*': "UTF-8''foo-%c3%a4.html"
          }
        })
      })

      it("should parse \"attachment; filename*0*=ISO-8859-15''euro-sign%3d%a4; filename*=ISO-8859-1''currency-sign%3d%a4", function () {
        assert.deepEqual(
          parse("attachment; filename*0*=ISO-8859-15''euro-sign%3d%a4; filename*=ISO-8859-1''currency-sign%3d%a4"),
          {
            type: 'attachment',
            parameters: {
              filename: 'currency-sign=¤',
              'filename*': "ISO-8859-1''currency-sign%3d%a4",
              'filename*0*': "ISO-8859-15''euro-sign%3d%a4"
            }
          }
        )
      })

      it('should parse "attachment; foobar=x; filename="foo.html"', function () {
        assert.deepEqual(parse('attachment; foobar=x; filename="foo.html"'), {
          type: 'attachment',
          parameters: { filename: 'foo.html', foobar: 'x' }
        })
      })
    })

    describe('RFC2047 Encoding', function () {
      it('should preserve RFC2047-looking token values', function () {
        assert.deepEqual(parse('attachment; filename==?ISO-8859-1?Q?foo-=E4.html?='), {
          type: 'attachment',
          parameters: { filename: '=?ISO-8859-1?Q?foo-=E4.html?=' }
        })
      })

      it('should parse "attachment; filename="=?ISO-8859-1?Q?foo-=E4.html?=""', function () {
        assert.deepEqual(parse('attachment; filename="=?ISO-8859-1?Q?foo-=E4.html?="'), {
          type: 'attachment',
          parameters: { filename: '=?ISO-8859-1?Q?foo-=E4.html?=' }
        })
      })
    })
  })
})

describe('parse(string, options)', function () {
  describe('with "multipart" option', function () {
    it('should parse browser multipart field names and filenames', function () {
      assert.deepEqual(
        parse('form-data; name="upload"; filename="the %22plans%22.pdf"', {
          multipart: true
        }),
        {
          type: 'form-data',
          parameters: { name: 'upload', filename: 'the "plans".pdf' }
        }
      )
    })

    it('should decode new line characters', function () {
      assert.deepEqual(
        parse('form-data; name="upload"; filename="foo%0abar%0d.txt"', {
          multipart: true
        }),
        {
          type: 'form-data',
          parameters: { name: 'upload', filename: 'foo\nbar\r.txt' }
        }
      )
    })

    it('should decode uppercase line feed escapes', function () {
      assert.deepEqual(
        parse('form-data; name="upload"; filename="foo%0Abar%0D.txt"', {
          multipart: true
        }),
        {
          type: 'form-data',
          parameters: { name: 'upload', filename: 'foo\nbar\r.txt' }
        }
      )
    })

    it('should handle incomplete percent escapes', function () {
      assert.deepEqual(
        parse('form-data; name="upload"; filename="foo%2"', {
          multipart: true
        }),
        {
          type: 'form-data',
          parameters: { name: 'upload', filename: 'foo%2' }
        }
      )
    })

    it('should preserve Unicode values', function () {
      assert.deepEqual(
        parse('form-data; name="upload"; filename="€ rates.pdf"', {
          multipart: true
        }),
        {
          type: 'form-data',
          parameters: { name: 'upload', filename: '€ rates.pdf' }
        }
      )
    })

    it('should not decode other percent escapes', function () {
      assert.deepEqual(
        parse('form-data; name="foo%20bar"; filename="foo%41bar.txt"', {
          multipart: true
        }),
        {
          type: 'form-data',
          parameters: { name: 'foo%20bar', filename: 'foo%41bar.txt' }
        }
      )
    })

    it('should roundtrip percent escapes', function () {
      assert.deepEqual(
        parse(
          format({
            type: 'form-data',
            parameters: { name: 'foo\nbar', filename: '"foo\rbar".txt' }
          }),
          {
            multipart: true
          }
        ),
        {
          type: 'form-data',
          parameters: {
            name: 'foo\nbar',
            'name*': "UTF-8''foo%0Abar",
            filename: '"foo\rbar".txt',
            'filename*': "UTF-8''%22foo%0Dbar%22.txt"
          }
        }
      )
    })
  })
})

// --- src/create.spec.ts ---

describe('create()', function () {
  it('should create an attachment header', function () {
    assert.strictEqual(create(), 'attachment')
  })
})

describe('create(filename)', function () {
  it('should create a header with file name', function () {
    assert.strictEqual(create('plans.pdf'), 'attachment; filename=plans.pdf')
  })

  it('should create a header with empty file name', function () {
    assert.strictEqual(create(''), 'attachment; filename=""')
  })

  it('should preserve a posix path', function () {
    assert.strictEqual(create('/path/to/plans.pdf'), 'attachment; filename="/path/to/plans.pdf"')
  })

  it('should preserve a windows path', function () {
    assert.strictEqual(create('\\path\\to\\plans.pdf'), 'attachment; filename="\\\\path\\\\to\\\\plans.pdf"')
  })

  it('should preserve a windows path with drive letter', function () {
    assert.strictEqual(create('C:\\path\\to\\plans.pdf'), 'attachment; filename="C:\\\\path\\\\to\\\\plans.pdf"')
  })

  it('should preserve a posix path with trailing slash', function () {
    assert.strictEqual(create('/path/to/plans.pdf/'), 'attachment; filename="/path/to/plans.pdf/"')
  })

  it('should preserve a windows path with trailing slash', function () {
    assert.strictEqual(create('\\path\\to\\plans.pdf\\'), 'attachment; filename="\\\\path\\\\to\\\\plans.pdf\\\\"')
  })

  it('should preserve a windows path with drive letter and trailing slash', function () {
    assert.strictEqual(create('C:\\path\\to\\plans.pdf\\'), 'attachment; filename="C:\\\\path\\\\to\\\\plans.pdf\\\\"')
  })

  it('should preserve a posix path with trailing slashes', function () {
    assert.strictEqual(create('/path/to/plans.pdf///'), 'attachment; filename="/path/to/plans.pdf///"')
  })

  it('should preserve a windows path with trailing slashes', function () {
    assert.strictEqual(
      create('\\path\\to\\plans.pdf\\\\\\'),
      'attachment; filename="\\\\path\\\\to\\\\plans.pdf\\\\\\\\\\\\"'
    )
  })

  it('should preserve a windows path with drive letter and trailing slashes', function () {
    assert.strictEqual(
      create('C:\\path\\to\\plans.pdf\\\\\\'),
      'attachment; filename="C:\\\\path\\\\to\\\\plans.pdf\\\\\\\\\\\\"'
    )
  })

  describe('when "filename" is US-ASCII', function () {
    it('should only include filename parameter', function () {
      assert.strictEqual(create('plans.pdf'), 'attachment; filename=plans.pdf')
    })

    it('should escape quotes', function () {
      assert.strictEqual(create('the "plans".pdf'), 'attachment; filename="the \\"plans\\".pdf"')
    })
  })

  describe('when "filename" is not US-ASCII', function () {
    it('should include filename* parameter for ISO-8859-1', function () {
      assert.strictEqual(
        create('«plans».pdf'),
        'attachment; filename="?plans?.pdf"; filename*=UTF-8\'\'%C2%ABplans%C2%BB.pdf'
      )
    })

    it('should include filename* parameter for ISO-8859-1 with quotes', function () {
      assert.strictEqual(
        create('the "plans" (1µ).pdf'),
        'attachment; filename="the \\"plans\\" (1?).pdf"; filename*=UTF-8\'\'the%20%22plans%22%20%281%C2%B5%29.pdf'
      )
    })

    it('should include filename* parameter for latin characters with diacritics', function () {
      assert.strictEqual(create('foo-ä.html'), 'attachment; filename="foo-?.html"; filename*=UTF-8\'\'foo-%C3%A4.html')
    })
  })

  describe('when "filename" is Unicode', function () {
    it('should include filename* parameter', function () {
      assert.strictEqual(
        create('планы.pdf'),
        'attachment; filename="?????.pdf"; filename*=UTF-8\'\'%D0%BF%D0%BB%D0%B0%D0%BD%D1%8B.pdf'
      )
    })

    it('should include filename fallback', function () {
      assert.strictEqual(
        create('£ and € rates.pdf'),
        'attachment; filename="? and ? rates.pdf"; filename*=UTF-8\'\'%C2%A3%20and%20%E2%82%AC%20rates.pdf'
      )
      assert.strictEqual(
        create('€ rates.pdf'),
        'attachment; filename="? rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf'
      )
    })

    it('should encode special characters', function () {
      assert.strictEqual(
        create("€'*%().pdf"),
        "attachment; filename=\"?'*%().pdf\"; filename*=UTF-8''%E2%82%AC%27%2A%25%28%29.pdf"
      )
    })
  })

  describe('when "filename" contains hex escape', function () {
    it('should keep a simple filename', function () {
      assert.strictEqual(
        create('the%20plans.pdf'),
        "attachment; filename=the%20plans.pdf; filename*=UTF-8''the%2520plans.pdf"
      )
    })

    it('should handle Unicode', function () {
      assert.strictEqual(
        create('€%20£.pdf'),
        'attachment; filename="?%20?.pdf"; filename*=UTF-8\'\'%E2%82%AC%2520%C2%A3.pdf'
      )
    })
  })
})

describe('create(filename, options)', function () {
  describe('with "fallback" option', function () {
    it('should default to true', function () {
      assert.strictEqual(
        create('€ rates.pdf'),
        'attachment; filename="? rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf'
      )
    })

    describe('when "false"', function () {
      it('should not generate US-ASCII fallback', function () {
        assert.strictEqual(
          create('£ and € rates.pdf', { fallback: false }),
          "attachment; filename*=UTF-8''%C2%A3%20and%20%E2%82%AC%20rates.pdf"
        )
      })

      it('should not generate fallback for Unicode filename', function () {
        assert.strictEqual(
          create('планы.pdf', { fallback: false }),
          "attachment; filename*=UTF-8''%D0%BF%D0%BB%D0%B0%D0%BD%D1%8B.pdf"
        )
      })

      it('should not use filename for ISO-8859-1 filename', function () {
        assert.strictEqual(
          create('£ rates.pdf', { fallback: false }),
          "attachment; filename*=UTF-8''%C2%A3%20rates.pdf"
        )
      })
    })

    describe('when "true"', function () {
      it('should generate US-ASCII fallback', function () {
        assert.strictEqual(
          create('£ and € rates.pdf', { fallback: true }),
          'attachment; filename="? and ? rates.pdf"; filename*=UTF-8\'\'%C2%A3%20and%20%E2%82%AC%20rates.pdf'
        )
      })

      it('should generate fallback for ISO-8859-1 filename', function () {
        assert.strictEqual(
          create('£ rates.pdf', { fallback: true }),
          'attachment; filename="? rates.pdf"; filename*=UTF-8\'\'%C2%A3%20rates.pdf'
        )
      })
    })

    describe('when a string', function () {
      it('should require a US-ASCII string', function () {
        assert.throws(
          create.bind(null, '£ rates.pdf', {
            fallback: '£ rates.pdf'
          }),
          /fallback.*us-ascii/i
        )
      })

      it('should use as US-ASCII fallback', function () {
        assert.strictEqual(
          create('£ and € rates.pdf', {
            fallback: 'GBP and EURO rates.pdf'
          }),
          'attachment; filename="GBP and EURO rates.pdf"; filename*=UTF-8\'\'%C2%A3%20and%20%E2%82%AC%20rates.pdf'
        )
      })

      it('should use as fallback even when filename is not US-ASCII', function () {
        assert.strictEqual(
          create('"£ rates".pdf', { fallback: 'GBP rates.pdf' }),
          'attachment; filename="GBP rates.pdf"; filename*=UTF-8\'\'%22%C2%A3%20rates%22.pdf'
        )
      })

      it('should do nothing if equal to filename', function () {
        assert.strictEqual(create('plans.pdf', { fallback: 'plans.pdf' }), 'attachment; filename=plans.pdf')
      })

      it('should preserve a posix fallback path', function () {
        assert.strictEqual(
          create('€ rates.pdf', {
            fallback: '/path/to/EURO rates.pdf'
          }),
          'attachment; filename="/path/to/EURO rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf'
        )
      })

      it('should preserve a windows fallback path', function () {
        assert.strictEqual(
          create('€ rates.pdf', {
            fallback: '\\path\\to\\EURO rates.pdf'
          }),
          'attachment; filename="\\\\path\\\\to\\\\EURO rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf'
        )
      })

      it('should preserve a windows fallback path with drive letter', function () {
        assert.strictEqual(
          create('€ rates.pdf', {
            fallback: 'C:\\path\\to\\EURO rates.pdf'
          }),
          'attachment; filename="C:\\\\path\\\\to\\\\EURO rates.pdf"; filename*=UTF-8\'\'%E2%82%AC%20rates.pdf'
        )
      })

      it('should do nothing without filename option', function () {
        assert.strictEqual(create(undefined, { fallback: 'plans.pdf' }), 'attachment')
      })
    })
  })

  describe('with "type" option', function () {
    it('should default to attachment', function () {
      assert.strictEqual(create(), 'attachment')
    })

    it('should require a valid type', function () {
      assert.throws(create.bind(null, undefined, { type: 'invalid;type' }), /Invalid type: invalid;type/)
    })

    it('should create a header with inline type', function () {
      assert.strictEqual(create(undefined, { type: 'inline' }), 'inline')
    })

    it('should create a header with inline type & filename', function () {
      assert.strictEqual(create('plans.pdf', { type: 'inline' }), 'inline; filename=plans.pdf')
    })

    it('should preserve type casing', function () {
      assert.strictEqual(create(undefined, { type: 'INLINE' }), 'INLINE')
    })
  })
})

// --- src/format.spec.ts ---

describe('format(obj)', function () {
  it('should format a header with only type', function () {
    assert.strictEqual(format({ type: 'attachment' }), 'attachment')
  })

  it('should format token parameters without quotes', function () {
    assert.strictEqual(
      format({
        type: 'attachment',
        parameters: { filename: 'plans.pdf', foo: 'bar' }
      }),
      'attachment; filename=plans.pdf; foo=bar'
    )
  })

  it('should quote text parameter values', function () {
    assert.strictEqual(
      format({
        type: 'attachment',
        parameters: { filename: 'the plans.pdf' }
      }),
      'attachment; filename="the plans.pdf"'
    )
  })

  it('should quote empty parameter values', function () {
    assert.strictEqual(
      format({
        type: 'attachment',
        parameters: { filename: '' }
      }),
      'attachment; filename=""'
    )
  })

  it('should escape quotes and backslashes in quoted values', function () {
    assert.strictEqual(
      format({
        type: 'attachment',
        parameters: { filename: 'the "plans" \\.pdf' }
      }),
      'attachment; filename="the \\"plans\\" \\\\.pdf"'
    )
  })

  it('should quote ISO-8859-1 parameter values', function () {
    assert.strictEqual(
      format({
        type: 'attachment',
        parameters: { filename: '£ rates.pdf' }
      }),
      'attachment; filename="£ rates.pdf"'
    )
  })

  it('should encode Unicode parameter values as extended fields', function () {
    assert.strictEqual(
      format({
        type: 'attachment',
        parameters: { filename: '€ rates.pdf' }
      }),
      "attachment; filename*=UTF-8''%E2%82%AC%20rates.pdf"
    )
  })

  it('should maintain case sensitivity', function () {
    assert.strictEqual(
      format({
        type: 'Attachment',
        parameters: { Filename: 'Plans.pdf' }
      }),
      'Attachment; Filename=Plans.pdf'
    )
  })

  describe('with "extended" option', function () {
    it('should still format ISO-8859-1 parameter values when false', function () {
      assert.strictEqual(
        format(
          {
            type: 'attachment',
            parameters: { filename: '£ rates.pdf' }
          },
          { extended: false }
        ),
        'attachment; filename="£ rates.pdf"'
      )
    })

    it('should preserve pre-encoded extended parameter values when false', function () {
      assert.strictEqual(
        format(
          {
            type: 'attachment',
            parameters: { 'filename*': "UTF-8''%E2%82%AC%20rates.pdf" }
          },
          { extended: false }
        ),
        "attachment; filename*=UTF-8''%E2%82%AC%20rates.pdf"
      )
    })

    it('should throw for Unicode parameter values when false', function () {
      assert.throws(
        format.bind(
          null,
          {
            type: 'attachment',
            parameters: { filename: '€ rates.pdf' }
          },
          { extended: false }
        ),
        /invalid parameter value/i
      )
    })
  })

  it('should throw for missing type', function () {
    assert.throws(format.bind(null, {}), /invalid type/i)
  })

  it('should throw for invalid disposition type', function () {
    assert.throws(format.bind(null, { type: 'invalid type' }), /invalid type/i)
  })

  it('should throw for invalid parameter name', function () {
    assert.throws(
      format.bind(null, {
        type: 'attachment',
        parameters: { 'file name': 'plans.pdf' }
      }),
      /invalid parameter name/i
    )
  })
})

describe('format(obj, options)', function () {
  describe('with "multipart" option', function () {
    it('should quote token parameter values', function () {
      assert.strictEqual(
        format(
          {
            type: 'form-data',
            parameters: { name: 'file', filename: 'plans.pdf' }
          },
          { multipart: true }
        ),
        'form-data; name="file"; filename="plans.pdf"'
      )
    })

    it('should percent-escape quotes and newlines', function () {
      assert.strictEqual(
        format(
          {
            type: 'form-data',
            parameters: { name: 'a\r\nb', filename: 'the "plans".pdf' }
          },
          { multipart: true }
        ),
        'form-data; name="a%0D%0Ab"; filename="the %22plans%22.pdf"'
      )
    })

    it('should not use extended parameters for Unicode values', function () {
      assert.strictEqual(
        format(
          {
            type: 'form-data',
            parameters: { name: 'upload', filename: '€ rates.pdf' }
          },
          { multipart: true }
        ),
        'form-data; name="upload"; filename="€ rates.pdf"'
      )
    })

    it('should preserve backslashes without quoted-pair escaping', function () {
      assert.strictEqual(
        format(
          {
            type: 'form-data',
            parameters: { filename: '\\plans.pdf' }
          },
          { multipart: true }
        ),
        'form-data; filename="\\plans.pdf"'
      )
    })
  })
})
