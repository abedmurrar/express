'use strict'

/**
 * Module dependencies.
 *
 * `side-channel` is replaced by `WeakMap` (`copyInput` only keys it by
 * arrays and plain objects).
 * @private
 */

const utils = require('./utils') as Utils

import type { QsRecord, Utils } from './utils'

/** What `parse()` returns: an object whose values are strings, arrays and nested objects (or what a custom decoder returns). */
export type ParsedQs = QsRecord

/** A custom decoder, called for every key and value with the default decoder, the charset and which of the two it is. */
export type Decoder = (str: string, defaultDecoder: Decoder, charset: string, type: 'key' | 'value') => unknown

/** `parse()` options. */
export interface ParseOptions {
  allowDots?: boolean | undefined
  allowEmptyArrays?: boolean | undefined
  allowPrototypes?: boolean | undefined
  allowSparse?: boolean | undefined
  arrayLimit?: number | undefined
  charset?: 'utf-8' | 'iso-8859-1' | undefined
  charsetSentinel?: boolean | undefined
  comma?: boolean | undefined
  decodeDotInKeys?: boolean | undefined
  decoder?: Decoder | null | undefined
  delimiter?: string | RegExp | undefined
  depth?: number | false | undefined
  duplicates?: 'combine' | 'first' | 'last' | undefined
  ignoreQueryPrefix?: boolean | undefined
  interpretNumericEntities?: boolean | undefined
  parameterLimit?: number | undefined
  parseArrays?: boolean | undefined
  plainObjects?: boolean | undefined
  strictDepth?: boolean | undefined
  strictMerge?: boolean | undefined
  strictNullHandling?: boolean | undefined
  throwOnLimitExceeded?: boolean | undefined
}

/** `parse()` itself. */
export type ParseFunction = (str: string | object | null | undefined, opts?: ParseOptions) => ParsedQs

/** The options once `normalizeParseOptions` has filled in the defaults. */
interface NormalizedParseOptions {
  allowDots: boolean
  allowEmptyArrays: boolean
  allowPrototypes: boolean
  allowSparse: boolean
  arrayLimit: number
  charset: 'utf-8' | 'iso-8859-1'
  charsetSentinel: boolean
  comma: boolean
  decodeDotInKeys: boolean
  decoder: Decoder
  delimiter: string | RegExp
  depth: number
  duplicates: 'combine' | 'first' | 'last'
  ignoreQueryPrefix: boolean
  interpretNumericEntities: boolean
  parameterLimit: number
  parseArrays: boolean
  plainObjects: boolean
  strictDepth: boolean
  strictMerge: boolean
  strictNullHandling: boolean
  throwOnLimitExceeded: boolean
}

interface CopyItem {
  source: object
  target: object
}

const has = Object.prototype.hasOwnProperty
const isArray = Array.isArray as (value: unknown) => value is unknown[]
const getPrototypeOf = Object.getPrototypeOf
const fromCharCode = String.fromCharCode

