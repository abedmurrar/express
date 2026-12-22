'use strict'

// cookie 0.7.2's own tests (test/serialize.js), from abedmurrar/cookie's
// test/serialize.js, run with Vitest on lib/cookie. Buffer comes from node:buffer
// in place of safe-buffer.
//
// 6.x: serialize() is cookie 2.0.2's stringifySetCookie (MIGRATING-6.md), so
// these expect 2.0.2's results and messages: wider names, values encoded
// only when they need it, maxAge a safe integer, and an expires year from
// 1601 to 9999. test/cookie/property.js compares with 2.0.2 itself.

const assert = require('node:assert')
const { Buffer } = require('node:buffer')

const cookie = require('../../lib/cookie')

describe('cookie.serialize(name, value)', function () {
  it('should serialize name and value', function () {
    assert.equal(cookie.serialize('foo', 'bar'), 'foo=bar')
  })

  it('should URL-encode value', function () {
    assert.equal(cookie.serialize('foo', 'bar +baz'), 'foo=bar%20%2Bbaz')
  })

  it('should leave a value of cookie-octets as it is', function () {
    assert.equal(cookie.serialize('foo', 'x@y.com'), 'foo=x@y.com')
    assert.equal(cookie.serialize('foo', 's:abc+/=.def'), 'foo=s:abc+/=.def')
    assert.equal(cookie.serialize('foo', 'j:[1]'), 'foo=j:[1]')
  })

  it('should URL-encode a value with %, so it reads back the same', function () {
    assert.equal(cookie.serialize('foo', '100%'), 'foo=100%25')
    assert.equal(cookie.parse(cookie.serialize('foo', '%41')).foo, '%41')
  })

  it('should serialize empty value', function () {
    assert.equal(cookie.serialize('foo', ''), 'foo=')
  })

  it('should serialize valid name', function () {
    const validNames = [
      'foo',
      'foo!bar',
      'foo#bar',
      'foo$bar',
      "foo'bar",
      'foo*bar',
      'foo+bar',
      'foo-bar',
      'foo.bar',
      'foo^bar',
      'foo_bar',
      'foo`bar',
      'foo|bar',
      'foo~bar',
      'foo7bar',
      'foo/foo',
      'foo,foo',
      'foo@foo',
      'foo[foo]',
      'foo?foo',
      'foo:foo',
      'foo{foo}',
      'foo"foo',
      'foo<script>foo'
    ]

    validNames.forEach(function (name) {
      assert.equal(cookie.serialize(name, 'baz'), name + '=baz')
    })
  })

  it('should throw for invalid name', function () {
    const invalidNames = ['', 'foo\n', 'foo\u280a', 'foo;foo', 'foo=foo', 'foo foo', 'foo\tfoo', 'foo\u007f']

    invalidNames.forEach(function (name) {
      assert.throws(
        cookie.serialize.bind(cookie, name, 'bar'),
        /cookie name is invalid/,
        'Expected an error for invalid name: ' + name
      )
    })
  })
})

