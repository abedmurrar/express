/*!
 * parseurl
 * Copyright(c) 2014 Jonathan Ong
 * Copyright(c) 2014-2017 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { IncomingMessage } from 'node:http'

/**
 * What url.parse() returns, and what this module returns.
 * @private
 */
type NodeUrl = import('node:url').Url

/**
 * A parsed URL as this module caches it: with the value it was parsed
 * from as `_raw`.
 * @private
 */
interface CachedUrl extends NodeUrl {
  _raw?: unknown
}

/**
 * A request, as this module reads and writes it: the URLs it parses and
 * the parsed URLs it caches on it.
 * @private
 */
interface RequestLike {
  url?: unknown
  originalUrl?: unknown
  _parsedUrl?: unknown
  _parsedOriginalUrl?: unknown
}

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 *
 * `url.Url` is the class url.parse() returns: Node.js exports it, but
 * @types/node doesn't declare it, so its type is added here.
 * @private
 */

const url = require('node:url') as typeof import('node:url') & { Url: new () => NodeUrl }
const parse = url.parse
const Url = url.Url

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = parseurl` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 1.3.3 has none.
 *
 * `original` is set on the function itself, so it is there once
 * `module.exports` is the function. Node's `import` takes the names it
 * lists from the text of index.js (cjs-module-lexer), and finds
 * `original` in the `module.exports.original =` line below, as in
 * 1.3.3. At run time that line writes to the original exports object,
 * which the `module.exports = parseurl` at the end then replaces.
 * test/property.js checks the names `import` lists.
 * @public
 */

parseurl.original = originalurl
module.exports.original = originalurl
export = parseurl

/**
 * Parse the `req` url with memoization.
 *
 * @param {ServerRequest} req
 * @return {Object}
 * @public
 */

function parseurl(req: RequestLike): NodeUrl | undefined {
  const url = req.url

  if (url === undefined) {
    // URL is undefined
    return undefined
  }

  const cached = req._parsedUrl

  if (fresh(url, cached)) {
    // Return cached URL parse
    return cached
  }

  // Parse the URL
  const parsed = fastparse(url)
  parsed._raw = url

  return (req._parsedUrl = parsed)
}

/**
 * Parse the `req` original url with fallback and memoization.
 *
 * @param {ServerRequest} req
 * @return {Object}
 * @public
 */

function originalurl(req: RequestLike): NodeUrl | undefined {
  const url = req.originalUrl

  if (typeof url !== 'string') {
    // Fallback
    return parseurl(req)
  }

  const cached = req._parsedOriginalUrl

  if (fresh(url, cached)) {
    // Return cached URL parse
    return cached
  }

  // Parse the URL
  const parsed = fastparse(url)
  parsed._raw = url

  return (req._parsedOriginalUrl = parsed)
}

/**
 * The characters that a plain path and query don't have: `url.parse()` reads
 * such a URL. From https://github.com/joyent/node/pull/7878, whose regular
 * expression is /^(\/[^?#\s]*)(\?[^#\s]*)?$/.
 * @private
 */
const NOT_PLAIN_REGEXP = /[\t\n\f\r #\u00a0\ufeff]/

/**
 * Where the first "?" of a URL that starts with a slash is: -1 without one, and
 * -2 when it has one of the characters of NOT_PLAIN_REGEXP.
 *
 * 1.3.3 has the loop for every URL. Two built-ins take a tenth of its work for a
 * long one, and more than it for a short one.
 * @private
 */

function queryIndex(str: string): number {
  if (str.length > 16) {
    return NOT_PLAIN_REGEXP.test(str) ? -2 : str.indexOf('?')
  }

  let index = -1

  for (let i = 1; i < str.length; i++) {
    switch (str.charCodeAt(i)) {
      case 0x3f /* ?  */:
        if (index === -1) index = i
        break
      case 0x09: /* \t */
      case 0x0a: /* \n */
      case 0x0c: /* \f */
      case 0x0d: /* \r */
      case 0x20: /*    */
      case 0x23: /* #  */
      case 0xa0:
      case 0xfeff:
        return -2
    }
  }

  return index
}

/**
 * Parse the `str` url with fast-path short-cut.
 *
 * Anything but a string goes to url.parse(), which returns a `Url` as it
 * is and throws a TypeError for anything else, as in 1.3.3.
 *
 * @param {string} str
 * @return {Object}
 * @private
 */

function fastparse(str: unknown): CachedUrl {
  if (typeof str !== 'string' || str.charCodeAt(0) !== 0x2f /* / */) {
    return parse(str as string)
  }

  const mark = queryIndex(str)

  if (mark === -2) {
    return parse(str)
  }

  let pathname = str
  let query: string | null = null
  let search: string | null = null

  if (mark !== -1) {
    pathname = str.substring(0, mark)
    query = str.substring(mark + 1)
    search = str.substring(mark)
  }

  // 1.3.3 made a plain object where there is no `Url`; every Node.js this
  // fork runs on has it
  const url: CachedUrl = new Url()

  url.path = str
  url.href = str
  url.pathname = pathname

  if (search !== null) {
    url.query = query
    url.search = search
  }

  return url
}

/**
 * Determine if parsed is still fresh for url.
 *
 * 1.3.3 skipped the `instanceof Url` check where there is no `Url`; every
 * Node.js this fork runs on has it.
 *
 * @param {string} url
 * @param {object} parsedUrl
 * @return {boolean}
 * @private
 */

function fresh(url: unknown, parsedUrl: unknown): parsedUrl is CachedUrl {
  return (
    typeof parsedUrl === 'object' &&
    parsedUrl !== null &&
    parsedUrl instanceof Url &&
    (parsedUrl as CachedUrl)._raw === url
  )
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace parseurl {
  /** The `parseurl` function, and `parseurl.original`. */
  export interface Parseurl {
    (req: IncomingMessage): NodeUrl | undefined
    original(req: IncomingMessage): NodeUrl | undefined
  }
}
