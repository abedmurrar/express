/*!
 * express
 * Copyright(c) 2009-2013 TJ Holowaychuk
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @api private
 */

import { Buffer } from 'node:buffer'
import { METHODS } from 'node:http'
import querystring from 'node:querystring'
import type { Format, Parse } from './content-type'

const etag = require('./etag') as typeof import('./etag')
const contentType = require('./content-type') as { format: Format; parse: Parse }
const mime = require('./mime-types') as typeof import('./mime-types')
const proxyaddr = require('./proxy-addr') as typeof import('./proxy-addr')
const qs = require('./qs') as typeof import('./qs')
const { parseFlatQuery } = require('./flat-query') as typeof import('./flat-query')
const { withCode } = require('./error-code') as typeof import('./error-code')

/** A body ETag generator: the body and, for strings, its encoding. */
export type ETagFunction = (body: string | Buffer, encoding?: BufferEncoding) => string

/** One of Express's own, which takes the body's length in bytes when `res.send` has counted it. */
export type OwnETagFunction = (body: string | Buffer, encoding?: BufferEncoding, length?: number) => string

/** A query string parser. */
export type QueryParser = (str: string) => object

/** A trust-proxy function: the address and its position in the chain. */
export type TrustFunction = (addr: string, i: number) => boolean

/** A media type with its quality and parameters, as parsed from an Accept-style value. */
export interface NormalizedType {
  value: string
  quality?: number
  params: Record<string, string>
}

/**
 * The HTTP methods Node supports, in lower case.
 * @api private
 */

export const methods: string[] = METHODS.map((method) => method.toLowerCase())

/**
 * Return a strong ETag for the given `body`.
 *
 * @param {String|Buffer} body
 * @param {String} [encoding]
 * @return {String}
 * @api private
 */

const etagStrong: OwnETagFunction = createETagGenerator({ weak: false })
export { etagStrong as etag }

/**
 * Return a weak ETag for the given `body`.
 *
 * @param {String|Buffer} body
 * @param {String} [encoding]
 * @return {String}
 * @api private
 */

export const wetag: OwnETagFunction = createETagGenerator({ weak: true })

/**
 * Normalize the given `type`, for example "html" becomes "text/html".
 *
 * @param {String} type
 * @return {Object}
 * @api private
 */

export function normalizeType(type: string): NormalizedType {
  return ~type.indexOf('/')
    ? acceptParams(type)
    : { value: mime.lookup(type) || 'application/octet-stream', params: {} }
}

/**
 * Normalize `types`, for example "html" becomes "text/html".
 *
 * @param {Array} types
 * @return {Array}
 * @api private
 */

export function normalizeTypes(types: string[]): NormalizedType[] {
  return types.map(normalizeType)
}

/**
 * Parse accept params `str` returning an
 * object with `.value`, `.quality` and `.params`.
 *
 * A parameter value may be a quoted string (RFC 9110 section 5.6.4), which
 * can itself contain ";", so a parameter ends at the next ";" outside quotes.
 *
 * @param {String} str
 * @return {Object}
 * @api private
 */

function acceptParams(str: string): NormalizedType {
  const length = str.length
  const colonIndex = str.indexOf(';')
  let index = colonIndex === -1 ? length : colonIndex
  const ret: NormalizedType & { quality: number } = { value: str.slice(0, index).trim(), quality: 1, params: {} }

  // the first "=" at or after the current parameter's start, kept across
  // parameters without one so the string is scanned once
  let splitIndex = -1

  while (index < length) {
    const start = index + 1
    index = paramEnd(str, start)

    if (splitIndex < start) splitIndex = str.indexOf('=', start)
    if (splitIndex === -1) break
    // a parameter without "=" is skipped
    if (splitIndex > index) continue

    const key = str.slice(start, splitIndex).trim()
    const value = str.slice(splitIndex + 1, index).trim()

    if (key === 'q') {
      ret.quality = parseFloat(value)
    } else {
      ret.params[key] = value
    }
  }

  return ret
}

/**
 * The index of the first ";" at or after `from` that is not inside a quoted
 * string, or the length of `str` when there is none. Inside quotes a
 * backslash escapes the next character (a quoted-pair), so `\"` doesn't end
 * the string and `\\"` does.
 *
 * @param {String} str
 * @param {Number} from
 * @return {Number}
 * @api private
 */

