/*!
 * express
 * Copyright(c) 2009-2013 TJ Holowaychuk
 * Copyright(c) 2013 Roman Shtylman
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { Accepts } from './accepts'
import type { IncomingMessage } from 'node:http'
import type { Socket } from 'node:net'
import type {
  Options as RangeParserOptions,
  Ranges as RangeParserRanges,
  Result as RangeParserResult
} from './range-parser'
import type { Application } from './application'
import type { Fresh } from './fresh'
import type { ExpressResponse } from './response'
import type { Params } from './router'
import type { Route } from './router/lib/route'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @private
 */

const accepts = require('./accepts') as typeof import('./accepts')
const isIP = (require('node:net') as typeof import('node:net')).isIP
const typeis = require('./type-is') as typeof import('./type-is')
const http = require('node:http') as typeof import('node:http')
const fresh = require('./fresh') as Fresh
const parseRange = require('./range-parser') as typeof import('./range-parser')
const parse = require('./parseurl') as typeof import('./parseurl')
const proxyaddr = require('./proxy-addr') as typeof import('./proxy-addr')
const { withCode } = require('./error-code') as typeof import('./error-code')
const querystring = require('node:querystring') as typeof import('node:querystring')
const { readPairs, objectOfPairs } = require('./flat-query') as typeof import('./flat-query')
const { parseExtendedQueryString, parseFlatExtended, parseNested, remember } =
  require('./utils') as typeof import('./utils')
const deprecate = (require('depd') as typeof import('depd'))('express')

/**
 * Not in Express 5.3.0: whether the Referrer and query-limit deprecations
 * have printed. They depend on what a client sends, so they print once per
 * process rather than once per call site, which would make depd read the
 * stack on every such request.
 * @private
 */

let warnedReferrer = false
let warnedQueryLimit = false

/**
 * The port of a Host header: digits only, possibly none (RFC 3986 section 3.2.3).
 * @private
 */

const PORT_REGEXP = /^[0-9]*$/

/** A `next` function: call it to pass control on, or with an error to skip to the error handlers. */
export type NextFunction = (err?: unknown) => void

/**
 * An Express request: Node's `IncomingMessage`, plus what this prototype
 * adds and what the application and router set on it.
 *
 * The `accepts*` methods have the overloads of the matching `accepts`
 * methods, which they call with their arguments unchanged.
 */
export interface Request extends IncomingMessage {
  /** The application, set on each application's request prototype. */
  app: Application
  /** The response, set by the application. */
  res: ExpressResponse
  /** The request target, which a server request always has; the routers rewrite it while they route. */
  url: string
  /** The router's `next` for the current layer. */
  next: NextFunction
  /** The path the current router is mounted at. */
  baseUrl: string
  /** `req.url` as it arrived, before the routers rewrote it. */
  originalUrl: string
  /** The route parameters of the current layer. */
  params: Params
  /** The route that matched, set by the router. */
  route?: Route
  /** The cookie secret, set by cookie-parser and read by `res.cookie()`. */
  secret?: string | undefined
  /** The socket, which is a TLS socket (with `encrypted` set) for HTTPS. */
  socket: Socket & { encrypted?: boolean }

  get(name: 'set-cookie'): string[] | undefined
  get(name: string): string | undefined
  header(name: 'set-cookie'): string[] | undefined
  header(name: string): string | undefined
  accepts: Accepts['types']
  acceptsEncodings: Accepts['encodings']
  acceptsCharsets: Accepts['charsets']
  acceptsLanguages: Accepts['languages']
  range(size: number, options?: RangeParserOptions): RangeParserResult | RangeParserRanges | undefined
  is(type: string | string[], ...types: string[]): string | false | null

  readonly query: object
  readonly protocol: string
  readonly secure: boolean
  readonly ip: string | undefined
  readonly ips: string[]
  readonly subdomains: string[]
  readonly path: string | null
  readonly host: string | undefined
  readonly hostname: string | undefined
  readonly fresh: boolean
  readonly stale: boolean
  readonly xhr: boolean
  /** Aborts when the client goes away before the response has finished. */
  readonly signal: AbortSignal
}

