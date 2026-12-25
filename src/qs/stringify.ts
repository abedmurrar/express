'use strict'

/**
 * Module dependencies.
 *
 * `side-channel` is replaced by `Map` (see `Channel` below).
 * @private
 */

import utils = require('./utils')
import formats = require('./formats')
const has = Object.prototype.hasOwnProperty

import type {
  ArrayFormat,
  Encoder,
  FilterFunction,
  FormatName,
  Formatter,
  QsRecord,
  SortFunction,
  StringifyOptions
} from './types'

/** The options once `normalizeStringifyOptions` has filled in the defaults (`defaults` itself also has `indices`). */
interface NormalizedStringifyOptions {
  addQueryPrefix: boolean
  allowDots: boolean
  allowEmptyArrays: boolean
  arrayFormat: ArrayFormat
  charset: 'utf-8' | 'iso-8859-1'
  charsetSentinel: boolean
  commaRoundTrip: boolean
  delimiter: string
  depth: number
  encode: boolean
  encodeDotInKeys: boolean
  encoder: Encoder
  encodeValuesOnly: boolean
  filter: FilterFunction | unknown[] | undefined
  format: FormatName
  formatter: Formatter
  indices?: boolean
  serializeDate: (date: Date) => unknown
  skipNulls: boolean
  sort?: SortFunction | null
  strictNullHandling: boolean
}

type GenerateArrayPrefix = ((prefix: string, key: string) => string) | 'comma'

/** Where an object being recursed into sits on the current path: its depth, and the step back to its previous occurrence. */
interface Occurrence {
  depth: number
  step: number
}

/**
 * For cycle detection, each object being recursed into, mapped to its
 * nearest enclosing occurrence on the current path. A `Map`, not a
 * `WeakMap`: with a `filter` function the key is the value before the
 * filter runs, so it can be a primitive (a filter that turns a string into
 * an object), which `side-channel` kept in a `Map` too. The channel lives
 * only as long as one `stringify()` call.
 */
type Channel = Map<unknown, Occurrence>

const arrayPrefixGenerators = {
  brackets: function brackets(prefix: string): string {
    return prefix + '[]'
  },
  comma: 'comma' as const,
  indices: function indices(prefix: string, key: string): string {
    return prefix + '[' + key + ']'
  },
  repeat: function repeat(prefix: string): string {
    return prefix
  }
}

const isArray = Array.isArray as (value: unknown) => value is unknown[]
const push = Array.prototype.push
const pushToArray = function (arr: string[], valueOrArray: string | string[]): void {
  push.apply(arr, isArray(valueOrArray) ? valueOrArray : [valueOrArray])
}

const toISO = Date.prototype.toISOString
const arrayJoin = Array.prototype.join
const arrayToString = Array.prototype.toString

// the comma format joins a nested array into the same value, so the Dates in it are serialized the same way,
// and an array that is already being joined renders as empty, as in `utils.toCoercible`
const serializeJoinedDates = function serializeJoinedDates(
  value: unknown,
  serializeDate: (date: Date) => unknown,
  ancestors?: WeakMap<object, boolean>
): unknown {
  if (value instanceof Date) {
    return serializeDate(value)
  }
  if (!isArray(value) || value.toString !== arrayToString || value.join !== arrayJoin) {
    return value
  }
  const joining = ancestors || new WeakMap<object, boolean>()
  if (joining.has(value)) {
    return ''
  }
  joining.set(value, true)
  let copy: unknown[] | undefined
  for (let i = 0; i < value.length; i += 1) {
    const serialized = serializeJoinedDates(value[i], serializeDate, joining)
    if (!copy && serialized !== value[i]) {
      copy = []
      for (let j = 0; j < i; j += 1) {
        copy[j] = value[j]
      }
    }
    if (copy) {
      copy[i] = serialized
    }
  }
  joining['delete'](value)
  return copy || value
}

const defaultFormat = formats['default']
const defaults: NormalizedStringifyOptions = {
  addQueryPrefix: false,
  allowDots: false,
  allowEmptyArrays: false,
  arrayFormat: 'indices',
  charset: 'utf-8',
  charsetSentinel: false,
  commaRoundTrip: false,
  delimiter: '&',
  depth: Infinity,
  encode: true,
  encodeDotInKeys: false,
  encoder: utils.encode,
  encodeValuesOnly: false,
  filter: void undefined,
  format: defaultFormat,
  formatter: formats.formatters[defaultFormat],
  // deprecated
  indices: false,
  serializeDate: function serializeDate(date: Date): string {
    return toISO.call(date)
  },
  skipNulls: false,
  strictNullHandling: false
}

