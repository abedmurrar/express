/*!
 * cookie
 * Copyright(c) 2012-2014 Roman Shtylman
 * Copyright(c) 2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = cookie` alone, which tsc puts at
 * the end of index.js. A file with an ES `export` (even of types only)
 * would also get tsc's `__esModule` marker, which `import` then lists as a
 * name; 0.7.2 has none. Node's `import` takes the names it lists from the
 * `module.exports.parse =` and `module.exports.serialize =` lines below, as
 * in 0.7.2's `exports.parse =` lines. At run time they write to the first
 * exports object, which the `module.exports = cookie` at the end then
 * replaces with an object holding the same two functions, in the same
 * order. test/property.js checks the names `import` lists.
 * @public
 */

module.exports.parse = parse
module.exports.serialize = serialize
const cookie = { parse, serialize }
export = cookie

/**
 * Module variables.
 * @private
 */

const __toString = Object.prototype.toString
const __hasOwnProperty = Object.prototype.hasOwnProperty

/**
 * RegExp to match cookie-name in RFC 6265 sec 4.1.1
 * This refers out to the obsoleted definition of token in RFC 2616 sec 2.2
 * which has been replaced by the token definition in RFC 7230 appendix B.
 *
 * cookie-name       = token
 * token             = 1*tchar
 * tchar             = "!" / "#" / "$" / "%" / "&" / "'" /
 *                     "*" / "+" / "-" / "." / "^" / "_" /
 *                     "`" / "|" / "~" / DIGIT / ALPHA
 */

const cookieNameRegExp = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

/**
 * RegExp to match cookie-value in RFC 6265 sec 4.1.1
 *
 * cookie-value      = *cookie-octet / ( DQUOTE *cookie-octet DQUOTE )
 * cookie-octet      = %x21 / %x23-2B / %x2D-3A / %x3C-5B / %x5D-7E
 *                     ; US-ASCII characters excluding CTLs,
 *                     ; whitespace DQUOTE, comma, semicolon,
 *                     ; and backslash
 */

