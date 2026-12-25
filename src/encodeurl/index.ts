/*!
 * encodeurl
 * Copyright(c) 2016 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = encodeUrl` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 2.0.3 has none. The function is hoisted, so the module
 * exports the same function as 2.0.3's `module.exports = encodeUrl` at the
 * top. test/property.js checks the names `import` lists.
 * @public
 */

export = encodeUrl

/**
 * RegExp to match non-URL code points, *after* encoding (i.e. not including "%")
 * and including invalid escape sequences.
 * Group up to 1024 character and percent runs per replacement to reduce calls
 * to encodeURI while bounding RegExp stack use. Character runs stay intact so
 * surrogate pairs are never split between replacements.
 * @private
 */

const ENCODE_CHARS_REGEXP = /(?:[^\x21\x23-\x3B\x3D\x3F-\x5F\x61-\x7A\x7C\x7E]+|%+(?![0-9A-Fa-f]{2})){1,1024}/g

/**
 * RegExp to match surrogate pairs and unpaired surrogates.
 * @private
 */

const SURROGATE_REGEXP = /([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g

/**
 * RegExp to match a string that encodeUrl() returns as it is: only the
 * characters ENCODE_CHARS_REGEXP leaves alone, without `%`, which it keeps
 * only before two hex digits. Such a string is ASCII, so it has no surrogate
 * either.
 * @private
 */

const UNCHANGED_REGEXP = /^[\x21\x23\x24\x26-\x3B\x3D\x3F-\x5F\x61-\x7A\x7C\x7E]*$/

/**
 * Encode a URL to a percent-encoded form, excluding already-encoded sequences.
 *
 * This function will take an already-encoded URL and encode all the non-URL
 * code points. This function will not encode the "%" character unless it is
 * not part of a valid sequence (`%20` will be left as-is, but `%foo` will
 * be encoded as `%25foo`).
 *
 * This encode is meant to be "safe" and does not throw errors. It will try as
 * hard as it can to properly encode the given URL, including replacing any raw,
 * unpaired surrogate pairs with the Unicode replacement character prior to
 * encoding.
 *
 * `url` is typed as a string, as in @types/encodeurl, but any other value
 * is converted with String(), as 2.0.3 does (so a Symbol gives "Symbol()",
 * and an object's toString() is called before its valueOf()).
 *
 * @param {string} url
 * @return {string}
 * @public
 */

function encodeUrl(url: string): string {
  const str = String(url)

  // nothing to change: the two replacements below cost about 130 ns even
  // when they find nothing, this test about 20 ns
  if (UNCHANGED_REGEXP.test(str)) {
    return str
  }

  return str
    .replace(SURROGATE_REGEXP, function (_: string, pair: string | undefined): string {
      return pair || '�'
    })
    .replace(ENCODE_CHARS_REGEXP, encodeURI)
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace encodeUrl {
  /** The `encodeUrl` function. */
  export interface EncodeUrl {
    (url: string): string
  }
}