const isNonNullishPrimitive = function isNonNullishPrimitive(
  v: unknown
): v is string | number | boolean | symbol | bigint {
  return (
    typeof v === 'string' ||
    typeof v === 'number' ||
    typeof v === 'boolean' ||
    typeof v === 'symbol' ||
    typeof v === 'bigint'
  )
}

// only an object can be part of a cycle, and without a `filter` function a primitive value stays primitive
const cannotCycle = function cannotCycle(value: unknown, filter: FilterFunction | unknown[] | undefined): boolean {
  return typeof filter !== 'function' && (!value || (typeof value !== 'object' && typeof value !== 'function'))
}

const encodeKeysOnly = function encodeKeysOnly(encoder: Encoder, encodedValue: unknown): Encoder {
  return function (
    str: unknown,
    defaultEncoder: Encoder,
    charset: string,
    type: 'key' | 'value',
    format: FormatName
  ): unknown {
    return type === 'value' && str === encodedValue ? str : encoder(str, defaultEncoder, charset, type, format)
  }
}

const stringify = function stringify(
  object: unknown,
  prefix: string,
  generateArrayPrefix: GenerateArrayPrefix,
  commaRoundTrip: boolean,
  allowEmptyArrays: boolean,
  strictNullHandling: boolean,
  skipNulls: boolean,
  encodeDotInKeys: boolean,
  encoder: Encoder | null,
  filter: FilterFunction | unknown[] | undefined,
  sort: SortFunction | null | undefined,
  allowDots: boolean,
  serializeDate: (date: Date) => unknown,
  format: FormatName,
  formatter: Formatter,
  encodeValuesOnly: boolean,
  charset: string,
  sideChannel: Channel,
  depth: number,
  currentDepth: number
): string | string[] {
  let obj = object

  if (currentDepth > depth) {
    throw new RangeError('Input depth exceeded depth option of ' + depth)
  }

  // `sideChannel` maps each object being recursed into to its nearest enclosing occurrence on the current path.
  // `step` is the distance back to the previous occurrence of `object`; a cycle throws once `object` repeats at that
  // same distance again, and a top-level value doesn't count as an occurrence.
  const ancestor = cannotCycle(object, filter) ? void undefined : sideChannel.get(object)
  let step = 0
  if (ancestor && ancestor.depth > 0) {
    step = currentDepth - ancestor.depth
    if (ancestor.step === step) {
      throw new RangeError('Cyclic object value')
    }
  }

  obj = typeof filter === 'function' ? filter(prefix, obj) : obj

  if (obj instanceof Date) {
    obj = serializeDate(obj)
  } else if (generateArrayPrefix === 'comma' && isArray(obj)) {
    obj = utils.maybeMap(obj, function (value: unknown): unknown {
      return serializeJoinedDates(value, serializeDate)
    })
  }

  if (obj === null) {
    if (strictNullHandling) {
      return formatter(
        encoder && !encodeValuesOnly ? encoder(prefix, defaults.encoder, charset, 'key', format) : prefix
      )
    }

    obj = ''
  }

  if (isNonNullishPrimitive(obj) || utils.isBuffer(obj)) {
    if (encoder) {
      const keyValue = encodeValuesOnly ? prefix : encoder(prefix, defaults.encoder, charset, 'key', format)
      return [formatter(keyValue) + '=' + formatter(encoder(obj, defaults.encoder, charset, 'value', format))]
    }
    return [formatter(prefix) + '=' + formatter(String(obj))]
  }

  const values: string[] = []

  if (typeof obj === 'undefined') {
    return values
  }

  let objKeys: unknown[]
  if (generateArrayPrefix === 'comma' && isArray(obj)) {
    // we need to join elements in
    if (encoder) {
      obj = utils.maybeMap(obj, function (v: unknown): unknown {
        return v == null ? v : encoder(v, defaults.encoder, charset, 'value', format)
      })
    }
    objKeys = [
      {
        value:
          (obj as unknown[]).length > 0
            ? (obj as unknown[]).length === 1 && (obj as unknown[])[0] == null
              ? null
              : (utils.toCoercible(obj) as unknown[]).join(',')
            : void undefined
      }
    ]
  } else if (isArray(filter)) {
    objKeys = filter
  } else {
    const keys = Object.keys(obj as object)
    objKeys = sort ? keys.sort(sort) : keys
  }

  const encodedPrefix = String(prefix)

  const adjustedPrefix = commaRoundTrip && isArray(obj) && obj.length === 1 ? encodedPrefix + '[]' : encodedPrefix

  if (allowEmptyArrays && isArray(obj) && obj.length === 0 && Object.keys(obj).length === 0) {
    return (
      formatter(
        encoder && !encodeValuesOnly
          ? encoder(adjustedPrefix, defaults.encoder, charset, 'key', format)
          : adjustedPrefix
      ) + '[]'
    )
  }

  sideChannel.set(object, { depth: currentDepth, step: step })

  for (let j = 0; j < objKeys.length; ++j) {
    const key = objKeys[j]
    const value =
      typeof key === 'object' && key && typeof (key as { value?: unknown }).value !== 'undefined'
        ? (key as { value?: unknown }).value
        : (obj as QsRecord)[key as PropertyKey]

    if (key == null || (skipNulls && value === null)) {
      continue
    }

    const encodedKey = allowDots && encodeDotInKeys ? String(key).replace(/\./g, '%2E') : String(key)
    const keyPrefix = isArray(obj)
      ? typeof generateArrayPrefix === 'function'
        ? generateArrayPrefix(adjustedPrefix, encodedKey)
        : adjustedPrefix
      : adjustedPrefix + (allowDots ? '.' + encodedKey : '[' + encodedKey + ']')

    pushToArray(
      values,
      stringify(
        value,
        keyPrefix,
        generateArrayPrefix,
        commaRoundTrip,
        allowEmptyArrays,
        strictNullHandling,
        skipNulls,
        encodeDotInKeys,
        generateArrayPrefix === 'comma' && encoder && isArray(obj)
          ? (!encodeValuesOnly && encodeKeysOnly(encoder, value)) || null
          : encoder,
        filter,
        sort,
        allowDots,
        serializeDate,
        format,
        formatter,
        encodeValuesOnly,
        charset,
        sideChannel,
        depth,
        currentDepth + 1
      )
    )
  }

  if (ancestor) {
    sideChannel.set(object, ancestor)
  } else {
    sideChannel['delete'](object)
  }

  return values
}