/**
 * Request prototype.
 * @public
 */

const req = Object.create(http.IncomingMessage.prototype) as Request

/**
 * Module exports.
 * @public
 */

module.exports = req

/**
 * Return request header.
 *
 * The `Referrer` header field is special-cased,
 * both `Referrer` and `Referer` are interchangeable.
 *
 * Examples:
 *
 *     req.get('Content-Type');
 *     // => "text/plain"
 *
 *     req.get('content-type');
 *     // => "text/plain"
 *
 *     req.get('Something');
 *     // => undefined
 *
 * Aliased as `req.header()`.
 *
 * @param {String} name
 * @return {String|String[]|undefined} an array for `Set-Cookie` only
 * @public
 */

req.get = req.header = header

function header(this: Request, name: 'set-cookie'): string[] | undefined
function header(this: Request, name: string): string | undefined
function header(this: Request, name: string): string | string[] | undefined {
  if (!name) {
    throw withCode(new TypeError('name argument is required to req.get'), 'EXPRESS_ERR_HEADER_NAME_REQUIRED')
  }

  if (typeof name !== 'string') {
    throw withCode(new TypeError('name must be a string to req.get'), 'EXPRESS_ERR_HEADER_NAME_NOT_STRING')
  }

  const lc = name.toLowerCase()

  switch (lc) {
    case 'referer':
    case 'referrer': {
      const referrer = this.headers.referrer

      // Not in Express 5.3.0: 6.x prefers Referer (#3951)
      if (referrer) warnReferrer(name, referrer, this.headers.referer)

      return referrer || this.headers.referer
    }
    default: {
      const value = this.headers[lc]
      // Not in Express 5.3.0, which gave Object.prototype's own for a missing
      // "constructor" or "__proto__" header (upstream issue 7658): Node's
      // headers object has Object.prototype. A string, the usual value, is
      // always the header's own.
      return typeof value === 'string' || Object.hasOwn(this.headers, lc) ? value : undefined
    }
  }
}

/**
 * Check if the given `types` are acceptable, returning
 * the best match when true, otherwise `false`, in which
 * case you should respond with 406 "Not Acceptable" or
 * send a default representation.
 *
 * The `types` can be:
 * - A single MIME type or extension name (e.g., `'application/json'` or `'json'`)
 * - Several of them as arguments (e.g., `'json', 'html', 'text/plain'`)
 * - An array of them (e.g., `['json', 'html', 'text/plain']`)
 *
 * With more than one, the _best_ match is returned, if any.
 * A comma-delimited string is one type, not a list.
 *
 * Without arguments, returns an array of the accepted types
 * in order of the client's preference.
 *
 * Examples:
 *
 *     // Accept: text/html
 *     req.accepts('html');
 *     // => "html"
 *     req.accepts();
 *     // => ["text/html"]
 *
 *     // Accept: text/*, application/json
 *     req.accepts('html');
 *     // => "html"
 *     req.accepts('text/html');
 *     // => "text/html"
 *     req.accepts('json', 'text');
 *     // => "json"
 *     req.accepts('application/json');
 *     // => "application/json"
 *
 *     // Accept: text/*, application/json
 *     req.accepts('image/png');
 *     req.accepts('png');
 *     // => false
 *
 *     // Accept: text/*;q=.5, application/json
 *     req.accepts(['html', 'json']);
 *     req.accepts('html', 'json');
 *     // => "json"
 *     req.accepts();
 *     // => ["application/json", "text/*"]
 *
 * @param {...(String|String[])} types
 * @return {String|String[]|false}
 * @public
 */

req.accepts = function (this: Request, ...types: string[]) {
  return negotiate(this, 'types', this.headers.accept, types)
} as Request['accepts']

/**
 * What the `accepts` method answers for a list and the request's header, from
 * the answers of earlier requests when it is there.
 * @private
 */

