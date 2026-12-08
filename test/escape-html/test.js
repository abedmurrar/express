'use strict'

// escape-html 1.0.3's test suite (upstream's test/index.js), from
// abedmurrar/escape-html's test/test.js, run with Vitest on lib/escape-html.

const assert = require('node:assert')
const escapeHtml = require('../../lib/escape-html')

describe('escapeHtml(string)', function () {
  describe('when string is undefined', function () {
    it('should return "undefined"', function () {
      assert.strictEqual(escapeHtml(undefined), 'undefined')
    })
  })

  describe('when string is null', function () {
    it('should return "null"', function () {
      assert.strictEqual(escapeHtml(null), 'null')
    })
  })

  describe('when string is a number', function () {
    it('should return stringified number', function () {
      assert.strictEqual(escapeHtml(42), '42')
    })
  })

  describe('when string is an object', function () {
    it('should return "[object Object]"', function () {
      assert.strictEqual(escapeHtml({}), '[object Object]')
    })
  })

  describe("when string contains '\"'", function () {
    describe('as only character', function () {
      it('should replace with "&quot;"', function () {
        assert.strictEqual(escapeHtml('"'), '&quot;')
      })
    })

    describe('as first character', function () {
      it('should replace with "&quot;"', function () {
        assert.strictEqual(escapeHtml('"bar'), '&quot;bar')
      })
    })

    describe('as last character', function () {
      it('should replace with "&quot;"', function () {
        assert.strictEqual(escapeHtml('foo"'), 'foo&quot;')
      })
    })

    describe('as middle character', function () {
      it('should replace with "&quot;"', function () {
        assert.strictEqual(escapeHtml('foo"bar'), 'foo&quot;bar')
      })
    })

    describe('multiple times', function () {
      it('should replace all occurrances with "&quot;"', function () {
        assert.strictEqual(escapeHtml('foo""bar'), 'foo&quot;&quot;bar')
      })
    })
  })

  describe('when string contains "&"', function () {
    describe('as only character', function () {
      it('should replace with "&amp;"', function () {
        assert.strictEqual(escapeHtml('&'), '&amp;')
      })
    })

    describe('as first character', function () {
      it('should replace with "&amp;"', function () {
        assert.strictEqual(escapeHtml('&bar'), '&amp;bar')
      })
    })

    describe('as last character', function () {
      it('should replace with "&amp;"', function () {
        assert.strictEqual(escapeHtml('foo&'), 'foo&amp;')
      })
    })

    describe('as middle character', function () {
      it('should replace with "&amp;"', function () {
        assert.strictEqual(escapeHtml('foo&bar'), 'foo&amp;bar')
      })
    })

    describe('multiple times', function () {
      it('should replace all occurrances with "&amp;"', function () {
        assert.strictEqual(escapeHtml('foo&&bar'), 'foo&amp;&amp;bar')
      })
    })
  })

  describe('when string contains "\'"', function () {
    describe('as only character', function () {
      it('should replace with "&#39;"', function () {
        assert.strictEqual(escapeHtml("'"), '&#39;')
      })
    })

    describe('as first character', function () {
      it('should replace with "&#39;"', function () {
        assert.strictEqual(escapeHtml("'bar"), '&#39;bar')
      })
    })

    describe('as last character', function () {
      it('should replace with "&#39;"', function () {
        assert.strictEqual(escapeHtml("foo'"), 'foo&#39;')
      })
    })

    describe('as middle character', function () {
      it('should replace with "&#39;"', function () {
        assert.strictEqual(escapeHtml("foo'bar"), 'foo&#39;bar')
      })
    })

    describe('multiple times', function () {
      it('should replace all occurrances with "&#39;"', function () {
        assert.strictEqual(escapeHtml("foo''bar"), 'foo&#39;&#39;bar')
      })
    })
  })

  describe('when string contains "<"', function () {
    describe('as only character', function () {
      it('should replace with "&lt;"', function () {
        assert.strictEqual(escapeHtml('<'), '&lt;')
      })
    })

    describe('as first character', function () {
      it('should replace with "&lt;"', function () {
        assert.strictEqual(escapeHtml('<bar'), '&lt;bar')
      })
    })

    describe('as last character', function () {
      it('should replace with "&lt;"', function () {
        assert.strictEqual(escapeHtml('foo<'), 'foo&lt;')
      })
    })

    describe('as middle character', function () {
      it('should replace with "&lt;"', function () {
        assert.strictEqual(escapeHtml('foo<bar'), 'foo&lt;bar')
      })
    })

    describe('multiple times', function () {
      it('should replace all occurrances with "&lt;"', function () {
        assert.strictEqual(escapeHtml('foo<<bar'), 'foo&lt;&lt;bar')
      })
    })
  })

  describe('when string contains ">"', function () {
    describe('as only character', function () {
      it('should replace with "&gt;"', function () {
        assert.strictEqual(escapeHtml('>'), '&gt;')
      })
    })

    describe('as first character', function () {
      it('should replace with "&gt;"', function () {
        assert.strictEqual(escapeHtml('>bar'), '&gt;bar')
      })
    })

    describe('as last character', function () {
      it('should replace with "&gt;"', function () {
        assert.strictEqual(escapeHtml('foo>'), 'foo&gt;')
      })
    })

    describe('as middle character', function () {
      it('should replace with "&gt;"', function () {
        assert.strictEqual(escapeHtml('foo>bar'), 'foo&gt;bar')
      })
    })

    describe('multiple times', function () {
      it('should replace all occurrances with "&gt;"', function () {
        assert.strictEqual(escapeHtml('foo>>bar'), 'foo&gt;&gt;bar')
      })
    })
  })

  describe('when escaped character mixed', function () {
    it('should escape all occurrances', function () {
      assert.strictEqual(escapeHtml('&foo <> bar "fizz" l\'a'), '&amp;foo &lt;&gt; bar &quot;fizz&quot; l&#39;a')
    })
  })
})

