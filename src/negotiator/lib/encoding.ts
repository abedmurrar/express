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

/** A coding from an Accept-Encoding header, as negotiation compares it. */
interface EncodingSpec {
  encoding: string
  q: number
  /** its position in the header */
  i: number
}

/** How well a provided encoding matches the header: its position, the coding's position, quality and specificity. */
interface EncodingPriority {
  encoding: string
  i?: number | undefined
  o: number
  q: number
  s: number
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = preferredEncodings` alone, which tsc puts at
 * the end of the file, with no `__esModule` marker, as in 1.1.0. So the
 * property is set on the function itself, and Node's `import`, which takes
 * the names it lists from the text of the file (cjs-module-lexer), finds it
 * in the `module.exports.preferredEncodings =` line, as in 1.1.0. At run time that line
 * writes to the original exports object, which the final assignment
 * replaces. test/property.js checks the names `import` lists.
 * @public
 */

preferredEncodings.preferredEncodings = preferredEncodings
module.exports.preferredEncodings = preferredEncodings
export = preferredEncodings

/**
 * Module variables.
 * @private
 */

function parseAcceptEncoding(accept: string): readonly EncodingSpec[] {
  const cached = parsedAcceptEncodings.get(accept)
  if (cached !== undefined) {
    return cached
  }

  const accepts: Array<ContentType | EncodingSpec> = parseAccept(accept)
  let hasIdentity: EncodingPriority | boolean | null = false
  let minQuality = 1

  let i = 0
  let j = 0
  for (; i < accepts.length; i++) {
    const encoding = formatEncoding(accepts[i] as ContentType, i)

    if (encoding) {
      accepts[j++] = encoding
      hasIdentity = hasIdentity || specify('identity', encoding)
      minQuality = Math.min(minQuality, encoding.q || 1)
    }
  }

  if (!hasIdentity) {
    /*
     * If identity doesn't explicitly appear in the accept-encoding header,
     * it's added to the list of acceptable encoding with the lowest q
     */
    accepts[j++] = {
      encoding: 'identity',
      q: minQuality,
      i: i
    }
  }

  accepts.length = j
  return typeof accept === 'string' ? remember(accept, accepts as EncodingSpec[]) : (accepts as EncodingSpec[])
}

/**
 * Parsed Accept-Encoding headers, remembered by header string (not in
 * upstream), the same way as the Accept headers in `mediaType`: at most
 * CACHE_LIMIT entries and none for a header longer than LENGTH_LIMIT, replaced
 * with a new map when full (not cleared; see there why), each list frozen but
 * not its specs. A header that isn't a string is parsed every time, as before.
 * @private
 */

const CACHE_LIMIT = 100
const LENGTH_LIMIT = 1024
let parsedAcceptEncodings = new Map<string, readonly EncodingSpec[]>()

function remember(key: string, value: EncodingSpec[]): readonly EncodingSpec[] {
  Object.freeze(value)
  if (key.length > LENGTH_LIMIT) return value
  if (parsedAcceptEncodings.size >= CACHE_LIMIT) {
    parsedAcceptEncodings = new Map()
  }
  parsedAcceptEncodings.set(key, value)
  return value
}

/**
 * Format a parsed encoding for negotiation.
 * @private
 */

function formatEncoding(parsed: ContentType, i: number): EncodingSpec | null {
  if (!parsed.type) return null

  return {
    encoding: parsed.type,
    q: parsed.parameters.q ? parseFloat(parsed.parameters.q) : 1,
    i: i
  }
}

/**
 * Get the priority of an encoding.
 * @private
 */

function getEncodingPriority(encoding: string, accepted: readonly EncodingSpec[], index: number): EncodingPriority {
  let priority: EncodingPriority = { encoding: encoding, o: -1, q: 0, s: 0 }

  for (let i = 0; i < accepted.length; i++) {
    const spec = specify(encoding, accepted[i] as EncodingSpec, index)

    if (spec && (priority.s - spec.s || priority.q - spec.q || priority.o - spec.o) < 0) {
      priority = spec
    }
  }

  return priority
}

/**
 * Get the specificity of the encoding.
 * @private
 */

function specify(encoding: string, spec: EncodingSpec, index?: number): EncodingPriority | null {
  let s = 0
  if (spec.encoding.toLowerCase() === encoding.toLowerCase()) {
    s |= 1
  } else if (spec.encoding !== '*') {
    return null
  }

  return {
    encoding: encoding,
    i: index,
    o: spec.i,
    q: spec.q,
    s: s
  }
}

/**
 * Get the preferred encodings from an Accept-Encoding header.
 * @public
 */

function preferredEncodings(
  accept: string | undefined,
  provided?: readonly string[],
  preferred?: readonly string[]
): string[] {
  const accepts = parseAcceptEncoding(accept || '')

  const comparator = preferred
    ? function comparator(a: EncodingPriority, b: EncodingPriority): number {
        if (a.q !== b.q) {
          return b.q - a.q // higher quality first
        }

        const aPreferred = preferred.indexOf(a.encoding)
        const bPreferred = preferred.indexOf(b.encoding)

        if (aPreferred === -1 && bPreferred === -1) {
          // consider the original specifity/order
          return b.s - a.s || a.o - b.o || (a.i as number) - (b.i as number)
        }

        if (aPreferred !== -1 && bPreferred !== -1) {
          return aPreferred - bPreferred // consider the preferred order
        }

        return aPreferred === -1 ? 1 : -1 // preferred first
      }
    : compareSpecs

  if (!provided) {
    // sorted list of all encodings
    return accepts
      .filter(isQuality)
      .sort(comparator as unknown as (a: EncodingSpec, b: EncodingSpec) => number)
      .map(getFullEncoding)
  }

  const priorities = provided.map(function getPriority(type, index) {
    return getEncodingPriority(type, accepts, index)
  })

  // sorted list of accepted encodings
  return priorities
    .filter(isQuality)
    .sort(comparator)
    .map(function getEncoding(priority) {
      return provided[priorities.indexOf(priority)] as string
    })
}

/**
 * Compare two specs.
 * @private
 */

function compareSpecs(a: EncodingPriority, b: EncodingPriority): number {
  return b.q - a.q || b.s - a.s || a.o - b.o || (a.i as number) - (b.i as number)
}

/**
 * Get full encoding string.
 * @private
 */

function getFullEncoding(spec: EncodingSpec): string {
  return spec.encoding
}

/**
 * Check if a spec has any quality.
 * @private
 */

function isQuality(spec: { q: number }): boolean {
  return spec.q > 0
}
