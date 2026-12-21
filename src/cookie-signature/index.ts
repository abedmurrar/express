/*!
 * cookie-signature
 * Copyright(c) 2012 TJ Holowaychuk
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * `crypto.createHmac` and `crypto.timingSafeEqual` are looked up on each
 * call, as 1.2.2 does.
 */

const crypto = require('node:crypto') as typeof import('node:crypto')
const Buffer = (require('node:buffer') as typeof import('node:buffer')).Buffer

import type { CipherKey } from 'node:crypto'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = cookieSignature` alone, which
 * tsc puts at the end of index.js. A file with an ES `export` (even of
 * types only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 1.2.2 has none. Node's `import` takes the names it lists
 * from the `module.exports.sign =` and `module.exports.unsign =` lines at
 * the end, as in 1.2.2's `exports.sign =` lines. At run time they write to
 * the first exports object, which `module.exports = cookieSignature` then
 * replaces. test/property.js checks the names `import` lists.
 *
 * The functions are assigned to the object, not written in an object
 * literal, so that they have no name (`sign.name` is ''), as in 1.2.2, and
 * `unsign` calls `cookieSignature.sign`, the exported property, as 1.2.2
 * calls `exports.sign`: replacing `sign` on the module changes `unsign` too.
 * @public
 */

const cookieSignature = {} as {
  sign(val: string, secret: CipherKey): string
  unsign(input: string, secret: CipherKey): string | false
}
export = cookieSignature

/**
 * Sign the given `val` with `secret`.
 * @public
 */

cookieSignature.sign = function (val: string, secret: CipherKey): string {
  if (typeof val !== 'string') throw new TypeError('Cookie value must be provided as a string.')
  if (secret == null) throw new TypeError('Secret key must be provided.')
  return val + '.' + crypto.createHmac('sha256', secret).update(val).digest('base64').replace(/=+$/, '')
}

/**
 * Unsign and decode the given `input` with `secret`,
 * returning `false` if the signature is invalid.
 * @public
 */

cookieSignature.unsign = function (input: string, secret: CipherKey): string | false {
  if (typeof input !== 'string') throw new TypeError('Signed cookie string must be provided.')
  if (secret == null) throw new TypeError('Secret key must be provided.')
  const tentativeValue = input.slice(0, input.lastIndexOf('.'))
  const expectedInput = cookieSignature.sign(tentativeValue, secret)
  const expectedBuffer = Buffer.from(expectedInput)
  const inputBuffer = Buffer.from(input)
  return expectedBuffer.length === inputBuffer.length && crypto.timingSafeEqual(expectedBuffer, inputBuffer)
    ? tentativeValue
    : false
}

module.exports.sign = cookieSignature.sign
module.exports.unsign = cookieSignature.unsign
