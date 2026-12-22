// accepts 2.0.0's test/encoding.js, as abedmurrar/accepts's test/encoding.js has it.
// deep-equal is Node's own isDeepStrictEqual: every test compares arrays of
// strings, for which the two give the same answer.

import assert from 'node:assert'
import { isDeepStrictEqual as deepEqual } from 'node:util'
import accepts from '../../lib/accepts'

describe('accepts.encodings()', function () {
  describe('with no arguments', function () {
    describe('when Accept-Encoding is populated', function () {
      it('should return accepted types', function () {
        const req = createRequest('gzip, compress;q=0.2')
        const accept = accepts(req)
        assert.ok(deepEqual(accept.encodings(), ['gzip', 'compress', 'identity']))
        assert.strictEqual(accept.encodings('gzip', 'compress'), 'gzip')
      })
    })

    describe('when Accept-Encoding is not in request', function () {
      it('should return identity', function () {
        const req = createRequest()
        const accept = accepts(req)
        assert.ok(deepEqual(accept.encodings(), ['identity']))
        assert.strictEqual(accept.encodings('gzip', 'deflate', 'identity'), 'identity')
      })

      describe('when identity is not included', function () {
        it('should return false', function () {
          const req = createRequest()
          const accept = accepts(req)
          assert.strictEqual(accept.encodings('gzip', 'deflate'), false)
        })
      })
    })

    describe('when Accept-Encoding is empty', function () {
      it('should return identity', function () {
        const req = createRequest('')
        const accept = accepts(req)
        assert.ok(deepEqual(accept.encodings(), ['identity']))
        assert.strictEqual(accept.encodings('gzip', 'deflate', 'identity'), 'identity')
      })

      describe('when identity is not included', function () {
        it('should return false', function () {
          const req = createRequest('')
          const accept = accepts(req)
          assert.strictEqual(accept.encodings('gzip', 'deflate'), false)
        })
      })
    })
  })

  describe('with multiple arguments', function () {
    it('should return the best fit', function () {
      const req = createRequest('gzip, compress;q=0.2')
      const accept = accepts(req)
      assert.strictEqual(accept.encodings('compress', 'gzip'), 'gzip')
      assert.strictEqual(accept.encodings('gzip', 'compress'), 'gzip')
    })
  })

  describe('with an array', function () {
    it('should return the best fit', function () {
      const req = createRequest('gzip, compress;q=0.2')
      const accept = accepts(req)
      assert.strictEqual(accept.encodings(['compress', 'gzip']), 'gzip')
    })
  })
})

function createRequest(encoding?) {
  return {
    headers: {
      'accept-encoding': encoding
    }
  }
}
