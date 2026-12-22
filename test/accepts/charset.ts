// accepts 2.0.0's test/charset.js, as abedmurrar/accepts's test/charset.js has it.
// deep-equal is Node's own isDeepStrictEqual: every test compares arrays of
// strings, for which the two give the same answer.

import assert from 'node:assert'
import { isDeepStrictEqual as deepEqual } from 'node:util'
import accepts from '../../lib/accepts'

describe('accepts.charsets()', function () {
  describe('with no arguments', function () {
    describe('when Accept-Charset is populated', function () {
      it('should return accepted types', function () {
        const req = createRequest('utf-8, iso-8859-1;q=0.2, utf-7;q=0.5')
        const accept = accepts(req)
        assert.ok(deepEqual(accept.charsets(), ['utf-8', 'utf-7', 'iso-8859-1']))
      })
    })

    describe('when Accept-Charset is not in request', function () {
      it('should return *', function () {
        const req = createRequest()
        const accept = accepts(req)
        assert.ok(deepEqual(accept.charsets(), ['*']))
      })
    })

    describe('when Accept-Charset is empty', function () {
      it('should return an empty array', function () {
        const req = createRequest('')
        const accept = accepts(req)
        assert.ok(deepEqual(accept.charsets(), []))
      })
    })
  })

  describe('with multiple arguments', function () {
    describe('when Accept-Charset is populated', function () {
      describe('if any types match', function () {
        it('should return the best fit', function () {
          const req = createRequest('utf-8, iso-8859-1;q=0.2, utf-7;q=0.5')
          const accept = accepts(req)
          assert.strictEqual(accept.charsets('utf-7', 'utf-8'), 'utf-8')
        })
      })

      describe('if no types match', function () {
        it('should return false', function () {
          const req = createRequest('utf-8, iso-8859-1;q=0.2, utf-7;q=0.5')
          const accept = accepts(req)
          assert.strictEqual(accept.charsets('utf-16'), false)
        })
      })
    })

    describe('when Accept-Charset is not populated', function () {
      it('should return the first type', function () {
        const req = createRequest()
        const accept = accepts(req)
        assert.strictEqual(accept.charsets('utf-7', 'utf-8'), 'utf-7')
      })
    })
  })

  describe('with an array', function () {
    it('should return the best fit', function () {
      const req = createRequest('utf-8, iso-8859-1;q=0.2, utf-7;q=0.5')
      const accept = accepts(req)
      assert.strictEqual(accept.charsets(['utf-7', 'utf-8']), 'utf-8')
    })
  })
})

function createRequest(charset?) {
  return {
    headers: {
      'accept-charset': charset
    }
  }
}