function negotiate(req: Request, method: keyof typeof answers, header: string | undefined, args: string[]) {
  // the list as Accepts reads it: an array first, or the arguments
  const list: unknown[] = Array.isArray(args[0]) ? args[0] : args
  const key = typeof header === 'string' && header.length <= ACCEPT_REMEMBER_LIMIT ? listKey(list) : undefined
  const byHeader = answers[method]
  let byList: Map<string, string | false> | undefined

  if (key !== undefined) {
    byList = byHeader.get(header as string)
    const known = byList?.get(key)
    if (known !== undefined) return known
  }

  const accept = accepts(req)
  const result = accept[method].apply(accept, args)

  if (key !== undefined) {
    // a non-empty list of strings gives one of them, or false
    byList ??= remember(byHeader, header as string, new Map<string, string | false>())
    remember(byList, key, result as string | false)
  }

  return result
}

/**
 * The answers of req.accepts() and the three methods like it, remembered by the
 * header and then by the list. Not in Express 5.3.0, which negotiates on every call:
 * a browser sends the same Accept header with every request, and negotiating
 * it against res.format()'s types was about a quarter of such a request
 * (2026-12-26, Node.js 24.17), and ten languages against a browser's five took
 * nearly as long as the rest of it (2026-12-30). One map of lists per header, as setCharset
 * keeps one map per charset, so a header and a list can't be mistaken for
 * another pair; each map holds at most utils' CACHE_LIMIT entries (see
 * remember), and a header longer than ACCEPT_REMEMBER_LIMIT isn't kept, so
 * requests can't grow them without bound. The answer depends only on the
 * header and the list (and the mime table, as mimeContentType's cache
 * assumes).
 * @private
 */

const ACCEPT_REMEMBER_LIMIT = 1024
const answers = {
  types: new Map<string, Map<string, string | false>>(),
  encodings: new Map<string, Map<string, string | false>>(),
  charsets: new Map<string, Map<string, string | false>>(),
  languages: new Map<string, Map<string, string | false>>()
}

/**
 * The list's key: its entries joined by NUL, or undefined when the answer
 * isn't kept. An empty list gives every accepted type, in an array the
 * caller may change, and so does an empty string as the first argument; a type
 * that isn't a string primitive (a String object joins as its text but is
 * never a valid type, so it negotiates to false) or has a NUL in it (two lists
 * could join to the same key) is negotiated every time.
 * @private
 */

function listKey(list: unknown[]): string | undefined {
  if (list.length === 0) return undefined
  let key = ''
  for (let i = 0; i < list.length; i++) {
    const type = list[i]
    if (typeof type !== 'string' || type === '' || type.includes('\0')) return undefined
    key = i === 0 ? type : key + '\0' + type
  }
  return key
}

/**
 * Check if the given `encodings` are accepted, returning
 * the best match when true, otherwise `false`.
 * `identity` is accepted unless the client excludes it.
 *
 * The `encodings` can be a string, several strings as
 * arguments, or an array. Without arguments, returns an
 * array of the accepted encodings in order of the client's
 * preference.
 *
 * Examples:
 *
 *     // Accept-Encoding: gzip
 *     req.acceptsEncodings('gzip');
 *     // => "gzip"
 *     req.acceptsEncodings('identity');
 *     // => "identity"
 *     req.acceptsEncodings('zstd');
 *     // => false
 *     req.acceptsEncodings();
 *     // => ["gzip", "identity"]
 *
 *     // Accept-Encoding: gzip;q=0.5, br, identity;q=0
 *     req.acceptsEncodings('identity');
 *     // => false
 *     req.acceptsEncodings('gzip', 'br');
 *     req.acceptsEncodings(['gzip', 'br']);
 *     // => "br"
 *     req.acceptsEncodings();
 *     // => ["br", "gzip"]
 *
 * @param {...(String|String[])} encodings
 * @return {String|String[]|false}
 * @public
 */

