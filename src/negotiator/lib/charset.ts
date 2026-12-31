/**
 * negotiator
 * Copyright(c) 2012 Isaac Z. Schlueter
 * Copyright(c) 2014 Federico Romero
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @private
 */

const parseAccept = require('./accept') as typeof import('./accept')

// Express's copy: our vendored content-type's type (the fork imports the npm one's)
import type { ContentType } from '../../content-type'

/** A charset from an Accept-Charset header, as negotiation compares it. */
interface CharsetSpec {
  charset: string
  q: number
  /** its position in the header */
  i: number
}

/** How well a provided charset matches the header: its position, the charset's position, quality and specificity. */
interface CharsetPriority {
  i?: number
  o: number
  q: number
  s: number
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = preferredCharsets` alone, which tsc puts at
 * the end of the file, with no `__esModule` marker, as in 1.1.0. So the
 * property is set on the function itself, and Node's `import`, which takes
 * the names it lists from the text of the file (cjs-module-lexer), finds it
 * in the `module.exports.preferredCharsets =` line, as in 1.1.0. At run time that line
 * writes to the original exports object, which the final assignment
 * replaces. test/property.js checks the names `import` lists.
 * @public
 */

preferredCharsets.preferredCharsets = preferredCharsets
module.exports.preferredCharsets = preferredCharsets
export = preferredCharsets

/**
 * Module variables.
 * @private
 */

function parseAcceptCharset(accept: string): readonly CharsetSpec[] {
  const cached = parsedAcceptCharsets.get(accept)
  if (cached !== undefined) {
    return cached
  }

  const accepts: Array<ContentType | CharsetSpec> = parseAccept(accept)

  let j = 0
  for (let i = 0; i < accepts.length; i++) {
    const charset = formatCharset(accepts[i] as ContentType, i)
    if (charset) accepts[j++] = charset
  }

  accepts.length = j
  return typeof accept === 'string' ? remember(accept, accepts as CharsetSpec[]) : (accepts as CharsetSpec[])
}

/**
 * Parsed Accept-Charset headers, remembered by header string (not in
 * upstream), the same way as the Accept headers in `mediaType`: at most
 * CACHE_LIMIT entries and none for a header longer than LENGTH_LIMIT, replaced
 * with a new map when full (not cleared; see there why), each list frozen but
 * not its specs. A header that isn't a string is parsed every time, as before.
 * @private
 */

const CACHE_LIMIT = 100
const LENGTH_LIMIT = 1024
let parsedAcceptCharsets = new Map<string, readonly CharsetSpec[]>()

function remember(key: string, value: CharsetSpec[]): readonly CharsetSpec[] {
  Object.freeze(value)
  if (key.length > LENGTH_LIMIT) return value
  if (parsedAcceptCharsets.size >= CACHE_LIMIT) {
    parsedAcceptCharsets = new Map()
  }
  parsedAcceptCharsets.set(key, value)
  return value
}

/**
 * Format a parsed charset for negotiation.
 * @private
 */

function formatCharset(parsed: ContentType, i: number): CharsetSpec | null {
  if (!parsed.type) return null

  return {
    charset: parsed.type,
    q: parsed.parameters.q ? parseFloat(parsed.parameters.q) : 1,
    i: i
  }
}

/**
 * Get the priority of a charset.
 * @private
 */

function getCharsetPriority(charset: string, accepted: readonly CharsetSpec[], index: number): CharsetPriority {
  let priority: CharsetPriority = { o: -1, q: 0, s: 0 }

  for (let i = 0; i < accepted.length; i++) {
    const spec = specify(charset, accepted[i] as CharsetSpec, index)

    if (spec && (priority.s - spec.s || priority.q - spec.q || priority.o - spec.o) < 0) {
      priority = spec
    }
  }

  return priority
}

/**
 * Get the specificity of the charset.
 * @private
 */

function specify(charset: string, spec: CharsetSpec, index: number): CharsetPriority | null {
  let s = 0
  if (spec.charset.toLowerCase() === charset.toLowerCase()) {
    s |= 1
  } else if (spec.charset !== '*') {
    return null
  }

  return {
    i: index,
    o: spec.i,
    q: spec.q,
    s: s
  }
}

/**
 * Get the preferred charsets from an Accept-Charset header.
 * @public
 */

function preferredCharsets(accept: string | undefined, provided?: readonly string[]): string[] {
  // RFC 2616 sec 14.2: no header = *
  const accepts = parseAcceptCharset(accept === undefined ? '*' : accept || '')

  if (!provided) {
    // sorted list of all charsets
    return accepts
      .filter(isQuality)
      .sort(compareSpecs as unknown as (a: CharsetSpec, b: CharsetSpec) => number)
      .map(getFullCharset)
  }

  const priorities = provided.map(function getPriority(type, index) {
    return getCharsetPriority(type, accepts, index)
  })

  // sorted list of accepted charsets
  return priorities
    .filter(isQuality)
    .sort(compareSpecs)
    .map(function getCharset(priority) {
      return provided[priorities.indexOf(priority)] as string
    })
}

/**
 * Compare two specs.
 * @private
 */

function compareSpecs(a: CharsetPriority, b: CharsetPriority): number {
  // upstream's `|| 0` can't be reached: two specs always differ in `i`
  /* c8 ignore next */
  /* node:coverage ignore next */
  return b.q - a.q || b.s - a.s || a.o - b.o || (a.i as number) - (b.i as number) || 0
}

/**
 * Get full charset string.
 * @private
 */

function getFullCharset(spec: CharsetSpec): string {
  return spec.charset
}

/**
 * Check if a spec has any quality.
 * @private
 */

function isQuality(spec: { q: number }): boolean {
  return spec.q > 0
}