describe('cookie.serialize(name, value, options)', function () {
  describe('with "domain" option', function () {
    it('should serialize valid domain', function () {
      const validDomains = [
        'example.com',
        'sub.example.com',
        '.example.com',
        'localhost',
        '.localhost',
        'my-site.org',
        'localhost'
      ]

      validDomains.forEach(function (domain) {
        assert.equal(cookie.serialize('foo', 'bar', { domain: domain }), 'foo=bar; Domain=' + domain)
      })
    })

    it('should throw for invalid domain', function () {
      const invalidDomains = [
        'example.com\n',
        'sub.example.com\u0000',
        'my site.org',
        'domain..com',
        'example.com; Path=/',
        'example.com /* inject a comment */'
      ]

      invalidDomains.forEach(function (domain) {
        assert.throws(
          cookie.serialize.bind(cookie, 'foo', 'bar', { domain: domain }),
          /cookie domain is invalid/,
          'Expected an error for invalid domain: ' + domain
        )
      })
    })
  })

  describe('with "encode" option', function () {
    it('should throw on non-function value', function () {
      assert.throws(cookie.serialize.bind(cookie, 'foo', 'bar', { encode: 42 }), TypeError)
    })

    it('should specify alternative value encoder', function () {
      assert.deepEqual(
        cookie.serialize('foo', 'bar', {
          encode: function (v) {
            return Buffer.from(v, 'utf8').toString('base64')
          }
        }),
        'foo=YmFy'
      )
    })

    it('should throw when returned value is invalid', function () {
      assert.throws(
        cookie.serialize.bind(cookie, 'foo', '+ \n', {
          encode: function (v) {
            return v
          }
        }),
        /cookie value is invalid/
      )
      assert.throws(
        cookie.serialize.bind(cookie, 'foo', 'foo bar', {
          encode: function (v) {
            return v
          }
        }),
        /cookie value is invalid/
      )
    })
  })

  describe('with "expires" option', function () {
    it('should throw on non-Date value', function () {
      assert.throws(cookie.serialize.bind(cookie, 'foo', 'bar', { expires: 42 }), TypeError)
    })

    it('should throw on invalid date', function () {
      assert.throws(
        cookie.serialize.bind(cookie, 'foo', 'bar', { expires: new Date(NaN) }),
        /cookie expires is invalid/
      )
    })

    it('should throw on a year before 1601 or after 9999', function () {
      for (const expires of [new Date(Date.UTC(1600, 11, 31, 23, 59, 59)), new Date(Date.UTC(10000, 0, 1))]) {
        assert.throws(cookie.serialize.bind(cookie, 'foo', 'bar', { expires: expires }), /cookie expires is invalid/)
      }
      assert.equal(
        cookie.serialize('foo', 'bar', { expires: new Date(Date.UTC(1601, 0, 1)) }),
        'foo=bar; Expires=Mon, 01 Jan 1601 00:00:00 GMT'
      )
    })

    it('should set expires to given date', function () {
      assert.equal(
        cookie.serialize('foo', 'bar', {
          expires: new Date(Date.UTC(2000, 11, 24, 10, 30, 59, 900))
        }),
        'foo=bar; Expires=Sun, 24 Dec 2000 10:30:59 GMT'
      )
    })
  })

  describe('with "httpOnly" option', function () {
    it('should include httpOnly flag when true', function () {
      assert.equal(cookie.serialize('foo', 'bar', { httpOnly: true }), 'foo=bar; HttpOnly')
    })

    it('should not include httpOnly flag when false', function () {
      assert.equal(cookie.serialize('foo', 'bar', { httpOnly: false }), 'foo=bar')
    })
  })

  describe('with "maxAge" option', function () {
    it('should throw when not a number', function () {
      assert.throws(function () {
        cookie.serialize('foo', 'bar', { maxAge: 'buzz' })
      }, /cookie maxAge is invalid/)
    })

    it('should throw when Infinity', function () {
      assert.throws(function () {
        cookie.serialize('foo', 'bar', { maxAge: Infinity })
      }, /cookie maxAge is invalid/)
    })

    it('should set max-age to value', function () {
      assert.equal(cookie.serialize('foo', 'bar', { maxAge: 1000 }), 'foo=bar; Max-Age=1000')
      assert.equal(cookie.serialize('foo', 'bar', { maxAge: 0 }), 'foo=bar; Max-Age=0')
      assert.equal(cookie.serialize('foo', 'bar', { maxAge: -1 }), 'foo=bar; Max-Age=-1')
    })

    // 6.x: 0.7.2 rounded down, took numeric strings, and left null out
    it('should throw for anything but a safe integer, null included', function () {
      for (const maxAge of ['1000', '0', 3.14, 3.99, 2 ** 53, null, NaN]) {
        assert.throws(
          function () {
            cookie.serialize('foo', 'bar', { maxAge: maxAge })
          },
          /cookie maxAge is invalid/,
          String(maxAge)
        )
      }
    })

    it('should not set when undefined', function () {
      assert.equal(cookie.serialize('foo', 'bar', { maxAge: undefined }), 'foo=bar')
    })
  })

  describe('with "partitioned" option', function () {
    it('should include partitioned flag when true', function () {
      assert.equal(cookie.serialize('foo', 'bar', { partitioned: true }), 'foo=bar; Partitioned')
    })

    it('should not include partitioned flag when false', function () {
      assert.equal(cookie.serialize('foo', 'bar', { partitioned: false }), 'foo=bar')
    })

    it('should not include partitioned flag when not defined', function () {
      assert.equal(cookie.serialize('foo', 'bar', {}), 'foo=bar')
    })
  })

  describe('with "path" option', function () {
    it('should serialize path', function () {
      const validPaths = [
        '/',
        '/login',
        '/foo.bar/baz',
        '/foo-bar',
        '/foo=bar?baz',
        '/foo"bar"',
        '/../foo/bar',
        '../foo/',
        './'
      ]

      validPaths.forEach(function (path) {
        assert.equal(
          cookie.serialize('foo', 'bar', { path: path }),
          'foo=bar; Path=' + path,
          'Expected serialized value for path: ' + path
        )
      })
    })

    it('should throw for invalid value', function () {
      const invalidPaths = [
        '/\n',
        '/foo\u0000',
        '/path/with\rnewline',
        '/; Path=/sensitive-data',
        '/login"><script>alert(1)</script>'
      ]

      invalidPaths.forEach(function (path) {
        assert.throws(
          cookie.serialize.bind(cookie, 'foo', 'bar', { path: path }),
          /cookie path is invalid/,
          'Expected an error for invalid path: ' + path
        )
      })
    })
  })

  describe('with "priority" option', function () {
    it('should throw on invalid priority', function () {
      assert.throws(function () {
        cookie.serialize('foo', 'bar', { priority: 'foo' })
      }, /cookie priority is invalid/)
    })

    it('should throw on non-string', function () {
      assert.throws(function () {
        cookie.serialize('foo', 'bar', { priority: 42 })
      }, /cookie priority is invalid/)
    })

    it('should set priority low', function () {
      assert.equal(cookie.serialize('foo', 'bar', { priority: 'Low' }), 'foo=bar; Priority=Low')
      assert.equal(cookie.serialize('foo', 'bar', { priority: 'loW' }), 'foo=bar; Priority=Low')
    })

    it('should set priority medium', function () {
      assert.equal(cookie.serialize('foo', 'bar', { priority: 'Medium' }), 'foo=bar; Priority=Medium')
      assert.equal(cookie.serialize('foo', 'bar', { priority: 'medium' }), 'foo=bar; Priority=Medium')
    })

    it('should set priority high', function () {
      assert.equal(cookie.serialize('foo', 'bar', { priority: 'High' }), 'foo=bar; Priority=High')
      assert.equal(cookie.serialize('foo', 'bar', { priority: 'HIGH' }), 'foo=bar; Priority=High')
    })
  })

  describe('with "sameSite" option', function () {
    it('should throw on invalid sameSite', function () {
      assert.throws(function () {
        cookie.serialize('foo', 'bar', { sameSite: 'foo' })
      }, /cookie sameSite is invalid/)
    })

    it('should set sameSite strict', function () {
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: 'Strict' }), 'foo=bar; SameSite=Strict')
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: 'strict' }), 'foo=bar; SameSite=Strict')
    })

    it('should set sameSite lax', function () {
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: 'Lax' }), 'foo=bar; SameSite=Lax')
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: 'lax' }), 'foo=bar; SameSite=Lax')
    })

    it('should set sameSite none', function () {
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: 'None' }), 'foo=bar; SameSite=None')
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: 'none' }), 'foo=bar; SameSite=None')
    })

    it('should set sameSite strict when true', function () {
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: true }), 'foo=bar; SameSite=Strict')
    })

    it('should not set sameSite when false', function () {
      assert.equal(cookie.serialize('foo', 'bar', { sameSite: false }), 'foo=bar')
    })
  })

  describe('with "secure" option', function () {
    it('should include secure flag when true', function () {
      assert.equal(cookie.serialize('foo', 'bar', { secure: true }), 'foo=bar; Secure')
    })

    it('should not include secure flag when false', function () {
      assert.equal(cookie.serialize('foo', 'bar', { secure: false }), 'foo=bar')
    })
  })
})