const isPlainContainer = function isPlainContainer(value: unknown): value is unknown[] | QsRecord {
  if (!value || typeof value !== 'object') {
    return false
  }
  if (isArray(value)) {
    return true
  }
  const proto = getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const emptyCopyOf = function emptyCopyOf(value: object): unknown[] | QsRecord {
  if (isArray(value)) {
    const arr: unknown[] = []
    arr.length = value.length
    return arr
  }
  return getPrototypeOf(value) === null ? { __proto__: null } : {}
}

// `merge` and `compact` modify the containers they are given, so copy the caller's arrays and plain objects first
const copyInput = function copyInput(input: object): QsRecord {
  const copies = new WeakMap<object, unknown[] | QsRecord>()
  const result: QsRecord = {}
  const queue: CopyItem[] = [{ source: input, target: result }]

  for (let i = 0; i < queue.length; ++i) {
    const source = (queue[i] as CopyItem).source
    const target = (queue[i] as CopyItem).target
    const keys = Object.keys(source)
    for (let j = 0; j < keys.length; ++j) {
      const value = (source as QsRecord)[keys[j] as string]
      // `target[key] =` would invoke the `__proto__` setter. `setProperty` stores that key as data.
      if (isPlainContainer(value)) {
        if (!copies.has(value)) {
          const copy = emptyCopyOf(value)
          copies.set(value, copy)
          queue[queue.length] = { source: value, target: copy }
        }
        utils.setProperty(target, keys[j] as string, copies.get(value))
      } else {
        utils.setProperty(target, keys[j] as string, value)
      }
    }
  }

  return result
}

const defaults: NormalizedParseOptions = {
  allowDots: false,
  allowEmptyArrays: false,
  allowPrototypes: false,
  allowSparse: false,
  arrayLimit: 20,
  charset: 'utf-8',
  charsetSentinel: false,
  comma: false,
  decodeDotInKeys: false,
  decoder: utils.decode,
  delimiter: '&',
  depth: 5,
  duplicates: 'combine',
  ignoreQueryPrefix: false,
  interpretNumericEntities: false,
  parameterLimit: 1000,
  parseArrays: true,
  plainObjects: false,
  strictDepth: false,
  strictMerge: true,
  strictNullHandling: false,
  throwOnLimitExceeded: false
}

const interpretNumericEntities = function (str: string): string {
  return str.replace(/&#(\d+);/g, function ($0: string, numberStr: string): string {
    let c = parseInt(numberStr, 10)
    if (c > 0xffff && c <= 0x10ffff) {
      // `String.fromCodePoint` is not available in every supported engine, so build the surrogate pair by hand
      c -= 0x10000
      return fromCharCode(0xd800 | (c >> 10), 0xdc00 | (c & 0x3ff))
    }
    return fromCharCode(c)
  })
}

const parseArrayValue = function (val: unknown, options: NormalizedParseOptions, currentArrayLength: number): unknown {
  if (val && typeof val === 'string' && options.comma && val.indexOf(',') > -1) {
    if (options.throwOnLimitExceeded) {
      let commaCount = 0
      let commaIndex = val.indexOf(',')
      while (commaIndex > -1) {
        commaCount += 1
        if (commaCount >= options.arrayLimit) {
          throw new RangeError(
            'Array limit exceeded. Only ' +
              options.arrayLimit +
              ' element' +
              (options.arrayLimit === 1 ? '' : 's') +
              ' allowed in an array.'
          )
        }
        commaIndex = val.indexOf(',', commaIndex + 1)
      }
    }
    return val.split(',')
  }

  if (options.throwOnLimitExceeded && currentArrayLength >= options.arrayLimit && currentArrayLength > 0) {
    throw new RangeError(
      'Array limit exceeded. Only ' +
        options.arrayLimit +
        ' element' +
        (options.arrayLimit === 1 ? '' : 's') +
        ' allowed in an array.'
    )
  }

  return val
}

// This is what browsers will submit when the ✓ character occurs in an
// application/x-www-form-urlencoded body and the encoding of the page containing
// the form is iso-8859-1, or when the submitted form has an accept-charset
// attribute of iso-8859-1. Presumably also with other charsets that do not contain
// the ✓ character, such as us-ascii.
const isoSentinel = 'utf8=%26%2310003%3B' // encodeURIComponent('&#10003;')

// These are the percent-encoded utf-8 octets representing a checkmark, indicating that the request actually is utf-8 encoded.
const charsetSentinel = 'utf8=%E2%9C%93' // encodeURIComponent('✓')

