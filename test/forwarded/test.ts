// forwarded 0.2.0's own tests (test/test.js), with assert.deepStrictEqual in
// place of deep-equal, from abedmurrar/forwarded's test/test.js, run with
// Vitest on lib/forwarded.

import assert from 'node:assert'
import forwarded from '../../lib/forwarded'

describe('forwarded(req)', () => {
  it('should require req', () => {
    assert.throws(forwarded.bind(null), /argument req.*required/)
  })

  it('should work with X-Forwarded-For header', () => {
    const req = createReq('127.0.0.1')
    assert.deepStrictEqual(forwarded(req), ['127.0.0.1'])
  })

  it('should include entries from X-Forwarded-For', () => {
    const req = createReq('127.0.0.1', {
      'x-forwarded-for': '10.0.0.2, 10.0.0.1'
    })
    assert.deepStrictEqual(forwarded(req), ['127.0.0.1', '10.0.0.1', '10.0.0.2'])
  })

  it('should skip blank entries', () => {
    const req = createReq('127.0.0.1', {
      'x-forwarded-for': '10.0.0.2,, 10.0.0.1'
    })
    assert.deepStrictEqual(forwarded(req), ['127.0.0.1', '10.0.0.1', '10.0.0.2'])
  })

  it('should trim leading OWS', () => {
    const req = createReq('127.0.0.1', {
      'x-forwarded-for': ' 10.0.0.2 ,  , 10.0.0.1 '
    })
    assert.deepStrictEqual(forwarded(req), ['127.0.0.1', '10.0.0.1', '10.0.0.2'])
  })

  // jshttp/forwarded c46311fa (#49)
  it('should trim HTAB OWS', () => {
    const req = createReq('127.0.0.1', {
      'x-forwarded-for': '\t10.0.0.2\t,\t10.0.0.1\t'
    })
    assert.deepStrictEqual(forwarded(req), ['127.0.0.1', '10.0.0.1', '10.0.0.2'])
  })

  describe('socket address', () => {
    it('should begin with socket address', () => {
      const req = createReq('127.0.0.1')
      assert.strictEqual(forwarded(req)[0], '127.0.0.1')
    })

    it('should use address from req.socket', () => {
      const req = createReq('127.0.0.1')
      assert.strictEqual(forwarded(req)[0], req.socket.remoteAddress)
    })

    it('should prefer req.socket', () => {
      const req = createReq('127.0.0.1')
      req.connection = { remoteAddress: '10.0.0.1' }
      assert.strictEqual(forwarded(req)[0], '127.0.0.1')
    })

    it('should use fall back to req.connection', () => {
      const req = createReq('127.0.0.1')
      req.connection = { remoteAddress: '10.0.0.1' }
      req.socket = undefined
      assert.strictEqual(forwarded(req)[0], '10.0.0.1')
    })
  })
})

function createReq(socketAddr, headers?): { socket: any; connection?: any; headers: any } {
  return {
    socket: {
      remoteAddress: socketAddr
    },
    headers: headers || {}
  }
}