function paramEnd(str: string, from: number): number {
  let quoted = false

  for (let i = from; i < str.length; i++) {
    const c = str[i]

    if (quoted) {
      if (c === '\\') {
        i++
      } else if (c === '"') {
        quoted = false
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === ';') {
      return i
    }
  }

  return str.length
}

/**
 * Compile "etag" value to function.
 *
 * @param  {Boolean|String|Function} val
 * @return {Function}
 * @api private
 */

export function compileETag(val: unknown): ETagFunction | undefined {
  let fn: ETagFunction | undefined

  if (typeof val === 'function') {
    return val as ETagFunction
  }

  switch (val) {
    case true:
    case 'weak':
      fn = wetag
      break
    case false:
      break
    case 'strong':
      fn = etagStrong
      break
    default:
      throw withCode(
        new TypeError('unknown value for etag function: ' + String(val)),
        'EXPRESS_ERR_INVALID_ETAG_OPTION'
      )
  }

  return fn
}

/**
 * Compile "query parser" value to function.
 *
 * @param  {String|Function} val
 * @return {Function}
 * @api private
 */

export function compileQueryParser(val: unknown): QueryParser | undefined {
  let fn: QueryParser | undefined

  if (typeof val === 'function') {
    return val as QueryParser
  }

  switch (val) {
    case true:
    case 'simple':
      fn = querystring.parse
      break
    case false:
      break
    case 'extended':
      fn = parseExtendedQueryString
      break
    default:
      throw withCode(
        new TypeError('unknown value for query parser function: ' + String(val)),
        'EXPRESS_ERR_INVALID_QUERY_PARSER_OPTION'
      )
  }

  return fn
}

/**
 * Compile "proxy trust" value to function.
 *
 * @param  {Boolean|String|Number|Array|Function} val
 * @return {Function}
 * @api private
 */

export function compileTrust(val: unknown): TrustFunction {
  if (typeof val === 'function') return val as TrustFunction

  if (val === true) {
    // Support plain true/false
    return function () {
      return true
    }
  }

  if (typeof val === 'number') {
    // Support trusting hop count
    return function (a, i) {
      return i < val
    }
  }

  return compileTrustList(val)
}

/**
 * Compile a trust list (a comma-separated string, an array, or nothing) with
 * proxy-addr. A non-empty list is wrapped so each address's decision is
 * remembered: proxy-addr's compiled function parses the address and matches
 * it against every subnet on each call (several microseconds for a list like
 * "loopback, 10.0.0.0/8"), and its result depends only on the address.
 * Kept out of compileTrust so V8 names its anonymous functions as before.
 *
 * @param {String|Array} val
 * @return {Function}
 * @private
 */

function compileTrustList(val: unknown): TrustFunction {
  // Support comma-separated values
  const subnets = (
    typeof val === 'string'
      ? val.split(',').map(function (v) {
          return v.trim()
        })
      : val || []
  ) as string | string[]
  const compiled = proxyaddr.compile(subnets)

  // proxy-addr's types (those of @types/proxy-addr) declare (addr, i), but
  // the compiled function only reads the address (trustSingle and trustMulti
  // take one parameter)
  return subnets.length > 0 ? rememberTrust(compiled as (addr: string) => boolean) : compiled
}

/**
 * Remember a compiled trust function's decisions by address, in a map of at
 * most TRUST_CACHE_LIMIT entries that is emptied when full. One map per
 * compiled function, so apps with different settings never share one. The
 * limit is higher than the content-type caches because client addresses
 * vary per request, while the proxies' own addresses repeat.
 *
 * An address from X-Forwarded-For is a slice of the header, and V8 keeps the
 * whole header, of up to 16 KB, for as long as the slice: the map gets a copy
 * of its own. A text longer than ADDRESS_LIMIT is no IP address, and isn't kept.
 *
 * @param {Function} compiled
 * @return {Function}
 * @private
 */

const TRUST_CACHE_LIMIT = 1000
const ADDRESS_LIMIT = 64

function rememberTrust(compiled: (addr: string) => boolean): TrustFunction {
  const decisions = new Map<string, boolean>()

  return function trust(addr: string): boolean {
    let decision = decisions.get(addr)

    if (decision === undefined) {
      decision = compiled(addr)
      // undefined for a server on a Unix socket
      const text = typeof addr === 'string'
      if (text && addr.length > ADDRESS_LIMIT) return decision
      if (decisions.size >= TRUST_CACHE_LIMIT) {
        decisions.clear()
      }
      decisions.set(text ? Buffer.from(addr).toString() : addr, decision)
    }

    return decision
  }
}

/**
 * Set the charset in a given Content-Type string.
 *
 * @param {String} type
 * @param {String} charset
 * @return {String}
 * @api private
 */

export function setCharset(type: string, charset: string | undefined): string
export function setCharset(type: string | undefined, charset: string | undefined): string | undefined
export function setCharset(type: string | undefined, charset: string | undefined): string | undefined {
  if (!type || !charset) {
    return type
  }

  let byType = setCharsetCache.get(charset)
  let formatted = byType && byType.get(type)

  if (formatted === undefined) {
    // parse type (throws on an invalid type, before anything is cached)
    const parsed = contentType.parse(type)

    // set charset
    parsed.parameters.charset = charset

    // format type
    formatted = contentType.format(parsed)

    if (byType === undefined) {
      byType = new Map()
      remember(setCharsetCache, charset, byType)
    }
    remember(byType, type, formatted)
  }

  return formatted
}

/**
 * `mime.contentType`, remembered by its input: a response sets one of a
 * handful of types, and each lookup through the mime database costs a few
 * hundred nanoseconds. `false` (an unknown type) is remembered too.
 *
 * @param {String} value
 * @return {String|false}
 * @api private
 */

export function mimeContentType(value: string): string | false {
  let resolved = mimeContentTypeCache.get(value)

  if (resolved === undefined) {
    resolved = remember(mimeContentTypeCache, value, mime.contentType(value))
  }

  return resolved
}

/**
 * The memo caches for setCharset and mimeContentType, ported from upstream
 * PR #7481 (Nigro Simone), also used by req.accepts. setCharset keeps one map of type to result per
 * charset, since a key joining the two strings would be hashed again on
 * every call. Each map holds at most CACHE_LIMIT entries and is emptied when
 * full, so types taken from requests can't grow them without bound.
 * @private
 */

const CACHE_LIMIT = 100
const setCharsetCache = new Map<string, Map<string, string>>()
const mimeContentTypeCache = new Map<string, string | false>()

export function remember<V>(cache: Map<string, V>, key: string, value: V): V {
  if (cache.size >= CACHE_LIMIT) {
    cache.clear()
  }
  cache.set(key, value)
  return value
}

/**
 * Create an ETag generator function, generating ETags with
 * the given options.
 *
 * @param {object} options
 * @return {function}
 * @private
 */

function createETagGenerator(options: { weak: boolean }): OwnETagFunction {
  return function generateETag(body, encoding, length) {
    // UTF-8 strings are hashed as they are, which skips copying them into a
    // Buffer first; crypto.hash encodes strings as UTF-8 exactly as
    // Buffer.from does. Other encodings still go through a Buffer.
    if (typeof body === 'string' && (encoding === undefined || encoding === 'utf8' || encoding === 'utf-8')) {
      return etag(body, options, length)
    }

    return etag(!Buffer.isBuffer(body) ? Buffer.from(body, encoding) : body, options)
  }
}

/**
 * Parse an extended query string with qs.
 *
 * A flat query string (no "[" or "]", and none of their escapes) is parsed
 * by `parseFlatQuery`, which gives exactly what qs gives; anything else goes
 * to qs.
 *
 * @param {String} str
 * @return {Object}
 * @private
 */

export function parseExtendedQueryString(str: string | null | undefined): object {
  if (str === null || str === undefined) {
    // parseurl gives null for a URL with no "?"; qs returns a new {} for it
    return {}
  }

  return (typeof str === 'string' ? parseFlatExtended(str) : undefined) ?? parseNested(str)
}

/** The flat half of `parseExtendedQueryString`: undefined for a string that isn't flat. */
export function parseFlatExtended(str: string): object | undefined {
  // qs's default `parameterLimit` and `arrayLimit`
  return parseFlatQuery(str, 1000, 20)
}

/** Its other half. */
export function parseNested(str: string): object {
  return qs.parse(str, { allowPrototypes: true })
}