const parseValues = function parseQueryStringValues(str: string, options: NormalizedParseOptions): QsRecord {
  const obj: QsRecord = { __proto__: null }

  let cleanStr = options.ignoreQueryPrefix ? str.replace(/^\?/, '') : str
  cleanStr = cleanStr.replace(/%5B/gi, '[').replace(/%5D/gi, ']')

  const limit = options.parameterLimit === Infinity ? void undefined : options.parameterLimit
  const parts = cleanStr.split(
    options.delimiter,
    options.throwOnLimitExceeded && typeof limit !== 'undefined' ? limit + 1 : limit
  )

  if (options.throwOnLimitExceeded && typeof limit !== 'undefined' && parts.length > limit) {
    throw new RangeError(
      'Parameter limit exceeded. Only ' + limit + ' parameter' + (limit === 1 ? '' : 's') + ' allowed.'
    )
  }

  let skipIndex = -1 // Keep track of where the utf8 sentinel was found
  let i: number

  let charset = options.charset
  if (options.charsetSentinel) {
    for (i = 0; i < parts.length; ++i) {
      if ((parts[i] as string).indexOf('utf8=') === 0) {
        if (parts[i] === charsetSentinel) {
          charset = 'utf-8'
        } else if (parts[i] === isoSentinel) {
          charset = 'iso-8859-1'
        }
        skipIndex = i
        i = parts.length // The eslint settings do not allow break;
      }
    }
  }

  for (i = 0; i < parts.length; ++i) {
    if (i === skipIndex) {
      continue
    }
    const part = parts[i] as string

    const bracketEqualsPos = part.indexOf(']=')
    const pos = bracketEqualsPos === -1 ? part.indexOf('=') : bracketEqualsPos + 1

    // `[]` belongs to the key, so look for it at the split point, not anywhere in the part
    const isEmptyBracketKey = pos > 1 && part.slice(pos - 2, pos) === '[]'

    let key: PropertyKey | null
    let val: unknown
    if (pos === -1) {
      key = options.decoder(part, defaults.decoder, charset, 'key') as PropertyKey | null
      val = options.strictNullHandling ? null : ''
    } else {
      key = options.decoder(part.slice(0, pos), defaults.decoder, charset, 'key') as PropertyKey | null

      if (key !== null) {
        val = utils.maybeMap(
          parseArrayValue(
            part.slice(pos + 1),
            options,
            isArray(obj[key]) && (options.duplicates === 'combine' || isEmptyBracketKey)
              ? (obj[key] as unknown[]).length
              : 0
          ),
          function (encodedVal: unknown): unknown {
            return options.decoder(encodedVal as string, defaults.decoder, charset, 'value')
          }
        )
      }
    }

    if (val && options.interpretNumericEntities && charset === 'iso-8859-1') {
      val = utils.maybeMap(val, function (value: unknown): unknown {
        return value ? interpretNumericEntities(String(value)) : value
      })
    }

    if (isEmptyBracketKey) {
      val = isArray(val) ? [val] : val
    }

    if (options.comma && isArray(val) && val.length > options.arrayLimit) {
      val = utils.combine([], val, options.arrayLimit, options.plainObjects, options.throwOnLimitExceeded)
    }

    if (key !== null) {
      const existing = has.call(obj, key)
      if (existing && (options.duplicates === 'combine' || isEmptyBracketKey)) {
        obj[key] = utils.combine(obj[key], val, options.arrayLimit, options.plainObjects, options.throwOnLimitExceeded)
      } else if (!existing || options.duplicates === 'last') {
        obj[key] = val
      }
    }
  }

  return obj
}

const stripWrappingBrackets = function stripWrappingBrackets(key: string): string {
  return key.charAt(0) === '[' && key.charAt(key.length - 1) === ']' ? key.slice(1, -1) : key
}