const normalizeStringifyOptions = function normalizeStringifyOptions(
  opts?: StringifyOptions
): NormalizedStringifyOptions {
  if (!opts) {
    return defaults
  }

  if (typeof opts.allowEmptyArrays !== 'undefined' && typeof opts.allowEmptyArrays !== 'boolean') {
    throw new TypeError('`allowEmptyArrays` option can only be `true` or `false`, when provided')
  }

  if (typeof opts.encodeDotInKeys !== 'undefined' && typeof opts.encodeDotInKeys !== 'boolean') {
    throw new TypeError('`encodeDotInKeys` option can only be `true` or `false`, when provided')
  }

  if (opts.encoder !== null && typeof opts.encoder !== 'undefined' && typeof opts.encoder !== 'function') {
    throw new TypeError('Encoder has to be a function.')
  }

  const charset = opts.charset || defaults.charset
  if (typeof opts.charset !== 'undefined' && opts.charset !== 'utf-8' && opts.charset !== 'iso-8859-1') {
    throw new TypeError('The charset option must be either utf-8, iso-8859-1, or undefined')
  }

  let format: FormatName = formats['default']
  if (typeof opts.format !== 'undefined') {
    if (!has.call(formats.formatters, opts.format)) {
      throw new TypeError('Unknown format option provided.')
    }
    format = opts.format
  }
  const formatter = formats.formatters[format]

  let filter = defaults.filter
  if (typeof opts.filter === 'function' || isArray(opts.filter)) {
    filter = opts.filter
  }

  let arrayFormat: ArrayFormat
  if (has.call(arrayPrefixGenerators, opts.arrayFormat as PropertyKey)) {
    arrayFormat = opts.arrayFormat as ArrayFormat
  } else if ('indices' in opts) {
    arrayFormat = opts.indices ? 'indices' : 'repeat'
  } else {
    arrayFormat = defaults.arrayFormat
  }

  if (typeof opts.commaRoundTrip !== 'undefined' && typeof opts.commaRoundTrip !== 'boolean') {
    throw new TypeError('`commaRoundTrip` must be a boolean, or absent')
  }

  const allowDots =
    typeof opts.allowDots === 'undefined'
      ? opts.encodeDotInKeys === true
        ? true
        : defaults.allowDots
      : !!opts.allowDots

  return {
    addQueryPrefix: typeof opts.addQueryPrefix === 'boolean' ? opts.addQueryPrefix : defaults.addQueryPrefix,
    allowDots: allowDots,
    allowEmptyArrays: typeof opts.allowEmptyArrays === 'boolean' ? !!opts.allowEmptyArrays : defaults.allowEmptyArrays,
    arrayFormat: arrayFormat,
    charset: charset,
    charsetSentinel: typeof opts.charsetSentinel === 'boolean' ? opts.charsetSentinel : defaults.charsetSentinel,
    commaRoundTrip: !!opts.commaRoundTrip,
    delimiter: typeof opts.delimiter === 'undefined' ? defaults.delimiter : opts.delimiter,
    depth: typeof opts.depth === 'number' ? opts.depth : defaults.depth,
    encode: typeof opts.encode === 'boolean' ? opts.encode : defaults.encode,
    encodeDotInKeys: typeof opts.encodeDotInKeys === 'boolean' ? opts.encodeDotInKeys : defaults.encodeDotInKeys,
    encoder: typeof opts.encoder === 'function' ? opts.encoder : defaults.encoder,
    encodeValuesOnly: typeof opts.encodeValuesOnly === 'boolean' ? opts.encodeValuesOnly : defaults.encodeValuesOnly,
    filter: filter,
    format: format,
    formatter: formatter,
    serializeDate: typeof opts.serializeDate === 'function' ? opts.serializeDate : defaults.serializeDate,
    skipNulls: typeof opts.skipNulls === 'boolean' ? opts.skipNulls : defaults.skipNulls,
    sort: typeof opts.sort === 'function' ? opts.sort : null,
    strictNullHandling:
      typeof opts.strictNullHandling === 'boolean' ? opts.strictNullHandling : defaults.strictNullHandling
  }
}

