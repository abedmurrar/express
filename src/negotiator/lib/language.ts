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

// Express's copy: our vendored content-type (the fork requires the npm one)
const contentType = require('../../content-type') as { parse: import('../../content-type').Parse }
const parseAccept = require('./accept') as typeof import('./accept')

import type { ContentType } from '../../content-type'

/** A language range from an Accept-Language header, as negotiation compares it. */
interface LanguageSpec {
  prefix: string
  suffix: string | undefined
  q: number
  /** its position in the header */
  i: number
  full: string
  /** both in lower case, as they are compared */
  prefixLower: string
  fullLower: string
}

/** How well a provided language matches the header: its position, the range's position, quality and specificity. */
interface LanguagePriority {
  i?: number
  o: number
  q: number
  s: number
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = preferredLanguages` alone, which tsc puts at
 * the end of the file, with no `__esModule` marker, as in 1.1.0. So the
 * property is set on the function itself, and Node's `import`, which takes
 * the names it lists from the text of the file (cjs-module-lexer), finds it
 * in the `module.exports.preferredLanguages =` line, as in 1.1.0. At run time that line
 * writes to the original exports object, which the final assignment
 * replaces. test/property.js checks the names `import` lists.
 * @public
 */

preferredLanguages.preferredLanguages = preferredLanguages
module.exports.preferredLanguages = preferredLanguages
export = preferredLanguages

/**
 * Module variables.
 * @private
 */

function parseAcceptLanguage(accept: string): readonly LanguageSpec[] {
  const cached = parsedAcceptLanguages.get(accept)
  if (cached !== undefined) {
    return cached
  }

  const accepts: Array<ContentType | LanguageSpec> = parseAccept(accept)

  let j = 0
  for (let i = 0; i < accepts.length; i++) {
    const language = formatLanguage(accepts[i] as ContentType, i)
    if (language) accepts[j++] = language
  }

  accepts.length = j
  return typeof accept === 'string' ? remember(accept, accepts as LanguageSpec[]) : (accepts as LanguageSpec[])
}

/**
 * Parsed Accept-Language headers, remembered by header string (not in
 * upstream), the same way as the Accept headers in `mediaType`: at most
 * CACHE_LIMIT entries and none for a header longer than LENGTH_LIMIT, replaced
 * with a new map when full (not cleared; see there why), each list frozen but
 * not its specs. A header that isn't a string is parsed every time, as before.
 * @private
 */

const CACHE_LIMIT = 100
const LENGTH_LIMIT = 1024
let parsedAcceptLanguages = new Map<string, readonly LanguageSpec[]>()

function remember(key: string, value: LanguageSpec[]): readonly LanguageSpec[] {
  Object.freeze(value)
  if (key.length > LENGTH_LIMIT) return value
  if (parsedAcceptLanguages.size >= CACHE_LIMIT) {
    parsedAcceptLanguages = new Map()
  }
  parsedAcceptLanguages.set(key, value)
  return value
}

/**
 * Format a parsed language for negotiation.
 * @private
 */

function formatLanguage(parsed: ContentType, i: number): LanguageSpec | null {
  if (!parsed.type) return null

  const hyphen = parsed.type.indexOf('-')
  const prefix = hyphen === -1 ? parsed.type : parsed.type.slice(0, hyphen)
  const suffix = hyphen === -1 ? undefined : parsed.type.slice(hyphen + 1)

  return {
    prefix: prefix,
    suffix: suffix,
    q: parsed.parameters.q ? parseFloat(parsed.parameters.q) : 1,
    i: i,
    full: parsed.type,
    prefixLower: prefix.toLowerCase(),
    fullLower: parsed.type.toLowerCase()
  }
}

/**
 * Get the priority of a language.
 * @private
 */

function getLanguagePriority(language: string, accepted: readonly LanguageSpec[], index: number): LanguagePriority {
  let priority: LanguagePriority = { o: -1, q: 0, s: 0 }

  if (accepted.length === 0) return priority

  // once, where upstream parses it again for each range of the header
  const provided = formatLanguage(contentType.parse(language), 0)
  if (!provided) return priority

  for (let i = 0; i < accepted.length; i++) {
    const spec = specify(provided, accepted[i] as LanguageSpec, index)

    if (spec && (priority.s - spec.s || priority.q - spec.q || priority.o - spec.o) < 0) {
      priority = spec
    }
  }

  return priority
}

/**
 * Get the specificity of the language.
 * @private
 */

function specify(p: LanguageSpec, spec: LanguageSpec, index: number): LanguagePriority | null {
  let s = 0
  if (spec.fullLower === p.fullLower) {
    s |= 4
  } else if (spec.prefixLower === p.fullLower) {
    s |= 2
  } else if (spec.fullLower === p.prefixLower) {
    s |= 1
  } else if (spec.full !== '*') {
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
 * Get the preferred languages from an Accept-Language header.
 * @public
 */

function preferredLanguages(accept: string | undefined, provided?: readonly string[]): string[] {
  // RFC 2616 sec 14.4: no header = *
  const accepts = parseAcceptLanguage(accept === undefined ? '*' : accept || '')

  if (!provided) {
    // sorted list of all languages
    return accepts
      .filter(isQuality)
      .sort(compareSpecs as unknown as (a: LanguageSpec, b: LanguageSpec) => number)
      .map(getFullLanguage)
  }

  const priorities = provided.map(function getPriority(type, index) {
    return getLanguagePriority(type, accepts, index)
  })

  // sorted list of accepted languages
  return priorities
    .filter(isQuality)
    .sort(compareSpecs)
    .map(function getLanguage(priority) {
      return provided[priorities.indexOf(priority)] as string
    })
}

/**
 * Compare two specs.
 * @private
 */

function compareSpecs(a: LanguagePriority, b: LanguagePriority): number {
  // upstream's `|| 0` can't be reached: two specs always differ in `i`
  /* c8 ignore next */
  /* node:coverage ignore next */
  return b.q - a.q || b.s - a.s || a.o - b.o || (a.i as number) - (b.i as number) || 0
}

/**
 * Get full language string.
 * @private
 */

function getFullLanguage(spec: LanguageSpec): string {
  return spec.full
}

/**
 * Check if a spec has any quality.
 * @private
 */

function isQuality(spec: { q: number }): boolean {
  return spec.q > 0
}