req.acceptsEncodings = function (this: Request, ...encodings: string[]) {
  return negotiate(this, 'encodings', this.headers['accept-encoding'] as string | undefined, encodings)
} as Request['acceptsEncodings']

/**
 * Check if the given `charsets` are accepted, returning
 * the best match when true, otherwise `false`.
 *
 * The `charsets` can be a string, several strings as
 * arguments, or an array. Without arguments, returns an
 * array of the accepted charsets in order of the client's
 * preference. The `Accept-Charset` header is deprecated, and
 * most clients don't send it.
 *
 * Examples:
 *
 *     // Accept-Charset: utf-8, iso-8859-1
 *     req.acceptsCharsets('utf-8');
 *     // => "utf-8"
 *     req.acceptsCharsets('utf-16');
 *     // => false
 *     req.acceptsCharsets('utf-8', 'iso-8859-1');
 *     // => "utf-8"
 *     req.acceptsCharsets(['utf-8', 'utf-16']);
 *     // => "utf-8"
 *     req.acceptsCharsets();
 *     // => ["utf-8", "iso-8859-1"]
 *
 * @param {...(String|String[])} charsets
 * @return {String|String[]|false}
 * @public
 */

req.acceptsCharsets = function (this: Request, ...charsets: string[]) {
  return negotiate(this, 'charsets', this.headers['accept-charset'] as string | undefined, charsets)
} as Request['acceptsCharsets']

/**
 * Check if the given `languages` are accepted, returning
 * the best match when true, otherwise `false`, in which
 * case you should respond with 406 "Not Acceptable" or
 * send a default representation.
 *
 * The `languages` can be a string, several strings as
 * arguments, or an array. Without arguments, returns an
 * array of the accepted languages in order of the client's
 * preference.
 *
 * Examples:
 *
 *     // Accept-Language: en-gb, en;q=0.9
 *     req.acceptsLanguages('en-gb');
 *     // => "en-gb"
 *     req.acceptsLanguages('de');
 *     // => false
 *     req.acceptsLanguages('en', 'en-us', 'en-gb');
 *     // => "en-gb"
 *     req.acceptsLanguages(['en', 'en-us']);
 *     // => "en"
 *     req.acceptsLanguages();
 *     // => ["en-gb", "en"]
 *
 * @param {...(String|String[])} languages
 * @return {String|String[]|false}
 * @public
 */

req.acceptsLanguages = function (this: Request, ...languages: string[]) {
  return negotiate(this, 'languages', this.headers['accept-language'], languages)
} as Request['acceptsLanguages']

/**
 * Parse Range header field, capping to the given `size`.
 *
 * Unspecified ranges such as "0-" require knowledge of your resource length. In
 * the case of a byte range this is of course the total number of bytes. If the
 * Range header field is not given `undefined` is returned, `-1` when unsatisfiable,
 * and `-2` when syntactically invalid.
 *
 * When ranges are returned, the array has a "type" property which is the type of
 * range that is required (most commonly, "bytes"). Each array element is an object
 * with a "start" and "end" property for the portion of the range.
 *
 * The "combine" option can be set to `true` and overlapping & adjacent ranges
 * will be combined into a single range.
 *
 * NOTE: remember that ranges are inclusive, so for example "Range: users=0-3"
 * should respond with 4 users when available, not 3.
 *
 * @param {number} size
 * @param {object} [options]
 * @param {boolean} [options.combine=false]
 * @return {number|array|undefined}
 * @public
 */

req.range = function range(size, options) {
  const range = this.get('Range')
  if (!range) return
  return parseRange(size, range, options)
}

/**
 * Parse the query string of `req.url`.
 *
 * This uses the "query parser" setting to parse the raw
 * string into an object.
 *
 * @return {Object}
 * @api public
 */