export = function (object: unknown, opts?: StringifyOptions): string {
  let obj = object
  const options = normalizeStringifyOptions(opts)

  let objKeys: unknown[] | undefined
  let filter: FilterFunction | unknown[] | undefined

  if (typeof options.filter === 'function') {
    filter = options.filter
    obj = filter('', obj)
  } else if (isArray(options.filter)) {
    // a copy: `sort` below must not reorder the caller's array, and nested
    // levels take their key order from the sorted copy
    filter = options.filter.slice()
    objKeys = filter
  }

  const keys: string[] = []

  if (typeof obj !== 'object' || obj === null) {
    return ''
  }

  const generateArrayPrefix = arrayPrefixGenerators[options.arrayFormat]
  const commaRoundTrip = generateArrayPrefix === 'comma' && options.commaRoundTrip

  if (!objKeys) {
    objKeys = Object.keys(obj)
  }

  if (options.sort) {
    objKeys.sort(options.sort as (a: unknown, b: unknown) => number)
  }

  const sideChannel: Channel = new Map()
  for (let i = 0; i < objKeys.length; ++i) {
    const key = objKeys[i]

    if (typeof key === 'undefined' || key === null) {
      continue
    }

    const value = (obj as QsRecord)[key as PropertyKey]

    if (options.skipNulls && value === null) {
      continue
    }

    const encodedKey = options.encodeDotInKeys ? String(key).replace(/\./g, '%2E') : String(key)

    pushToArray(
      keys,
      stringify(
        value,
        encodedKey,
        generateArrayPrefix,
        commaRoundTrip,
        options.allowEmptyArrays,
        options.strictNullHandling,
        options.skipNulls,
        options.encodeDotInKeys,
        options.encode ? options.encoder : null,
        filter,
        options.sort,
        options.allowDots,
        options.serializeDate,
        options.format,
        options.formatter,
        options.encodeValuesOnly,
        options.charset,
        sideChannel,
        options.depth,
        0
      )
    )
  }

  const joined = keys.join(options.delimiter)
  let prefix = options.addQueryPrefix === true ? '?' : ''

  if (options.charsetSentinel) {
    if (options.charset === 'iso-8859-1') {
      // encodeURIComponent('&#10003;'), the "numeric entity" representation of a checkmark
      prefix += 'utf8=%26%2310003%3B' + options.delimiter
    } else {
      // encodeURIComponent('✓')
      prefix += 'utf8=%E2%9C%93' + options.delimiter
    }
  }

  return joined.length > 0 ? prefix + joined : ''
}