const parseObject = function (
  chain: string[],
  val: unknown,
  options: NormalizedParseOptions,
  valuesParsed: boolean
): unknown {
  let currentArrayLength = 0
  if (chain.length > 0 && chain[chain.length - 1] === '[]') {
    const parentKey = chain.slice(0, -1).join('')
    currentArrayLength =
      Array.isArray(val) && (val as unknown as QsRecord)[parentKey]
        ? ((val as unknown as QsRecord)[parentKey] as unknown[]).length
        : 0
  }

  let leaf = valuesParsed ? val : parseArrayValue(val, options, currentArrayLength)

  for (let i = chain.length - 1; i >= 0; --i) {
    let obj: QsRecord | unknown[]
    const root = chain[i] as string

    if (root === '[]' && options.parseArrays) {
      if (utils.isOverflow(leaf)) {
        // leaf is already an overflow object, preserve it
        obj = leaf
      } else {
        obj =
          options.allowEmptyArrays && (leaf === '' || (options.strictNullHandling && leaf === null))
            ? []
            : utils.combine([], leaf, options.arrayLimit, options.plainObjects, options.throwOnLimitExceeded)
      }
    } else {
      obj = options.plainObjects ? { __proto__: null } : {}
      const cleanRoot = stripWrappingBrackets(root)
      const decodedRoot = options.decodeDotInKeys ? cleanRoot.replace(/%2E/gi, '.') : cleanRoot
      const index = parseInt(decodedRoot, 10)
      const isValidArrayIndex =
        !isNaN(index) && root !== decodedRoot && String(index) === decodedRoot && index >= 0 && options.parseArrays
      if (!options.parseArrays && decodedRoot === '') {
        obj[0] = leaf
      } else if (isValidArrayIndex && index < options.arrayLimit) {
        obj = []
        obj[index] = leaf
      } else if (isValidArrayIndex && options.throwOnLimitExceeded) {
        throw new RangeError(
          'Array limit exceeded. Only ' +
            options.arrayLimit +
            ' element' +
            (options.arrayLimit === 1 ? '' : 's') +
            ' allowed in an array.'
        )
      } else if (isValidArrayIndex) {
        obj[index] = leaf
        utils.markOverflow(obj, index)
      } else if (decodedRoot !== '__proto__') {
        obj[decodedRoot] = leaf
      }
    }

    leaf = obj
  }

  return leaf
}

// Behaves like `key.replace(/\.([^.[]+)/g, '[$1]')`, but only rewrites a dot
// that sits at bracket depth 0. A literal dot already inside a `[...]` segment
// is left untouched instead of corrupting the key (e.g. "outer[a.b]"). (#617)
const topLevelDotsToBrackets = function topLevelDotsToBrackets(key: string): string {
  let result = ''
  let depth = 0
  for (let i = 0; i < key.length; i += 1) {
    const cu = key.charCodeAt(i)
    if (cu === 0x5b) {
      // '['
      depth += 1
      result += '['
    } else if (cu === 0x5d) {
      // ']'
      if (depth > 0) {
        depth -= 1
      }
      result += ']'
    } else if (
      cu === 0x2e && // '.'
      depth === 0 &&
      i + 1 < key.length &&
      key.charCodeAt(i + 1) !== 0x2e && // not another '.'
      key.charCodeAt(i + 1) !== 0x5b // not '['
    ) {
      const start = i + 1
      let j = start
      while (j < key.length && key.charCodeAt(j) !== 0x2e && key.charCodeAt(j) !== 0x5b) {
        j += 1
      }
      result += '[' + key.slice(start, j) + ']'
      i = j - 1
    } else {
      result += key.charAt(i)
    }
  }
  return result
}