defineGetter(req, 'query', function query() {
  const queryparse = this.app.get('query parser fn')

  if (!queryparse) {
    // parsing is disabled
    return Object.create(null)
  }

  // parseurl leaves the query unparsed: a string, or null when there is none,
  // which the query parsers accept
  const text = parse(this)!.query as string

  // Not in Express 5.3.0: a deprecation for more than 1,000 parameters
  // (#5878). Counting needs at least 1,000 characters, so most requests skip it.
  if (text !== null && text.length >= 1000) warnQueryLimit(this, text)

  const simple = queryparse === nodeParse && querystring.unescape === nodeUnescape
  if (text === null || (!simple && queryparse !== parseExtendedQueryString)) return queryparse(text)

  // parsing a flat string again costs no more than copying what it gave
  if (!simple) {
    const flat = parseFlatExtended(text)
    if (flat !== undefined) return flat
  }

  // Not in Express 5.3.0, which parses the string at every read of `req.query`:
  // each read gives a new object, since a change to one doesn't show in the next
  const self = this as Request & { [kQuery]?: RememberedQuery }
  let known = self[kQuery]

  if (known === undefined || known.text !== text || known.parser !== queryparse) {
    const parsed = simple ? readPairs(text) : (parseNested(text) as QueryValue)
    if (parsed === undefined) return queryparse(text)
    self[kQuery] = known = { text, parser: queryparse, parsed }
  }

  return simple ? objectOfPairs(known.parsed as string[]) : copyQuery(known.parsed)
})

/** The query string that `req.query` was last read from, its parser, and what that read. */
interface RememberedQuery {
  text: string
  parser: unknown
  /** the keys and values, one after the other, or the object of the "extended" parser */
  parsed: QueryValue
}

/** What the "extended" parser makes: strings, in arrays and plain objects. */
type QueryValue = string | QueryValue[] | { [key: string]: QueryValue }

/** The parser gives no `__proto__` key, and nests a few levels at most. */
function copyQuery(value: QueryValue): QueryValue {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(copyQuery)

  const copy: { [key: string]: QueryValue } = {}
  for (const key of Object.keys(value)) copy[key] = copyQuery(value[key] as QueryValue)
  return copy
}

const kQuery: unique symbol = Symbol('express.query')

/**
 * Node's parser, the default "query parser", and its decoder, which an app can
 * replace. With another decoder the parser runs at every read. So does a parser
 * that was already replaced when Express was loaded, by a tool that wraps it to
 * see the queries: Node.js has its own under two names, `parse` and `decode`.
 * @private
 */

const nodeParse = querystring.parse === querystring.decode ? querystring.parse : undefined
const nodeUnescape = querystring.unescape.name === 'qsUnescape' ? querystring.unescape : undefined

/**
 * Not in Express 5.3.0: `req.get('referer')` returns the Referrer header,
 * which 6.x returns only when there is no Referer header (#3951). Warns when
 * the request has both with different values, the only case that changes.
 * @private
 */

function warnReferrer(name: string, referrer: string | string[], referer: string | undefined): void {
  if (warnedReferrer || !referer || referrer === referer) return
  warnedReferrer = true
  deprecate(
    "req.get('" +
      name +
      "'): this request has different Referer and Referrer headers; 6.x returns Referer, not Referrer"
  )
}

/**
 * Not in Express 5.3.0: the built-in query parsers read only the first 1,000
 * "&"-separated parts (empty ones count, as in qs and `querystring`) and drop
 * the rest, where 6.x answers 400 (#5878). Warns when `str` has more parts and
 * the app uses a built-in parser.
 * @private
 */

function warnQueryLimit(req: Request, str: string): void {
  if (warnedQueryLimit) return
  const setting = req.app.get('query parser')
  if (setting !== 'simple' && setting !== 'extended' && setting !== true) return

  let count = 0
  for (let i = str.indexOf('&'); i !== -1; i = str.indexOf('&', i + 1)) {
    if (++count === 1000) {
      warnedQueryLimit = true
      deprecate(
        'req.query: the query string has more than 1000 parameters and the rest were dropped; 6.x answers 400 instead'
      )
      return
    }
  }
}