const cookieValueRegExp = /^("?)[\u0021\u0023-\u002B\u002D-\u003A\u003C-\u005B\u005D-\u007E]*\1$/

/**
 * RegExp to match domain-value in RFC 6265 sec 4.1.1
 *
 * domain-value      = <subdomain>
 *                     ; defined in [RFC1034], Section 3.5, as
 *                     ; enhanced by [RFC1123], Section 2.1
 * <subdomain>       = <label> | <subdomain> "." <label>
 * <label>           = <let-dig> [ [ <ldh-str> ] <let-dig> ]
 *                     Labels must be 63 characters or less.
 *                     'let-dig' not 'letter' in the first char, per RFC1123
 * <ldh-str>         = <let-dig-hyp> | <let-dig-hyp> <ldh-str>
 * <let-dig-hyp>     = <let-dig> | "-"
 * <let-dig>         = <letter> | <digit>
 * <letter>          = any one of the 52 alphabetic characters A through Z in
 *                     upper case and a through z in lower case
 * <digit>           = any one of the ten digits 0 through 9
 *
 * Keep support for leading dot: https://github.com/jshttp/cookie/issues/173
 *
 * > (Note that a leading %x2E ("."), if present, is ignored even though that
 * character is not permitted, but a trailing %x2E ("."), if present, will
 * cause the user agent to ignore the attribute.)
 */

const domainValueRegExp = /^([.]?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i

/**
 * RegExp to match path-value in RFC 6265 sec 4.1.1
 *
 * path-value        = <any CHAR except CTLs or ";">
 * CHAR              = %x01-7F
 *                     ; defined in RFC 5234 appendix B.1
 */

const pathValueRegExp = /^[\u0020-\u003A\u003D-\u007E]*$/

/**
 * Parse a cookie header.
 *
 * Parse the given cookie header string into an object
 * The object has the various cookies as keys(names) => values
 *
 * @public
 */

function parse(str: string, opt?: cookie.CookieParseOptions): Record<string, string> {
  if (typeof str !== 'string') {
    throw new TypeError('argument str must be a string')
  }

  const obj: Record<string, string> = {}
  const len = str.length
  // RFC 6265 sec 4.1.1, RFC 2616 2.2 defines a cookie name consists of one char minimum, plus '='.
  if (len < 2) return obj

  // `&&` as in 0.7.2: it reads nothing from a falsy `opt` such as 0, where
  // `?.` would read a property from its prototype
  const dec = (opt && opt.decode) || decode

  let index = 0
  let eqIdx = 0
  let endIdx = 0

  do {
    eqIdx = str.indexOf('=', index)
    if (eqIdx === -1) break // No more cookie pairs.

    endIdx = str.indexOf(';', index)

    if (endIdx === -1) {
      endIdx = len
    } else if (eqIdx > endIdx) {
      // backtrack on prior semicolon
      index = str.lastIndexOf(';', eqIdx - 1) + 1
      continue
    }

    const keyStartIdx = startIndex(str, index, eqIdx)
    const keyEndIdx = endIndex(str, eqIdx, keyStartIdx)
    const key = str.slice(keyStartIdx, keyEndIdx)

    // only assign once
    if (!__hasOwnProperty.call(obj, key)) {
      let valStartIdx = startIndex(str, eqIdx + 1, endIdx)
      let valEndIdx = endIndex(str, endIdx, valStartIdx)

      if (str.charCodeAt(valStartIdx) === 0x22 /* " */ && str.charCodeAt(valEndIdx - 1) === 0x22 /* " */) {
        valStartIdx++
        valEndIdx--
      }

      const val = str.slice(valStartIdx, valEndIdx)
      obj[key] = tryDecode(val, dec)
    }

    index = endIdx + 1
  } while (index < len)

  return obj
}

function startIndex(str: string, index: number, max: number): number {
  do {
    const code = str.charCodeAt(index)
    if (code !== 0x20 /*   */ && code !== 0x09 /* \t */) return index
  } while (++index < max)
  return max
}

function endIndex(str: string, index: number, min: number): number {
  while (index > min) {
    const code = str.charCodeAt(--index)
    if (code !== 0x20 /*   */ && code !== 0x09 /* \t */) return index + 1
  }
  return min
}

/**
 * Serialize data into a cookie header.
 *
 * Serialize a name value pair into a cookie string suitable for
 * http headers. An optional options object specifies cookie parameters.
 *
 * serialize('foo', 'bar', { httpOnly: true })
 *   => "foo=bar; httpOnly"
 *
 * @public
 */

function serialize(name: string, val: string, opt?: cookie.CookieSerializeOptions): string {
  // `&&` as in parse()
  const enc = (opt && opt.encode) || encodeURIComponent

  if (typeof enc !== 'function') {
    throw new TypeError('option encode is invalid')
  }

  if (!cookieNameRegExp.test(name)) {
    throw new TypeError('argument name is invalid')
  }

  const value = enc(val)

  if (!cookieValueRegExp.test(value)) {
    throw new TypeError('argument val is invalid')
  }

  let str = name + '=' + value

  if (!opt) return str

  if (opt.maxAge != null) {
    const maxAge = Math.floor(opt.maxAge)

    // Math.floor always gives a number, so this is 0.7.2's global isFinite
    if (!Number.isFinite(maxAge)) {
      throw new TypeError('option maxAge is invalid')
    }

    str += '; Max-Age=' + maxAge
  }

  if (opt.domain) {
    if (!domainValueRegExp.test(opt.domain)) {
      throw new TypeError('option domain is invalid')
    }

    str += '; Domain=' + opt.domain
  }

  if (opt.path) {
    if (!pathValueRegExp.test(opt.path)) {
      throw new TypeError('option path is invalid')
    }

    str += '; Path=' + opt.path
  }

  if (opt.expires) {
    const expires = opt.expires

    // `+` converts as 0.7.2's global isNaN does, for an object that only
    // claims to be a Date (Symbol.toStringTag) too
    if (!isDate(expires) || Number.isNaN(+expires.valueOf())) {
      throw new TypeError('option expires is invalid')
    }

    str += '; Expires=' + expires.toUTCString()
  }

  if (opt.httpOnly) {
    str += '; HttpOnly'
  }

  if (opt.secure) {
    str += '; Secure'
  }

  if (opt.partitioned) {
    str += '; Partitioned'
  }

  if (opt.priority) {
    const priority: unknown = typeof opt.priority === 'string' ? opt.priority.toLowerCase() : opt.priority

    switch (priority) {
      case 'low':
        str += '; Priority=Low'
        break
      case 'medium':
        str += '; Priority=Medium'
        break
      case 'high':
        str += '; Priority=High'
        break
      default:
        throw new TypeError('option priority is invalid')
    }
  }

  if (opt.sameSite) {
    const sameSite: unknown = typeof opt.sameSite === 'string' ? opt.sameSite.toLowerCase() : opt.sameSite

    switch (sameSite) {
      case true:
        str += '; SameSite=Strict'
        break
      case 'lax':
        str += '; SameSite=Lax'
        break
      case 'strict':
        str += '; SameSite=Strict'
        break
      case 'none':
        str += '; SameSite=None'
        break
      default:
        throw new TypeError('option sameSite is invalid')
    }
  }

  return str
}

/**
 * URL-decode string value. Optimized to skip native call when no %.
 * @private
 */

function decode(str: string): string {
  return str.indexOf('%') !== -1 ? decodeURIComponent(str) : str
}

/**
 * Determine if value is a Date.
 * @private
 */

function isDate(val: unknown): val is Date {
  return __toString.call(val) === '[object Date]'
}

/**
 * Try decoding a string using a decoding function.
 * @private
 */

function tryDecode(str: string, decode: (value: string) => string): string {
  try {
    return decode(str)
  } catch {
    return str
  }
}

/**
 * The types this module exports, merged with the object (types only, so
 * nothing is emitted). The names and shapes are those of @types/cookie
 * 0.6.0 (DefinitelyTyped, MIT), so code typed against it compiles unchanged.
 * @public
 */

declare namespace cookie {
  /** Options for `serialize()`. */
  export interface CookieSerializeOptions {
    /** The `Domain` attribute. */
    domain?: string | undefined
    /** Encodes the value; `encodeURIComponent` by default. */
    encode?(value: string): string
    /** The `Expires` attribute. */
    expires?: Date | undefined
    /** The `HttpOnly` attribute. */
    httpOnly?: boolean | undefined
    /** The `Max-Age` attribute, in seconds (rounded down). */
    maxAge?: number | undefined
    /** The `Partitioned` attribute. */
    partitioned?: boolean | undefined
    /** The `Path` attribute. */
    path?: string | undefined
    /** The `Priority` attribute. */
    priority?: 'low' | 'medium' | 'high' | undefined
    /** The `SameSite` attribute: `true` means `Strict`. */
    sameSite?: true | false | 'lax' | 'strict' | 'none' | undefined
    /** The `Secure` attribute. */
    secure?: boolean | undefined
  }
  /** Options for `parse()`. */
  export interface CookieParseOptions {
    /** Decodes each value; `decodeURIComponent` (only when it has a `%`) by default. */
    decode?(value: string): string
  }
}