// Split a key like "a[b][c[]]" into ['a', '[b]', '[c[]]'] while preserving
// qs parse semantics for depth/prototype guards.
const splitKeyIntoSegments = function splitKeyIntoSegments(
  originalKey: string,
  options: NormalizedParseOptions
): string[] | undefined {
  const key = options.allowDots ? topLevelDotsToBrackets(originalKey) : originalKey

  // depth <= 0 keeps the whole key as one segment
  if (options.depth <= 0) {
    // `parseObject` strips one wrapping bracket pair, so guard the key it will store ("[toString]" -> "toString")
    if (!options.plainObjects && has.call(Object.prototype, stripWrappingBrackets(key))) {
      if (!options.allowPrototypes) {
        return
      }
    }

    return [key]
  }

  const segments: string[] = []

  // parent before the first '[' (may be empty if key starts with '[')
  const first = key.indexOf('[')
  const parent = first >= 0 ? key.slice(0, first) : key
  if (parent) {
    if (!options.plainObjects && has.call(Object.prototype, parent)) {
      if (!options.allowPrototypes) {
        return
      }
    }

    segments[segments.length] = parent
  }

  const n = key.length
  let open = first
  let collected = 0

  while (open >= 0 && collected < options.depth) {
    let level = 1
    let i = open + 1
    let close = -1

    // balance nested '[' and ']' inside this bracket group using a nesting level counter
    while (i < n && close < 0) {
      const cu = key.charCodeAt(i)
      if (cu === 0x5b) {
        // '['
        level += 1
      } else if (cu === 0x5d) {
        // ']'
        level -= 1
        if (level === 0) {
          close = i // found matching close; loop will exit by condition
        }
      }
      i += 1
    }

    if (close < 0) {
      // Unterminated group: wrap the raw remainder in one bracket pair so it stays
      // a single literal segment (e.g. "[[]b" -> "[[]b]"); we do not infer missing ']'.
      segments[segments.length] = '[' + key.slice(open) + ']'
      return segments
    }

    const seg = key.slice(open, close + 1)
    // prototype guard for the content of this group
    const content = seg.slice(1, -1)
    if (!options.plainObjects && has.call(Object.prototype, content) && !options.allowPrototypes) {
      return
    }

    segments[segments.length] = seg
    collected += 1

    // find the next '[' after this balanced group
    open = key.indexOf('[', close + 1)
  }

  if (open >= 0) {
    if (options.strictDepth === true) {
      throw new RangeError('Input depth exceeded depth option of ' + options.depth + ' and strictDepth is true')
    }

    segments[segments.length] = '[' + key.slice(open) + ']'
  }

  return segments
}

const parseKeys = function parseQueryStringKeys(
  givenKey: string,
  val: unknown,
  options: NormalizedParseOptions,
  valuesParsed: boolean
): unknown {
  if (!givenKey) {
    return
  }

  const keys = splitKeyIntoSegments(givenKey, options)

  if (!keys) {
    return
  }

  return parseObject(keys, val, options, valuesParsed)
}