/**
 * Check if the incoming request contains the "Content-Type"
 * header field, and it contains the given mime `type`,
 * returning the type that matched, otherwise `false`, or
 * `null` when the request has no body.
 *
 * Examples:
 *
 *      // With Content-Type: text/html; charset=utf-8
 *      req.is('html');
 *      // => "html"
 *      req.is('text/html');
 *      req.is('text/*');
 *      // => "text/html"
 *
 *      // When Content-Type is application/json
 *      req.is('json');
 *      // => "json"
 *      req.is('application/json');
 *      req.is('application/*');
 *      // => "application/json"
 *
 *      req.is('html');
 *      // => false
 *
 * @param {String|Array} types...
 * @return {String|false|null}
 * @public
 */

req.is = function is(types) {
  let arr = types

  // support flattened arguments
  if (!Array.isArray(types)) {
    arr = new Array<string>(arguments.length)
    for (let i = 0; i < arr.length; i++) {
      arr[i] = arguments[i]
    }
  }

  // an array either way, from the arguments or as given
  return typeis(this, arr as string[])
}

/**
 * Return the protocol string "http" or "https"
 * when requested with TLS. When the "trust proxy"
 * setting trusts the socket address, the
 * "X-Forwarded-Proto" header field will be trusted
 * and used if present.
 *
 * If you're running behind a reverse proxy that
 * supplies https for you this may be enabled.
 *
 * @return {String}
 * @public
 */

defineGetter(req, 'protocol', function protocol() {
  const proto = this.socket.encrypted ? 'https' : 'http'
  const trust = this.app.get('trust proxy fn')

  // the address is passed as is, even when the socket is closed and it is undefined
  if (!trust(this.socket.remoteAddress as string, 0)) {
    return proto
  }

  // Note: X-Forwarded-Proto is normally only ever a
  //       single value, but this is to be safe.
  const header = this.get('X-Forwarded-Proto') || proto
  const index = header.indexOf(',')

  // A URI scheme is case-insensitive (RFC 3986 section 3.1), so a proxy that
  // sends "HTTPS" means https, and req.secure must say so
  return (index !== -1 ? header.substring(0, index).trim() : header.trim()).toLowerCase()
})

/**
 * Short-hand for:
 *
 *    req.protocol === 'https'
 *
 * @return {Boolean}
 * @public
 */

defineGetter(req, 'secure', function secure() {
  return this.protocol === 'https'
})

/**
 * Return the remote address from the trusted proxy.
 *
 * This is the remote address on the socket unless
 * "trust proxy" is set.
 *
 * @return {String|undefined}
 * @public
 */

defineGetter(req, 'ip', function ip() {
  const trust = this.app.get('trust proxy fn')
  return proxyaddr(this, trust)
})

/**
 * When "trust proxy" is set, trusted proxy addresses + client.
 *
 * For example if the value were "client, proxy1, proxy2"
 * you would receive the array `["client", "proxy1", "proxy2"]`
 * where "proxy2" is the furthest down-stream and "proxy1" and
 * "proxy2" were trusted.
 *
 * @return {Array}
 * @public
 */

defineGetter(req, 'ips', function ips() {
  const trust = this.app.get('trust proxy fn')
  const addrs = proxyaddr.all(this, trust)

  // reverse the order (to farthest -> closest)
  // and remove socket address
  addrs.reverse().pop()

  return addrs
})

/**
 * Return subdomains as an array.
 *
 * Subdomains are the dot-separated parts of the host before the main domain of
 * the app. By default, the domain of the app is assumed to be the last two
 * parts of the host. This can be changed by setting "subdomain offset".
 *
 * For example, if the domain is "tobi.ferrets.example.com":
 * If "subdomain offset" is not set, req.subdomains is `["ferrets", "tobi"]`.
 * If "subdomain offset" is 3, req.subdomains is `["tobi"]`.
 *
 * @return {Array}
 * @public
 */

