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
import { hash } from 'node:crypto'
import querystring from 'node:querystring'
import type { Format, Parse } from './content-type'

const contentType = require('./content-type') as { format: Format; parse: Parse }
const mime = require('./mime-types') as typeof import('./mime-types')
const proxyaddr = require('./proxy-addr') as typeof import('./proxy-addr')
const qs = require('./qs') as typeof import('./qs')
const { withCode } = require('./error-code') as typeof import('./error-code')

/** A body ETag generator: the body and, for strings, its encoding. */
export type ETagFunction = (body: string | Buffer, encoding?: BufferEncoding) => string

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
 * The deprecation codes that have printed in this process.
 * @private
 */

const deprecated = new Set<string>()

/**
 * Print a deprecation once per process, through Node's own warnings: a
 * `DeprecationWarning` with `code`, so `--no-deprecation`,
 * `--throw-deprecation`, `--trace-deprecation` and
 * `--disable-warning=<code>` apply, and `process.on('warning')` sees it.
 *
 * 6.x (MIGRATING-6.md): this replaces depd, which printed
 * "express deprecated <message> at <file>:<line>" once per call site, read
 * the stack on every call, and was turned off with NO_DEPRECATION=express.
 * util.deprecate wraps a function with a fixed message, and res.send's names
 * the type it was given.
 *
 * @param {String} code
 * @param {String} message
 * @private
 */

/**
 * The error for a view whose file wasn't found: the name, the views roots,
 * and, with the "view engines" setting, the extensions tried, in order.
 * `err.view` is the view.
 *
 * @param {object} view
 * @param {string} name the name rendered; the view's own by default
 * @return {Error}
 * @private
 */

export function viewNotFound(
  view: { name?: string; root: string | string[]; extensions?: string[] | undefined },
  name: string | undefined = view.name
): Error & { view?: unknown } {
  const dirs =
    Array.isArray(view.root) && view.root.length > 1
      ? 'directories "' + view.root.slice(0, -1).join('", "') + '" or "' + view.root[view.root.length - 1] + '"'
      : 'directory "' + view.root + '"'
  // with "view engines", the extensions it tried, in order
  const tried = view.extensions ? ' with extension ' + quotedList(view.extensions) : ''
  const err: Error & { view?: unknown } = withCode(
    new Error('Failed to lookup view "' + name + '" in views ' + dirs + tried),
    'EXPRESS_ERR_VIEW_NOT_FOUND'
  )
  err.view = view
  // the stack starts where the view wasn't found, as when this was inline
  Error.captureStackTrace(err, viewNotFound)
  return err
}

/**
 * A list of names, each quoted, joined with "or": `"a", "b" or "c"`.
 *
 * @param {string[]} items
 * @return {string}
 * @private
 */

function quotedList(items: string[]): string {
  const last = '"' + items[items.length - 1] + '"'

  return items.length > 1 ? '"' + items.slice(0, -1).join('", "') + '" or ' + last : last
}

export function deprecate(code: string, message: string): void {
  if (deprecated.has(code)) return
  deprecated.add(code)
  process.emitWarning(message, { type: 'DeprecationWarning', code: code })
}

/**
 * Return a strong ETag for the given `body`.
 *
 * @param {String|Buffer} body
 * @param {String} [encoding]
 * @return {String}
 * @api private
 */

const etagStrong: ETagFunction = createETagGenerator({ weak: false })
export { etagStrong as etag }

/**
 * Return a weak ETag for the given `body`.
 *
 * @param {String|Buffer} body
 * @param {String} [encoding]
 * @return {String}
 * @api private
 */

export const wetag: ETagFunction = createETagGenerator({ weak: true })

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
 * @param  {Boolean|String|Array|Function} val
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
 * @param {Function} compiled
 * @return {Function}
 * @private
 */

const TRUST_CACHE_LIMIT = 1000

