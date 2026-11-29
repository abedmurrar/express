/*!
 * fresh
 * Copyright(c) 2012 TJ Holowaychuk
 * Copyright(c) 2016-2017 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * RegExp to check for no-cache token in Cache-Control. `\s` already
 * matches a tab, so jshttp/fresh#77 left it as it is.
 * @private
 */

const CACHE_CONTROL_NO_CACHE_REGEXP = /(?:^|,)\s*?no-cache\s*?(?:,|$)/

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = fresh` alone. A file with an ES
 * `export` (even of types only) also gets tsc's `__esModule` marker, which
 * `import` then lists as a name; 2.0.0 has none.
 * @public
 */

export = fresh

/**
 * Check freshness of the response using request and response headers.
 *
 * Header values that aren't strings are used as 2.0.0 uses them (a
 * RegExp test or Date.parse turns them into strings, and an If-None-Match
 * array throws), so the casts below add no checks.
 *
 * @param {Object} reqHeaders
 * @param {Object} resHeaders
 * @return {Boolean}
 * @public
 */

function fresh(reqHeaders: fresh.Headers, resHeaders: fresh.Headers): boolean {
  // fields
  const modifiedSince = reqHeaders['if-modified-since']
  const noneMatch = reqHeaders['if-none-match']

  // unconditional request
  if (!modifiedSince && !noneMatch) {
    return false
  }

  // Always return stale when Cache-Control: no-cache
  // to support end-to-end reload requests
  // https://tools.ietf.org/html/rfc2616#section-14.9.4
  const cacheControl = reqHeaders['cache-control']
  if (cacheControl && CACHE_CONTROL_NO_CACHE_REGEXP.test(cacheControl as string)) {
    return false
  }

  // if-none-match takes precedent over if-modified-since
  if (noneMatch) {
    if (noneMatch === '*') {
      return true
    }
    const etag = resHeaders.etag

    if (!etag) {
      return false
    }

    const matches = parseTokenList(noneMatch as string)
    for (let i = 0; i < matches.length; i++) {
      const match = matches[i]
      if (match === etag || match === 'W/' + etag || 'W/' + match === etag) {
        return true
      }
    }

    return false
  }

  // if-modified-since: always set here, because the request is conditional
  // and has no If-None-Match (2.0.0 tested it again, a branch that could
  // never be false)
  const lastModified = resHeaders['last-modified']
  const modifiedStale =
    !lastModified || !(parseHttpDate(lastModified) <= parseHttpDate(modifiedSince as string | string[] | number))

  if (modifiedStale) {
    return false
  }

  return true
}

/**
 * Parse an HTTP Date into a number.
 *
 * @param {string} date
 * @private
 */

function parseHttpDate(date: string | string[] | number): number {
  const timestamp = date && Date.parse(date as string)

  // guard against date.js Date.parse patching (unreachable otherwise: the
  // callers pass truthy values, and Date.parse returns a number)
  /* c8 ignore next */
  /* node:coverage ignore next */
  return typeof timestamp === 'number' ? timestamp : NaN
}

/**
 * Parse a HTTP token list.
 *
 * @param {string} str
 * @private
 */

function parseTokenList(str: string): string[] {
  let end = 0
  const list: string[] = []
  let start = 0

  // gather tokens; a space or a tab (optional whitespace, RFC 9110
  // section 5.6.3) is dropped before and after a token, and kept inside one
  // (tab from jshttp/fresh#77 by spokodev)
  for (let i = 0, len = str.length; i < len; i++) {
    switch (str.charCodeAt(i)) {
      case 0x09 /* HTAB */:
      case 0x20 /*   */:
        if (start === end) {
          start = end = i + 1
        }
        break
      case 0x2c /* , */:
        list.push(str.substring(start, end))
        start = end = i + 1
        break
      default:
        end = i + 1
        break
    }
  }

  // final token
  list.push(str.substring(start, end))

  return list
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace fresh {
  /** Request or response headers, as Node gives them (lower-case names). */
  export interface Headers {
    [header: string]: string | string[] | number | undefined
  }

  /** The type of the `fresh` function this module exports. */
  export type Fresh = (reqHeaders: Headers, resHeaders: Headers) => boolean
}