defineGetter(req, 'subdomains', function subdomains() {
  let hostname = this.hostname

  // A fully qualified name ends in the DNS root's empty label
  // ("tobi.example.com."), the same host as "tobi.example.com". Left in, the
  // empty label counts as a part and shifts every subdomain by one
  if (hostname?.endsWith('.')) hostname = hostname.slice(0, -1)

  if (!hostname) return []

  const offset = this.app.get('subdomain offset')

  // An IPv6 literal keeps its brackets in req.hostname, and net.isIP() needs
  // them gone, or "[::ffff:127.0.0.1]" is split on its dots
  const address = hostname[0] === '[' ? hostname.slice(1, -1) : hostname
  const subdomains = !isIP(address) ? hostname.split('.').reverse() : [hostname]

  return subdomains.slice(offset)
})

/**
 * Short-hand for `url.parse(req.url).pathname`.
 *
 * @return {String}
 * @public
 */

defineGetter(req, 'path', function path() {
  return parse(this)!.pathname
})

/**
 * Parse the "Host" header field to a host.
 *
 * When the "trust proxy" setting trusts the socket
 * address, the "X-Forwarded-Host" header field will
 * be trusted.
 *
 * Userinfo before an "@" is dropped, and a value whose
 * port is not all digits gives `undefined`.
 *
 * @return {String|undefined}
 * @public
 */

defineGetter(req, 'host', function host() {
  const trust = this.app.get('trust proxy fn')
  let val = this.get('X-Forwarded-Host')

  if (!val || !trust(this.socket.remoteAddress as string, 0)) {
    val = this.get('Host')
  } else if (val.indexOf(',') !== -1) {
    // Note: X-Forwarded-Host is normally only ever a
    //       single value, but this is to be safe.
    val = val.substring(0, val.indexOf(',')).trimEnd()
  }

  if (!val) return undefined

  // A host has no userinfo ("user@" or "user:pass@", RFC 3986 section 3.2.1),
  // and a client must not send it (RFC 9110 section 4.2.4). Without this,
  // "evil.example:x@good.example" gave req.hostname "evil.example". The host
  // is what follows the last "@".
  const at = val.lastIndexOf('@')
  if (at !== -1) val = val.substring(at + 1)

  // The port is digits only (RFC 3986 section 3.2.3). Anything else is not a
  // host, for example an encoded "@" in "evil.example:x%40good.example".
  const offset = val[0] === '[' ? val.indexOf(']') + 1 : 0
  const colon = val.indexOf(':', offset)
  if (colon !== -1 && !PORT_REGEXP.test(val.substring(colon + 1))) return undefined

  return val || undefined
})

/**
 * Parse the "Host" header field to a hostname.
 *
 * When the "trust proxy" setting trusts the socket
 * address, the "X-Forwarded-Host" header field will
 * be trusted.
 *
 * @return {String|undefined}
 * @api public
 */

defineGetter(req, 'hostname', function hostname() {
  const host = this.host

  if (!host) return

  // IPv6 literal support
  const offset = host[0] === '[' ? host.indexOf(']') + 1 : 0
  const index = host.indexOf(':', offset)

  return index !== -1 ? host.substring(0, index) : host
})

/**
 * Check if the request is fresh, aka
 * Last-Modified or the ETag
 * still match.
 *
 * @return {Boolean}
 * @public
 */

defineGetter(req, 'fresh', function () {
  const method = this.method
  const res = this.res
  const status = res.statusCode

  // GET, HEAD, or QUERY for weak freshness validation only
  if ('GET' !== method && 'HEAD' !== method && 'QUERY' !== method) return false

  // 2xx or 304 as per rfc2616 14.26
  if ((status >= 200 && status < 300) || 304 === status) {
    const headers = this.headers

    // Not in Express 5.3.0: without a conditional header fresh() is false
    // whatever the response's validators are, so they are read only when the
    // request has one (most requests have none)
    if (!headers['if-none-match'] && !headers['if-modified-since']) return false

    return fresh(headers, {
      etag: res.get('ETag'),
      'last-modified': res.get('Last-Modified')
    })
  }

  return false
})

