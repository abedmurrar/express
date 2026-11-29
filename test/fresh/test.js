const assert = require('assert')
const fresh = require('../../lib/fresh')

describe('fresh(reqHeaders, resHeaders)', function () {
  describe('when a non-conditional GET is performed', function () {
    it('should be stale', function () {
      const reqHeaders = {}
      const resHeaders = {}
      assert.ok(!fresh(reqHeaders, resHeaders))
    })
  })

  describe('when requested with If-None-Match', function () {
    describe('when ETags match', function () {
      it('should be fresh', function () {
        const reqHeaders = { 'if-none-match': '"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when ETags mismatch', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-none-match': '"foo"' }
        const resHeaders = { etag: '"bar"' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('when at least one matches', function () {
      it('should be fresh', function () {
        const reqHeaders = { 'if-none-match': ' "bar" , "foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      // from jshttp/fresh#77
      it('should be fresh when the list is separated with tabs', function () {
        const reqHeaders = { 'if-none-match': '"bar",\t"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when the list has tabs', function () {
      it('should be fresh with a tab before a comma', function () {
        const reqHeaders = { 'if-none-match': '"foo"\t,"bar"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be fresh with a tab before and after a comma', function () {
        const reqHeaders = { 'if-none-match': '"bar"\t,\t"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be fresh with a leading tab', function () {
        const reqHeaders = { 'if-none-match': '\t"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be fresh with a trailing tab', function () {
        const reqHeaders = { 'if-none-match': '"foo"\t' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be fresh with tabs and spaces mixed', function () {
        const reqHeaders = { 'if-none-match': ' \t"bar" \t, \tW/"foo"\t ' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be stale when only a tab separates ETags', function () {
        // like a space, a tab alone does not separate list members
        const reqHeaders = { 'if-none-match': '"bar"\t"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })

      it('should keep a tab inside an ETag', function () {
        assert.ok(fresh({ 'if-none-match': '"a\tb"' }, { etag: '"a\tb"' }))
        assert.ok(!fresh({ 'if-none-match': '"a\tb"' }, { etag: '"a b"' }))
      })
    })

    describe('when etag is missing', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-none-match': '"foo"' }
        const resHeaders = {}
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('when ETag is weak', function () {
      it('should be fresh on exact match', function () {
        const reqHeaders = { 'if-none-match': 'W/"foo"' }
        const resHeaders = { etag: 'W/"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be fresh on strong match', function () {
        const reqHeaders = { 'if-none-match': 'W/"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when ETag is strong', function () {
      it('should be fresh on exact match', function () {
        const reqHeaders = { 'if-none-match': '"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should be fresh on weak match', function () {
        const reqHeaders = { 'if-none-match': '"foo"' }
        const resHeaders = { etag: 'W/"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when * is given', function () {
      it('should be fresh', function () {
        const reqHeaders = { 'if-none-match': '*' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })

      it('should get ignored if not only value', function () {
        const reqHeaders = { 'if-none-match': '*, "bar"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })
  })

  describe('when requested with If-Modified-Since', function () {
    describe('when modified since the date', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-modified-since': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        const resHeaders = { 'last-modified': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('when unmodified since the date', function () {
      it('should be fresh', function () {
        const reqHeaders = { 'if-modified-since': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        const resHeaders = { 'last-modified': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when Last-Modified is missing', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-modified-since': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        const resHeaders = {}
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('with invalid If-Modified-Since date', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-modified-since': 'foo' }
        const resHeaders = { 'last-modified': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('with invalid Last-Modified date', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-modified-since': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        const resHeaders = { 'last-modified': 'foo' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })
  })

  describe('when requested with If-Modified-Since and If-None-Match', function () {
    describe('when both match', function () {
      it('should be fresh', function () {
        const reqHeaders = { 'if-none-match': '"foo"', 'if-modified-since': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        const resHeaders = { etag: '"foo"', 'last-modified': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when only ETag matches', function () {
      it('should be fresh', function () {
        const reqHeaders = { 'if-none-match': '"foo"', 'if-modified-since': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        const resHeaders = { etag: '"foo"', 'last-modified': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        assert.ok(fresh(reqHeaders, resHeaders))
      })
    })

    describe('when only Last-Modified matches', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-none-match': '"foo"', 'if-modified-since': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        const resHeaders = { etag: '"bar"', 'last-modified': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('when none match', function () {
      it('should be stale', function () {
        const reqHeaders = { 'if-none-match': '"foo"', 'if-modified-since': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        const resHeaders = { etag: '"bar"', 'last-modified': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })
  })

  describe('when requested with Cache-Control: no-cache', function () {
    it('should be stale', function () {
      const reqHeaders = { 'cache-control': ' no-cache' }
      const resHeaders = {}
      assert.ok(!fresh(reqHeaders, resHeaders))
    })

    describe('when ETags match', function () {
      it('should be stale', function () {
        const reqHeaders = { 'cache-control': ' no-cache', 'if-none-match': '"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('when unmodified since the date', function () {
      it('should be stale', function () {
        const reqHeaders = { 'cache-control': ' no-cache', 'if-modified-since': 'Sat, 01 Jan 2000 01:00:00 GMT' }
        const resHeaders = { 'last-modified': 'Sat, 01 Jan 2000 00:00:00 GMT' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })

    describe('when Cache-Control has tabs', function () {
      it('should be stale with a tab after a comma', function () {
        const reqHeaders = { 'cache-control': 'max-age=0,\tno-cache', 'if-none-match': '"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })

      it('should be stale with a leading tab', function () {
        const reqHeaders = { 'cache-control': '\tno-cache', 'if-none-match': '"foo"' }
        const resHeaders = { etag: '"foo"' }
        assert.ok(!fresh(reqHeaders, resHeaders))
      })
    })
  })
})