describe('escapeHtml(string) beyond the 1.0.3 suite', function () {
  // what 1.0.3 does, written down: which characters it escapes, and how it
  // turns a value that isn't a string into one

  it('should escape only the five characters', function () {
    let all = ''
    for (let code = 0; code < 0x80; code++) all += String.fromCharCode(code)
    const escaped = escapeHtml(all)
    assert.strictEqual(
      escaped,
      all
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
    )
    assert.strictEqual(escapeHtml('＜″\ud800😀'), '＜″\ud800😀')
  })

  it('should escape what is already escaped again', function () {
    assert.strictEqual(escapeHtml('&amp; &lt;'), '&amp;amp; &amp;lt;')
  })

  it('should return a string with nothing to escape as it is', function () {
    assert.strictEqual(escapeHtml(''), '')
    assert.strictEqual(escapeHtml('Hello, World!'), 'Hello, World!')
  })

  it('should turn other values into strings as `"" + value` does', function () {
    assert.strictEqual(escapeHtml(), 'undefined')
    assert.strictEqual(escapeHtml(-0), '0')
    assert.strictEqual(escapeHtml(10n), '10')
    assert.strictEqual(escapeHtml(true), 'true')
    assert.strictEqual(escapeHtml(['<a>', '&']), '&lt;a&gt;,&amp;')
    assert.strictEqual(escapeHtml(new String('"x"')), '&quot;x&quot;')
  })

  it("should call an object's valueOf before its toString", function () {
    const calls = []
    const value = {
      valueOf() {
        calls.push('valueOf')
        return '<v>'
      },
      toString() {
        calls.push('toString')
        return '<t>'
      }
    }
    assert.strictEqual(escapeHtml(value), '&lt;v&gt;')
    assert.deepStrictEqual(calls, ['valueOf'])
  })

  it('should call toString when valueOf returns an object', function () {
    const value = {
      valueOf() {
        return {}
      },
      toString() {
        return '&'
      }
    }
    assert.strictEqual(escapeHtml(value), '&amp;')
  })

  it('should call Symbol.toPrimitive with the hint "default"', function () {
    const hints = []
    const value = {
      [Symbol.toPrimitive](hint) {
        hints.push(hint)
        return "'"
      }
    }
    assert.strictEqual(escapeHtml(value), '&#39;')
    assert.deepStrictEqual(hints, ['default'])
  })

  it('should turn a date into a string with its toString', function () {
    const date = new Date(0)
    assert.strictEqual(escapeHtml(date), String(date))
  })

  it('should throw a TypeError for a Symbol', function () {
    assert.throws(() => escapeHtml(Symbol('x')), {
      name: 'TypeError',
      message: 'Cannot convert a Symbol value to a string'
    })
  })

  it('should throw a TypeError for an object with no way to become a string', function () {
    assert.throws(() => escapeHtml(Object.create(null)), {
      name: 'TypeError',
      message: 'Cannot convert object to primitive value'
    })
  })

  it('should throw what valueOf or toString throws', function () {
    const err = new Error('boom')
    assert.throws(
      () =>
        escapeHtml({
          toString() {
            throw err
          }
        }),
      (thrown) => thrown === err
    )
  })
})