/**
 * Check if the request is stale, aka
 * "Last-Modified" and / or the "ETag" for the
 * resource has changed.
 *
 * @return {Boolean}
 * @public
 */

defineGetter(req, 'stale', function stale() {
  return !this.fresh
})

/**
 * Check if the request was an _XMLHttpRequest_.
 *
 * @return {Boolean}
 * @public
 */

defineGetter(req, 'xhr', function xhr() {
  const val = this.get('X-Requested-With') || ''
  return val.toLowerCase() === 'xmlhttprequest'
})

/**
 * The request's AbortController, kept on the request itself so the signal is
 * the same whichever app's prototype the request has at the time.
 * @private
 */

const kAbortController = Symbol('express.abortController')

/**
 * An `AbortSignal` that aborts when the client goes away before the response
 * has finished, so a handler can pass it to `fetch`, a database driver or a
 * timer. It is created on first read (no listener otherwise), never aborts
 * once the response has finished, and is already aborted when read after
 * the client has gone. The reason is the default `AbortError` DOMException,
 * as for Node's own `IncomingMessage#signal`.
 *
 * Node 24.16 to 24.19 and 26.1 to 26.6 abort their own signal after every
 * response, finished or not (nodejs/node#64390), and Node 22 has none, so
 * Express defines it here, the same on every Node version. Assigning
 * `req.signal` sets an own property, as on Node 22 with Express 5.3.0.
 *
 * Not in Express 5.3.0.
 *
 * @return {AbortSignal}
 * @public
 */

Object.defineProperty(req, 'signal', {
  configurable: true,
  enumerable: false,
  get: function signal(this: Request & { [kAbortController]?: AbortController }) {
    const controller = this[kAbortController]
    if (controller) return controller.signal

    const res = this.res

    // No Express app has handled this request yet (in a 'request' listener put
    // in front of the app on an app.listen() server), so there is no response
    // to watch: read what Express 5.3.0 would, Node's
    // own signal (Node 24.16 and 26.1 added it), or undefined on Node 22
    if (!res) return Reflect.get(http.IncomingMessage.prototype, 'signal', this)

    const request = this
    const ac = new AbortController()
    this[kAbortController] = ac

    // a finished response never aborts, so nothing to listen for
    if (res.writableFinished) return ac.signal

    // the client went away before this first read
    if (request.socket.destroyed) {
      ac.abort()
      return ac.signal
    }

    // The response counts as finished only if it finished while the
    // connection was still open. A response ended after the client left (an
    // error handler's 400 for an aborted body, say) is finished by the time
    // 'close' comes, but the client never got it, so the signal aborts.
    let finishedOpen = false
    const onfinish = function onfinish() {
      finishedOpen = !request.socket.destroyed
    }

    // The response's 'close' comes after 'finish' when it finished, and on
    // its own when the connection closed first. The request's 'close' also
    // covers a pipelined request whose response is still queued, which gets
    // no 'close' on Node 22 when the connection closes. A request's 'close'
    // can come early, once its body is read, so the socket decides. Each
    // event fires once per request, so the listeners go away with it.
    const onclose = function onclose() {
      if (!finishedOpen && request.socket.destroyed) ac.abort()
    }

    res.once('finish', onfinish)
    res.once('close', onclose)
    request.once('close', onclose)

    return ac.signal
  },
  // Assigning sets an own property, as it did on Node 22 with Express 5.3.0
  // (a polyfill middleware, for example), where IncomingMessage has no signal
  set: function setSignal(this: Request, value: unknown) {
    Object.defineProperty(this, 'signal', { configurable: true, enumerable: true, writable: true, value: value })
  }
})

/**
 * Helper function for creating a getter on an object.
 *
 * @param {Object} obj
 * @param {String} name
 * @param {Function} getter
 * @private
 */
function defineGetter<K extends keyof Request>(obj: Request, name: K, getter: (this: Request) => Request[K]): void {
  Object.defineProperty(obj, name, {
    configurable: true,
    enumerable: true,
    get: getter
  })
}
