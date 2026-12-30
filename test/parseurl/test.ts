// parseurl 1.3.3's test suite, from abedmurrar/parseurl's test/test.js, run
// with Vitest on lib/parseurl. Every Node.js the fork runs on
// has `url.Url`, so the fields a parse leaves empty are always null (1.3.3's
// tests expected undefined where there is no `url.Url`).

import assert from 'node:assert'
import url from 'node:url'
import parseurl from '../../lib/parseurl'

const URL_EMPTY_VALUE = null

describe('parseurl(req)', function () {
  it('should parse the requrst URL', function () {
    const req = createReq('/foo/bar')
    const url = parseurl(req)
    assert.strictEqual(url.host, URL_EMPTY_VALUE)
    assert.strictEqual(url.hostname, URL_EMPTY_VALUE)
    assert.strictEqual(url.href, '/foo/bar')
    assert.strictEqual(url.pathname, '/foo/bar')
    assert.strictEqual(url.port, URL_EMPTY_VALUE)
    assert.strictEqual(url.query, URL_EMPTY_VALUE)
    assert.strictEqual(url.search, URL_EMPTY_VALUE)
  })

  it('should parse with query string', function () {
    const req = createReq('/foo/bar?fizz=buzz')
    const url = parseurl(req)
    assert.strictEqual(url.host, URL_EMPTY_VALUE)
    assert.strictEqual(url.hostname, URL_EMPTY_VALUE)
    assert.strictEqual(url.href, '/foo/bar?fizz=buzz')
    assert.strictEqual(url.pathname, '/foo/bar')
    assert.strictEqual(url.port, URL_EMPTY_VALUE)
    assert.strictEqual(url.query, 'fizz=buzz')
    assert.strictEqual(url.search, '?fizz=buzz')
  })

  it('should parse a full URL', function () {
    const req = createReq('http://localhost:8888/foo/bar')
    const url = parseurl(req)
    assert.strictEqual(url.host, 'localhost:8888')
    assert.strictEqual(url.hostname, 'localhost')
    assert.strictEqual(url.href, 'http://localhost:8888/foo/bar')
    assert.strictEqual(url.pathname, '/foo/bar')
    assert.strictEqual(url.port, '8888')
    assert.strictEqual(url.query, URL_EMPTY_VALUE)
    assert.strictEqual(url.search, URL_EMPTY_VALUE)
  })

  it('should not choke on auth-looking URL', function () {
    const req = createReq('//todo@txt')
    assert.strictEqual(parseurl(req).pathname, '//todo@txt')
  })

  it('should return undefined missing url', function () {
    const req = createReq()
    const url = parseurl(req)
    assert.strictEqual(url, undefined)
  })

  describe('when using the same request', function () {
    it('should parse multiple times', function () {
      const req = createReq('/foo/bar')
      assert.strictEqual(parseurl(req).pathname, '/foo/bar')
      assert.strictEqual(parseurl(req).pathname, '/foo/bar')
      assert.strictEqual(parseurl(req).pathname, '/foo/bar')
    })

    it('should reflect url changes', function () {
      const req = createReq('/foo/bar')
      let url = parseurl(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      req.url = '/bar/baz'
      url = parseurl(req)
      assert.strictEqual(url._token, undefined)
      assert.strictEqual(parseurl(req).pathname, '/bar/baz')
    })

    it('should cache parsing', function () {
      const req = createReq('/foo/bar')
      let url = parseurl(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      url = parseurl(req)
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')
    })

    it('should cache parsing where href does not match', function () {
      const req = createReq('/foo/bar ')
      let url = parseurl(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      url = parseurl(req)
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')
    })
  })
})

describe('parseurl.original(req)', function () {
  it('should parse the request original URL', function () {
    const req = createReq('/foo/bar', '/foo/bar')
    const url = parseurl.original(req)
    assert.strictEqual(url.host, URL_EMPTY_VALUE)
    assert.strictEqual(url.hostname, URL_EMPTY_VALUE)
    assert.strictEqual(url.href, '/foo/bar')
    assert.strictEqual(url.pathname, '/foo/bar')
    assert.strictEqual(url.port, URL_EMPTY_VALUE)
    assert.strictEqual(url.query, URL_EMPTY_VALUE)
    assert.strictEqual(url.search, URL_EMPTY_VALUE)
  })

  it('should parse originalUrl when different', function () {
    const req = createReq('/bar', '/foo/bar')
    const url = parseurl.original(req)
    assert.strictEqual(url.host, URL_EMPTY_VALUE)
    assert.strictEqual(url.hostname, URL_EMPTY_VALUE)
    assert.strictEqual(url.href, '/foo/bar')
    assert.strictEqual(url.pathname, '/foo/bar')
    assert.strictEqual(url.port, URL_EMPTY_VALUE)
    assert.strictEqual(url.query, URL_EMPTY_VALUE)
    assert.strictEqual(url.search, URL_EMPTY_VALUE)
  })

  it('should parse req.url when originalUrl missing', function () {
    const req = createReq('/foo/bar')
    const url = parseurl.original(req)
    assert.strictEqual(url.host, URL_EMPTY_VALUE)
    assert.strictEqual(url.hostname, URL_EMPTY_VALUE)
    assert.strictEqual(url.href, '/foo/bar')
    assert.strictEqual(url.pathname, '/foo/bar')
    assert.strictEqual(url.port, URL_EMPTY_VALUE)
    assert.strictEqual(url.query, URL_EMPTY_VALUE)
    assert.strictEqual(url.search, URL_EMPTY_VALUE)
  })

  it('should return undefined missing req.url and originalUrl', function () {
    const req = createReq()
    const url = parseurl.original(req)
    assert.strictEqual(url, undefined)
  })

  describe('when using the same request', function () {
    it('should parse multiple times', function () {
      const req = createReq('/foo/bar', '/foo/bar')
      assert.strictEqual(parseurl.original(req).pathname, '/foo/bar')
      assert.strictEqual(parseurl.original(req).pathname, '/foo/bar')
      assert.strictEqual(parseurl.original(req).pathname, '/foo/bar')
    })

    it('should reflect changes', function () {
      const req = createReq('/foo/bar', '/foo/bar')
      let url = parseurl.original(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      req.originalUrl = '/bar/baz'
      url = parseurl.original(req)
      assert.strictEqual(url._token, undefined)
      assert.strictEqual(parseurl.original(req).pathname, '/bar/baz')
    })

    it('should cache parsing', function () {
      const req = createReq('/foo/bar', '/foo/bar')
      let url = parseurl.original(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      url = parseurl.original(req)
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')
    })

    it('should cache parsing if req.url changes', function () {
      const req = createReq('/foo/bar', '/foo/bar')
      let url = parseurl.original(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      req.url = '/baz'
      url = parseurl.original(req)
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')
    })

    it('should cache parsing where href does not match', function () {
      const req = createReq('/foo/bar ', '/foo/bar ')
      let url = parseurl.original(req)
      const val = Math.random()

      url._token = val
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')

      url = parseurl.original(req)
      assert.strictEqual(url._token, val)
      assert.strictEqual(url.pathname, '/foo/bar')
    })
  })
})

describe('parseurl(req) beyond the 1.3.3 suite', function () {
  // what 1.3.3 does on Node.js 22+, written down: the fast path and where it
  // hands over to url.parse(), the cache and when it is used, and errors

  it('should give url.parse() results on the fast path, plus _raw', function () {
    for (const str of ['/', '/foo/bar', '/foo/bar?', '/foo/bar?a=b', '/a?b?c', '/?', '/%20']) {
      const parsed = parseurl(createReq(str))
      assert.ok(parsed instanceof (url as any).Url)
      assert.deepStrictEqual({ ...parsed }, { ...url.parse(str), _raw: str })
    }
  })

  it('should not change backslashes or read hosts on the fast path, as url.parse() does', function () {
    const slashed = parseurl(createReq('/a\\b?c'))
    assert.strictEqual(slashed.pathname, '/a\\b')
    assert.strictEqual(slashed.search, '?c')
    assert.strictEqual(url.parse('/a\\b?c').pathname, '/a/b')
    const lone = parseurl(createReq('/\ud800'))
    assert.strictEqual(lone.pathname, '/\ud800')
    assert.strictEqual(parseurl(createReq('//todo@txt')).host, null)
  })

  it('should keep every ? after the first in the query', function () {
    // a short URL and a long one are read in two ways
    for (const path of ['/a', '/a/path/with/more/text']) {
      const parsed = parseurl(createReq(path + '?b?c'))
      assert.strictEqual(parsed.pathname, path)
      assert.strictEqual(parsed.query, 'b?c')
      assert.strictEqual(parsed.search, '?b?c')
    }
  })

  it('should hand paths with a hash or whitespace to url.parse()', function () {
    for (const ch of ['\t', '\n', '\f', '\r', ' ', '#', ' ', '﻿']) {
      for (const str of [
        '/foo' + ch + 'bar',
        '/foo?a' + ch + 'b',
        '/foo/with/more/text' + ch,
        '/foo/with/more?a' + ch + 'b'
      ]) {
        const parsed = parseurl(createReq(str))
        assert.deepStrictEqual({ ...parsed }, { ...url.parse(str), _raw: str })
      }
    }
    assert.strictEqual(parseurl(createReq('/foo#bar')).hash, '#bar')
    assert.strictEqual(parseurl(createReq('/foo#bar')).pathname, '/foo')
  })

  it('should hand urls not starting with / to url.parse()', function () {
    for (const str of ['', 'foo/bar', '?a=b', '#x', 'http://a/b?c#d', '\\foo']) {
      const parsed = parseurl(createReq(str))
      assert.deepStrictEqual({ ...parsed }, { ...url.parse(str), _raw: str })
    }
  })

  it('should throw what url.parse() throws for urls that are not strings', function () {
    for (const value of [null, 5, true, {}, [], Symbol('x'), 10n, new String('/a')]) {
      const req = createReq(value)
      assert.throws(() => parseurl(req), { name: 'TypeError', code: 'ERR_INVALID_ARG_TYPE' })
      assert.strictEqual('_parsedUrl' in req, false)
    }
  })

  it('should return a url that is a url.Url as it is, and cache it', function () {
    const value = url.parse('/foo?bar')
    const req = createReq(value)
    assert.strictEqual(parseurl(req), value)
    assert.strictEqual((value as any)._raw, value)
    assert.strictEqual(req._parsedUrl, value)
    assert.strictEqual(parseurl(req), value)
  })

  it('should use a cached url.Url only with the same _raw', function () {
    const cached = Object.assign(new (url as any).Url(), { pathname: '/cached', _raw: '/foo' })
    const req = createReq('/foo')
    req._parsedUrl = cached
    assert.strictEqual(parseurl(req), cached)

    cached._raw = '/other'
    const parsed = parseurl(req)
    assert.notStrictEqual(parsed, cached)
    assert.strictEqual(parsed.pathname, '/foo')
    assert.strictEqual(req._parsedUrl, parsed)
  })

  it('should not use a cache that is not a url.Url', function () {
    for (const cached of [null, '/foo', 1, { _raw: '/foo', pathname: '/cached' }, () => {}]) {
      const req = createReq('/foo')
      req._parsedUrl = cached
      const parsed = parseurl(req)
      assert.notStrictEqual(parsed, cached)
      assert.strictEqual(parsed.pathname, '/foo')
      assert.strictEqual(req._parsedUrl, parsed)
    }
  })

  it('should use a cached object that inherits from url.Url', function () {
    const cached = Object.create((url as any).Url.prototype)
    cached._raw = '/foo'
    const req = createReq('/foo')
    req._parsedUrl = cached
    assert.strictEqual(parseurl(req), cached)
  })

  it('should throw for a request that is null or undefined', function () {
    assert.throws(() => parseurl(null), TypeError)
    assert.throws(() => parseurl(undefined), TypeError)
    assert.throws(() => parseurl.original(null), TypeError)
  })
})

describe('parseurl.original(req) beyond the 1.3.3 suite', function () {
  it('should fall back to req.url when originalUrl is not a string', function () {
    for (const value of [undefined, null, 5, {}, new String('/a'), url.parse('/a')]) {
      const req = createReq('/foo', value)
      const parsed = parseurl.original(req)
      assert.strictEqual(parsed.pathname, '/foo')
      assert.strictEqual(req._parsedUrl, parsed)
      assert.strictEqual('_parsedOriginalUrl' in req, false)
    }
  })

  it('should use a cached url.Url only with the same _raw', function () {
    const cached = Object.assign(new (url as any).Url(), { pathname: '/cached', _raw: '/foo' })
    const req = createReq('/bar', '/foo')
    req._parsedOriginalUrl = cached
    assert.strictEqual(parseurl.original(req), cached)

    req.originalUrl = '/baz'
    const parsed = parseurl.original(req)
    assert.strictEqual(parsed.pathname, '/baz')
    assert.strictEqual(req._parsedOriginalUrl, parsed)
    assert.strictEqual('_parsedUrl' in req, false)
  })

  it('should not use a cache that is not a url.Url', function () {
    const req = createReq('/bar', '/foo')
    req._parsedOriginalUrl = { _raw: '/foo' }
    const parsed = parseurl.original(req)
    assert.ok(parsed instanceof (url as any).Url)
    assert.strictEqual(parsed.pathname, '/foo')
  })

  it('should hand urls with a hash to url.parse()', function () {
    const parsed = parseurl.original(createReq('/bar', '/foo#x'))
    assert.deepStrictEqual({ ...parsed }, { ...url.parse('/foo#x'), _raw: '/foo#x' })
  })
})

function createReq(url?, originalUrl?): any {
  return {
    originalUrl: originalUrl,
    url: url
  }
}
