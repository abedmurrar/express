'use strict'

// cookie-signature 1.2.2's own tests (test/index.js), from
// abedmurrar/cookie-signature's test/index.js, run with Vitest on
// lib/cookie-signature, with node:assert in place of should.

const assert = require('node:assert')
const { Buffer } = require('node:buffer')
const cookie = require('../../lib/cookie-signature')

describe('.sign(val, secret)', () => {
  it('should sign the cookie', () => {
    let val = cookie.sign('hello', 'tobiiscool')
    assert.strictEqual(val, 'hello.DGDUkGlIkCzPz+C0B064FNgHdEjox7ch8tOBGslZ5QI')

    val = cookie.sign('hello', 'luna')
    assert.notStrictEqual(val, 'hello.DGDUkGlIkCzPz+C0B064FNgHdEjox7ch8tOBGslZ5QI')
  })
  it('should accept appropriately non-string secrets', () => {
    const key = Buffer.from('A0ABBC0C', 'hex')
    const val = cookie.sign('hello', key)
    assert.strictEqual(val, 'hello.hIvljrKw5oOZtHHSq5u+MlL27cgnPKX77y7F+x5r1to')
    assert.throws(() => {
      cookie.sign('unsupported', new Date())
    })
  })
})

describe('.unsign(val, secret)', () => {
  it('should unsign the cookie', () => {
    const val = cookie.sign('hello', 'tobiiscool')
    assert.strictEqual(cookie.unsign(val, 'tobiiscool'), 'hello')
    assert.strictEqual(cookie.unsign(val, 'luna'), false)
  })
  it('should reject malformed cookies', () => {
    const pwd = 'actual sekrit password'
    assert.strictEqual(cookie.unsign('fake unsigned data', pwd), false)

    const val = cookie.sign('real data', pwd)
    assert.strictEqual(cookie.unsign('garbage' + val, pwd), false)
    assert.strictEqual(cookie.unsign('garbage.' + val, pwd), false)
    assert.strictEqual(cookie.unsign(val + '.garbage', pwd), false)
    assert.strictEqual(cookie.unsign(val + 'garbage', pwd), false)
  })
  it('should accept non-string secrets', () => {
    const key = Uint8Array.from([0xa0, 0xab, 0xbc, 0x0c])
    const val = cookie.unsign('hello.hIvljrKw5oOZtHHSq5u+MlL27cgnPKX77y7F+x5r1to', key)
    assert.strictEqual(val, 'hello')
  })
})