const normalizeParseOptions = function normalizeParseOptions(opts?: ParseOptions): NormalizedParseOptions {
  if (!opts) {
    return defaults
  }

  if (typeof opts.allowEmptyArrays !== 'undefined' && typeof opts.allowEmptyArrays !== 'boolean') {
    throw new TypeError('`allowEmptyArrays` option can only be `true` or `false`, when provided')
  }

  if (typeof opts.decodeDotInKeys !== 'undefined' && typeof opts.decodeDotInKeys !== 'boolean') {
    throw new TypeError('`decodeDotInKeys` option can only be `true` or `false`, when provided')
  }

  if (opts.decoder !== null && typeof opts.decoder !== 'undefined' && typeof opts.decoder !== 'function') {
    throw new TypeError('Decoder has to be a function.')
  }

  if (typeof opts.charset !== 'undefined' && opts.charset !== 'utf-8' && opts.charset !== 'iso-8859-1') {
    throw new TypeError('The charset option must be either utf-8, iso-8859-1, or undefined')
  }

  if (typeof opts.throwOnLimitExceeded !== 'undefined' && typeof opts.throwOnLimitExceeded !== 'boolean') {
    throw new TypeError('`throwOnLimitExceeded` option must be a boolean')
  }

  const charset = typeof opts.charset === 'undefined' ? defaults.charset : opts.charset

  const duplicates = typeof opts.duplicates === 'undefined' ? defaults.duplicates : opts.duplicates

  if (duplicates !== 'combine' && duplicates !== 'first' && duplicates !== 'last') {
    throw new TypeError('The duplicates option must be either combine, first, or last')
  }

  const allowDots =
    typeof opts.allowDots === 'undefined'
      ? opts.decodeDotInKeys === true
        ? true
        : defaults.allowDots
      : !!opts.allowDots

  return {
    allowDots: allowDots,
    allowEmptyArrays: typeof opts.allowEmptyArrays === 'boolean' ? !!opts.allowEmptyArrays : defaults.allowEmptyArrays,
    allowPrototypes: typeof opts.allowPrototypes === 'boolean' ? opts.allowPrototypes : defaults.allowPrototypes,
    allowSparse: typeof opts.allowSparse === 'boolean' ? opts.allowSparse : defaults.allowSparse,
    arrayLimit: typeof opts.arrayLimit === 'number' ? opts.arrayLimit : defaults.arrayLimit,
    charset: charset,
    charsetSentinel: typeof opts.charsetSentinel === 'boolean' ? opts.charsetSentinel : defaults.charsetSentinel,
    comma: typeof opts.comma === 'boolean' ? opts.comma : defaults.comma,
    decodeDotInKeys: typeof opts.decodeDotInKeys === 'boolean' ? opts.decodeDotInKeys : defaults.decodeDotInKeys,
    decoder: typeof opts.decoder === 'function' ? opts.decoder : defaults.decoder,
    delimiter:
      typeof opts.delimiter === 'string' || utils.isRegExp(opts.delimiter) ? opts.delimiter : defaults.delimiter,
    // eslint-disable-next-line no-implicit-coercion, no-extra-parens
    depth: typeof opts.depth === 'number' || opts.depth === false ? +opts.depth : defaults.depth,
    duplicates: duplicates,
    ignoreQueryPrefix: opts.ignoreQueryPrefix === true,
    interpretNumericEntities:
      typeof opts.interpretNumericEntities === 'boolean'
        ? opts.interpretNumericEntities
        : defaults.interpretNumericEntities,
    parameterLimit: typeof opts.parameterLimit === 'number' ? opts.parameterLimit : defaults.parameterLimit,
    parseArrays: opts.parseArrays !== false,
    plainObjects: typeof opts.plainObjects === 'boolean' ? opts.plainObjects : defaults.plainObjects,
    strictDepth: typeof opts.strictDepth === 'boolean' ? !!opts.strictDepth : defaults.strictDepth,
    strictMerge: typeof opts.strictMerge === 'boolean' ? !!opts.strictMerge : defaults.strictMerge,
    strictNullHandling:
      typeof opts.strictNullHandling === 'boolean' ? opts.strictNullHandling : defaults.strictNullHandling,
    throwOnLimitExceeded: typeof opts.throwOnLimitExceeded === 'boolean' ? opts.throwOnLimitExceeded : false
  }
}

module.exports = function (str: string | object | null | undefined, opts?: ParseOptions): ParsedQs {
  const options = normalizeParseOptions(opts)

  if (str === '' || str === null || typeof str === 'undefined') {
    return options.plainObjects ? { __proto__: null } : {}
  }

  const tempObj = typeof str === 'string' ? parseValues(str, options) : copyInput(str)
  let obj: QsRecord = options.plainObjects ? { __proto__: null } : {}

  // Iterate over the keys and setup the new object

  const keys = Object.keys(tempObj)
  for (let i = 0; i < keys.length; ++i) {
    const key = keys[i] as string
    const newObj = parseKeys(key, tempObj[key], options, typeof str === 'string')
    obj = utils.merge(obj, newObj, options) as QsRecord
  }

  if (options.allowSparse === true) {
    return obj
  }

  return utils.compact(obj) as QsRecord
}