function rememberTrust(compiled: (addr: string) => boolean): TrustFunction {
  const decisions = new Map<string, boolean>()

  return function trust(addr: string): boolean {
    let decision = decisions.get(addr)

    if (decision === undefined) {
      decision = compiled(addr)
      if (decisions.size >= TRUST_CACHE_LIMIT) {
        decisions.clear()
      }
      decisions.set(addr, decision)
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
 * PR #7481 (Nigro Simone). setCharset keeps one map of type to result per
 * charset, since a key joining the two strings would be hashed again on
 * every call. Each map holds at most CACHE_LIMIT entries and is emptied when
 * full, so types taken from requests can't grow them without bound.
 * @private
 */

const CACHE_LIMIT = 100
const setCharsetCache = new Map<string, Map<string, string>>()
const mimeContentTypeCache = new Map<string, string | false>()

function remember<V>(cache: Map<string, V>, key: string, value: V): V {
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

function createETagGenerator(options: { weak: boolean }): ETagFunction {
  const prefix = options.weak ? 'W/' : ''

  return function generateETag(body, encoding) {
    // UTF-8 strings are hashed as they are, which skips copying them into a
    // Buffer first; crypto.hash encodes strings as UTF-8 exactly as
    // Buffer.from does. Other encodings still go through a Buffer.
    if (typeof body === 'string' && (encoding === undefined || encoding === 'utf8' || encoding === 'utf-8')) {
      return prefix + entityTag(body, Buffer.byteLength(body, 'utf8'))
    }

    const buf = !Buffer.isBuffer(body) ? Buffer.from(body, encoding) : body

    return prefix + entityTag(buf, buf.length)
  }
}

/**
 * The entity tag of `etag` 1.8.1 for a body: its byte length in hex and the
 * first 27 characters of its base64 SHA-1, in quotes. The same output, through
 * Node's one-shot crypto.hash() instead of createHash().update().digest().
 *
 * @param {String|Buffer} entity
 * @param {Number} length the entity's length in bytes
 * @return {String}
 * @private
 */

function entityTag(entity: string | Buffer, length: number): string {
  if (length === 0) {
    // the SHA-1 of an empty body
    return '"0-2jmj7l5rSw0yVb/vlWAYkK/YBwk"'
  }

  return '"' + length.toString(16) + '-' + hash('sha1', entity, 'base64').substring(0, 27) + '"'
}

/**
 * Parse an extended query string with qs.
 *
 * A flat query string (no "[" or "]", and none of their escapes) is parsed
 * by `parseFlatQueryString`, which gives exactly what qs gives; anything else
 * goes to qs.
 *
 * @param {String} str
 * @return {Object}
 * @private
 */

function parseExtendedQueryString(str: string | null | undefined): object {
  if (str === null || str === undefined) {
    // parseurl gives null for a URL with no "?"; qs returns a new {} for it
    return {}
  }

  if (typeof str === 'string' && !QS_NESTING.test(str)) {
    return parseFlatQueryString(str)
  }

  return qs.parse(str, {
    allowPrototypes: true,
    arrayLimit: QS_ARRAY_LIMIT
  })
}

/**
 * What makes qs read a query string as more than flat `key=value` pairs, with
 * Express's options: a "[" or "]" (qs nests keys on brackets, and splits a
 * pair at "]=" before its first "="), and "%5B" or "%5D" in either case,
 * which qs turns into brackets before it splits or decodes anything. Dots
 * only nest with `allowDots`, and commas with `comma`, which are both off.
 */

const QS_NESTING = /[[\]]|%5[bd]/i

/**
 * qs's default `parameterLimit`, and the `arrayLimit` Express passes it. qs's
 * default `arrayLimit` is 20: Express 5 gave `{ "0": ..., "20": ... }` for a
 * key repeated 21 times, and an array for 20 (#7147). 6.x keeps every
 * repeated key an array, up to the parameter limit (upstream PR #7151 by
 * wwenrr); indexes below it (`a[25]=x`) also give an array, as qs compacts.
 */
const QS_PARAMETER_LIMIT = 1000
const QS_ARRAY_LIMIT = 1000

/**
 * Parse a flat query string the way `qs.parse(str, { allowPrototypes: true,
 * arrayLimit: 1000 })` does. A key can't have more values than there are
 * parts, so every repeated key stays an array, as in qs.
 *
 * As in qs 6.17.1 (lib/parse.js): only the first 1,000 "&"-separated parts
 * count, including empty ones; a pair splits at its first "="; a part with
 * no "=" has the value ""; keys and values are decoded the same way; an empty
 * key and a `__proto__` key are dropped; a repeated key collects its values
 * in an array; and the result is a plain object with keys in qs's order.
 *
 * @param {String} str
 * @return {Object}
 * @private
 */

function parseFlatQueryString(str: string): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {}
  const length = str.length
  let start = 0
  // the first "=" at or after `start`, or -1 when there is none; found again
  // only once a part has gone past it, so the whole string is scanned once
  let eq = str.indexOf('=')

  // what str.split('&', QS_PARAMETER_LIMIT) gives, without making the parts
  for (let parts = 0; parts < QS_PARAMETER_LIMIT; parts++) {
    let end = str.indexOf('&', start)
    if (end === -1) end = length
    if (eq !== -1 && eq < start) eq = str.indexOf('=', start)

    const pair = eq !== -1 && eq < end
    const key = decodeQueryComponent(str.slice(start, pair ? eq : end))

    if (key !== '' && key !== '__proto__') {
      const value = pair ? decodeQueryComponent(str.slice(eq + 1, end)) : ''
      const existing = Object.hasOwn(result, key) ? result[key] : undefined

      if (existing === undefined) {
        result[key] = value
      } else if (typeof existing === 'string') {
        result[key] = [existing, value]
      } else {
        existing.push(value)
      }
    }

    if (end === length) break
    start = end + 1
  }

  return result
}

/**
 * Decode a query string key or value as qs's default decoder does for UTF-8:
 * "+" is a space, and the rest is decoded with `decodeURIComponent`, or left
 * as it is (with "+" still a space) if that throws on a malformed escape.
 *
 * @param {String} str
 * @return {String}
 * @private
 */

function decodeQueryComponent(str: string): string {
  if (str.indexOf('%') === -1) {
    return str.indexOf('+') === -1 ? str : str.replace(/\+/g, ' ')
  }

  const spaced = str.replace(/\+/g, ' ')
  try {
    return decodeURIComponent(spaced)
  } catch {
    return spaced
  }
}

/**
 * Return a constructor that makes `Base` objects whose prototype already is
 * `proto`, so app.handle() has no prototype to swap for requests on servers
 * made by app.listen() or with app.serverOptions(). Each object is checked as it's made: if `proto` no
 * longer inherits from `Base` (its chain was pointed somewhere else, as in
 * the "Prototype" section of the overriding guide), a plain `Base` object
 * is made and app.handle() swaps as before.
 *
 * Idea from upstream PR #7555 by Nigro Simone.
 *
 * @param {Function} Base
 * @param {Object} proto
 * @return {Function}
 * @private
 */

export function withPrototype<T extends Function>(Base: T, proto: object): T
export function withPrototype(Base: Function, proto: object): Function {
  function WithPrototype() {
    return Reflect.construct(Base, arguments, proto instanceof Base ? WithPrototype : Base)
  }
  WithPrototype.prototype = proto
  return WithPrototype
}
