'use strict'

/**
 * Module dependencies.
 *
 * `side-channel` is replaced by `WeakMap` (every key these channels see is an
 * object or an array) and `es-define-property` by `Object.defineProperty`.
 * @private
 */

import formats = require('./formats')
const defineProperty = Object.defineProperty

import type { DecodeFunction, EncodeFunction, FormatName, MergeChannel, MergeOptions, QsRecord } from './types'

/** `merge`, passed to the helpers that call it back (they are defined before it). */
type MergeFunction = (
  target: unknown,
  source: unknown,
  options?: MergeOptions,
  merging?: MergeChannel | null,
  entered?: boolean
) => unknown

interface QueueItem {
  obj: QsRecord
  prop: string
}

/** A value whose constructor may say whether it is a Buffer (`isBuffer` checks both at runtime). */
type BufferLike = { constructor: { isBuffer: (obj: unknown) => unknown } }

const has = Object.prototype.hasOwnProperty
const isArray = Array.isArray as (value: unknown) => value is unknown[]
const objectToString = Object.prototype.toString

// Track objects created from arrayLimit overflow using side-channel
// Stores the current max numeric index for O(1) lookup
const overflowChannel = new WeakMap<object, number>()

const markOverflow = function markOverflow<T extends object>(obj: T, maxIndex: number): T {
  overflowChannel.set(obj, maxIndex)
  return obj
}

const isOverflow = function isOverflow(obj: unknown): obj is QsRecord {
  return overflowChannel.has(obj as object)
}

const getMaxIndex = function getMaxIndex(obj: object): number {
  return overflowChannel.get(obj) as number
}

const setMaxIndex = function setMaxIndex(obj: object, maxIndex: number): void {
  overflowChannel.set(obj, maxIndex)
}

// Track containers produced by a `strictMerge` conflict wrap, and their current max numeric index,
// so repeated conflicts on one path append instead of nesting a new wrapper each time
const conflictChannel = new WeakMap<object, number>()

const markConflict = function markConflict<T extends object>(obj: T, maxIndex: number): T {
  conflictChannel.set(obj, maxIndex)
  return obj
}

const isConflict = function isConflict(obj: object): boolean {
  return conflictChannel.has(obj)
}

const getConflictIndex = function getConflictIndex(obj: object): number {
  return conflictChannel.get(obj) as number
}

// an overflow object that began as an object, or that holds a named key, is an object past `arrayLimit`, not a stand-in for an array
const namedOverflowChannel = new WeakMap<object, boolean>()

const markNamedOverflow = function markNamedOverflow(obj: object): void {
  namedOverflowChannel.set(obj, true)
}

const isIndexKey = function isIndexKey(key: string): boolean {
  const index = parseInt(key, 10)
  return String(index) === key && index >= 0
}

const hexTable = (function () {
  const array: string[] = []
  for (let i = 0; i < 256; ++i) {
    array[array.length] = '%' + ((i < 16 ? '0' : '') + i.toString(16)).toUpperCase()
  }

  return array
})()

// parsed arrays stay sparse until `compact`, and `a[n]` alone yields one element with `n` holes before it,
// so walk the indices that hold elements rather than every index below `length`
const arrayIndices = function arrayIndices(arr: ArrayLike<unknown>): number[] {
  const keys = Object.keys(arr)
  const indices: number[] = []
  for (let i = 0; i < keys.length; ++i) {
    const index = parseInt(keys[i] as string, 10)
    if (String(index) === keys[i] && index >= 0 && index < arr.length) {
      indices[indices.length] = index
    }
  }
  return indices
}

const compactQueue = function compactQueue(queue: QueueItem[]): void {
  while (queue.length > 1) {
    const item = queue.pop() as QueueItem
    const obj = item.obj[item.prop]

    if (isArray(obj)) {
      const compacted: unknown[] = []
      const indices = arrayIndices(obj)

      for (let j = 0; j < indices.length; ++j) {
        if (typeof obj[indices[j] as number] !== 'undefined') {
          compacted[compacted.length] = obj[indices[j] as number]
        }
      }

      item.obj[item.prop] = compacted
    }
  }
}

const arrayToObject = function arrayToObject(source: ArrayLike<unknown>, options?: MergeOptions): QsRecord {
  const obj: QsRecord = options && options.plainObjects ? { __proto__: null } : {}
  const indices = arrayIndices(source)
  for (let i = 0; i < indices.length; ++i) {
    if (typeof source[indices[i] as number] !== 'undefined') {
      obj[indices[i] as number] = source[indices[i] as number]
    }
  }

  return obj
}

const setProperty = function setProperty(obj: object, key: PropertyKey, value: unknown): void {
  if (key === '__proto__' && defineProperty) {
    defineProperty(obj, key, {
      configurable: true,
      enumerable: true,
      value: value,
      writable: true
    })
  } else {
    ;(obj as QsRecord)[key] = value
  }
}

const maxNumericIndex = function maxNumericIndex(obj: object, min: number): number {
  let max = min
  const keys = Object.keys(obj)
  for (let i = 0; i < keys.length; ++i) {
    const num = parseInt(keys[i] as string, 10)
    if (String(num) === keys[i] && num > max) {
      max = num
    }
  }

  return max
}

// parsed arrays stay sparse until `compact`, so `length` would count the holes left by indices like `a[19]`
const countElements = function countElements(arr: unknown[]): number {
  let count = 0
  for (let i = 0; i < arr.length; ++i) {
    if (has.call(arr, i)) {
      count += 1
    }
  }
  return count
}

const limitedPair = function limitedPair(
  first: unknown,
  second: unknown,
  options?: MergeOptions
): unknown[] | QsRecord {
  const pair = [first, second]
  if (options && typeof options.arrayLimit === 'number' && pair.length > options.arrayLimit) {
    if (options.throwOnLimitExceeded) {
      throw new RangeError(
        'Array limit exceeded. Only ' +
          options.arrayLimit +
          ' element' +
          (options.arrayLimit === 1 ? '' : 's') +
          ' allowed in an array.'
      )
    }
    return markOverflow(arrayToObject(pair, options), 1)
  }
  return pair
}

// a Date, a RegExp, a Buffer, or another built-in object is a value, like a primitive: `merge` neither merges into it nor reads its keys
const isOpaqueObject = function isOpaqueObject(value: unknown): boolean {
  return !!value && typeof value === 'object' && !isArray(value) && objectToString.call(value) !== '[object Object]'
}

// an overflow object stands for an array past `arrayLimit`, so an array (or overflow) merges into it the way an array merges into an array:
// a free index takes the value, two objects at the same index merge, and any other value at a taken index is appended after the highest one
const mergeIntoOverflow = function mergeIntoOverflow(
  merge: MergeFunction,
  target: QsRecord,
  source: object,
  options: MergeOptions | undefined,
  merging: MergeChannel | null | undefined
): QsRecord {
  const keys = Object.keys(source)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string
    const item = (source as QsRecord)[key]
    if (has.call(target, key)) {
      const targetItem = target[key]
      if (targetItem && typeof targetItem === 'object' && item && typeof item === 'object') {
        setProperty(target, key, merge(targetItem, item, options, merging))
      } else {
        const next = getMaxIndex(target) + 1
        target[next] = item
        setMaxIndex(target, next)
      }
    } else {
      setProperty(target, key, item)
      if (!isIndexKey(key)) {
        markNamedOverflow(target)
      } else if (parseInt(key, 10) > getMaxIndex(target)) {
        setMaxIndex(target, parseInt(key, 10))
      }
    }
  }
  return target
}

// an array, or an overflow object that stands for one, merged into another is merged as an array (see `mergeIntoOverflow`),
// so this returns the overflow object to merge into, converting an array target, or nothing when the pair is not two arrays
const arrayLikeOverflowTarget = function arrayLikeOverflowTarget(
  target: object,
  source: object,
  options?: MergeOptions
): QsRecord | undefined {
  if (!isArray(source)) {
    if (!isOverflow(source) || isConflict(target)) {
      return void undefined
    }
    if (isArray(target)) {
      return markOverflow(arrayToObject(target, options), target.length - 1)
    }
  }
  return isOverflow(target) && !namedOverflowChannel.has(target) ? target : void undefined
}

// cyclic object input can bring the same pair back while it is still being merged, so that pair is skipped
const mergeOnce = function mergeOnce(
  merge: MergeFunction,
  target: object,
  source: object,
  options: MergeOptions | undefined,
  merging: MergeChannel
): unknown {
  const inProgress = merging.get(target) || []
  for (let i = 0; i < inProgress.length; i++) {
    if (inProgress[i] === source) {
      return target
    }
  }
  inProgress[inProgress.length] = source
  merging.set(target, inProgress)
  const merged = merge(target, source, options, merging, true)
  inProgress.length -= 1
  return merged
}

const merge = function merge(
  target: unknown,
  source: unknown,
  options?: MergeOptions,
  merging?: MergeChannel | null,
  entered?: boolean
): unknown {
  /* eslint no-param-reassign: 0 */
  if (typeof source === 'undefined') {
    return target
  }

  // `null`, like `''`, `0`, and `false`, is a value to merge, not the absence of one
  if (source === null || (typeof source !== 'object' && typeof source !== 'function') || isOpaqueObject(source)) {
    if (isArray(target)) {
      const nextIndex = target.length
      if (
        options &&
        typeof options.arrayLimit === 'number' &&
        target.length >= options.arrayLimit &&
        countElements(target) >= options.arrayLimit
      ) {
        if (options.throwOnLimitExceeded) {
          throw new RangeError(
            'Array limit exceeded. Only ' +
              options.arrayLimit +
              ' element' +
              (options.arrayLimit === 1 ? '' : 's') +
              ' allowed in an array.'
          )
        }
        return markOverflow(arrayToObject(target.concat(source), options), nextIndex)
      }
      target[nextIndex] = source
    } else if (target && typeof target === 'object' && !isOpaqueObject(target)) {
      if (isOverflow(target)) {
        // Add at next numeric index for overflow objects
        const newIndex = getMaxIndex(target) + 1
        target[newIndex] = source
        setMaxIndex(target, newIndex)
      } else if (options && options.strictMerge && isConflict(target)) {
        const nextConflict = getConflictIndex(target) + 1
        if (
          options.throwOnLimitExceeded &&
          typeof options.arrayLimit === 'number' &&
          nextConflict >= options.arrayLimit
        ) {
          throw new RangeError(
            'Array limit exceeded. Only ' +
              options.arrayLimit +
              ' element' +
              (options.arrayLimit === 1 ? '' : 's') +
              ' allowed in an array.'
          )
        }
        ;(target as QsRecord)[nextConflict] = source
        markConflict(target, nextConflict)
      } else if (options && options.strictMerge) {
        const conflict = limitedPair(target, source, options)
        return isArray(conflict) ? markConflict(conflict, 1) : conflict
      } else if (isOpaqueObject(source)) {
        return limitedPair(target, source, options)
      } else if (
        source !== null &&
        source !== '' &&
        ((options && (options.plainObjects || options.allowPrototypes)) ||
          !has.call(Object.prototype, source as PropertyKey))
      ) {
        ;(target as QsRecord)[source as PropertyKey] = true
      }
    } else {
      return limitedPair(target, source, options)
    }

    return target
  }

  if (!target || typeof target !== 'object' || isOpaqueObject(target)) {
    if (isOverflow(source)) {
      // the target goes at 0; a source that already holds 0 is an appended list and shifts by 1,
      // but one without 0 (like `a[20]` past `arrayLimit`) keeps the indices it was given
      const shift = has.call(source, 0) ? 1 : 0
      const sourceKeys = Object.keys(source)
      const result: QsRecord = options && options.plainObjects ? { __proto__: null, 0: target } : { 0: target }
      for (let m = 0; m < sourceKeys.length; m++) {
        const oldKey = parseInt(sourceKeys[m] as string, 10)
        result[oldKey + shift] = source[sourceKeys[m] as string]
      }
      return markOverflow(result, getMaxIndex(source) + shift)
    }
    const combined = [target].concat(source)
    if (options && typeof options.arrayLimit === 'number' && countElements(combined) > options.arrayLimit) {
      if (options.throwOnLimitExceeded) {
        throw new RangeError(
          'Array limit exceeded. Only ' +
            options.arrayLimit +
            ' element' +
            (options.arrayLimit === 1 ? '' : 's') +
            ' allowed in an array.'
        )
      }
      return markOverflow(arrayToObject(combined, options), combined.length - 1)
    }
    if (options && options.strictMerge && !isArray(source)) {
      markConflict(combined, combined.length - 1)
    }
    return combined
  }

  if (merging && !entered) {
    return mergeOnce(merge, target, source, options, merging)
  }

  const overflowTarget = arrayLikeOverflowTarget(target, source, options)
  if (overflowTarget) {
    return mergeIntoOverflow(merge, overflowTarget, source, options, merging)
  }

  const mergeTarget = isArray(target) && !isArray(source) ? arrayToObject(target, options) : (target as QsRecord)
  if (mergeTarget !== target && isConflict(target)) {
    // the array may have grown past its last conflict, so continue after its last index
    markConflict(mergeTarget, (target as unknown[]).length - 1)
  }

  if (isArray(target) && isArray(source)) {
    Object.keys(source).forEach(function (i: string): void {
      const item = (source as unknown as QsRecord)[i]
      if (has.call(target, i)) {
        const targetItem = (target as unknown as QsRecord)[i]
        if (targetItem && typeof targetItem === 'object' && item && typeof item === 'object') {
          ;(target as unknown as QsRecord)[i] = merge(targetItem, item, options, merging)
        } else {
          target[target.length] = item
        }
      } else {
        ;(target as unknown as QsRecord)[i] = item
      }
    })
    if (
      options &&
      typeof options.arrayLimit === 'number' &&
      target.length > options.arrayLimit &&
      countElements(target) > options.arrayLimit
    ) {
      if (options.throwOnLimitExceeded) {
        throw new RangeError(
          'Array limit exceeded. Only ' +
            options.arrayLimit +
            ' element' +
            (options.arrayLimit === 1 ? '' : 's') +
            ' allowed in an array.'
        )
      }
      return markOverflow(arrayToObject(target, options), target.length - 1)
    }
    return target
  }

  return Object.keys(source).reduce(function (acc: QsRecord, key: string): QsRecord {
    const value = (source as QsRecord)[key]

    if (has.call(acc, key)) {
      setProperty(acc, key, merge(acc[key], value, options, merging))
    } else {
      setProperty(acc, key, value)
    }

    if (isOverflow(source) && !isOverflow(acc)) {
      markOverflow(acc, maxNumericIndex(acc, getMaxIndex(source)))
    }
    if (isOverflow(acc)) {
      markNamedOverflow(acc)
      if (isIndexKey(key) && parseInt(key, 10) > getMaxIndex(acc)) {
        setMaxIndex(acc, parseInt(key, 10))
      }
    }
    if (isConflict(acc)) {
      const conflictKey = parseInt(key, 10)
      if (String(conflictKey) === key && conflictKey > getConflictIndex(acc)) {
        markConflict(acc, conflictKey)
      }
    }

    return acc
  }, mergeTarget)
}

const assign = function assignSingleSource<T extends object>(target: T, source: object): T {
  return Object.keys(source).reduce(function (acc: T, key: string): T {
    setProperty(acc, key, (source as QsRecord)[key])
    return acc
  }, target)
}

const decode = function (str: string, defaultDecoder?: unknown, charset?: string): string {
  // With no `%` there is no escape to expand, in either charset: `unescape` has
  // nothing to match, and `decodeURIComponent` is the identity on such a string
  // (and cannot throw). So only `+` -> ' ' remains, and often not even that.
  if (typeof str === 'string' && str.indexOf('%') === -1) {
    return str.indexOf('+') === -1 ? str : str.replace(/\+/g, ' ')
  }

  const strWithoutPlus = str.replace(/\+/g, ' ')
  if (charset === 'iso-8859-1') {
    // unescape never throws, no try...catch needed:
    return strWithoutPlus.replace(/%[0-9a-f]{2}/gi, unescape)
  }
  // utf-8
  try {
    return decodeURIComponent(strWithoutPlus)
  } catch {
    return strWithoutPlus
  }
}

const hasToPrimitive = typeof Symbol === 'function' && typeof Symbol.toPrimitive === 'symbol'
const arrayJoin = Array.prototype.join
const arrayToString = Array.prototype.toString

// an object with no callable toString (eg, from JSON, or null-prototype) would make String() or join() throw,
// so it becomes its primitive valueOf or else Object.prototype.toString; arrays are walked like join walks them,
// copied only once an element changes, with an array already being joined becoming '' as engines do for cycles
const toCoercible = function toCoercible(value: unknown, joining?: WeakMap<object, boolean>): unknown {
  if (typeof value === 'symbol') {
    return Symbol.prototype.toString.call(value)
  }
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
    return value
  }
  if (hasToPrimitive && (value as { [Symbol.toPrimitive]?: unknown })[Symbol.toPrimitive] != null) {
    return value
  }
  if (isArray(value) && value.toString === arrayToString && value.join === arrayJoin) {
    const ancestors = joining || new WeakMap<object, boolean>()
    if (ancestors.has(value)) {
      return ''
    }
    ancestors.set(value, true)
    let copy: unknown[] | undefined
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i]
      const coerced = toCoercible(item, ancestors)
      if (!copy && coerced !== item) {
        copy = []
        for (let j = 0; j < i; j += 1) {
          copy[j] = value[j]
        }
      }
      if (copy) {
        copy[i] = coerced
      }
    }
    ancestors['delete'](value)
    return copy || value
  }
  if (typeof value.toString === 'function') {
    return value
  }
  const valueOf: unknown = value.valueOf
  if (typeof valueOf === 'function') {
    const primitive: unknown = valueOf.call(value)
    if (!primitive || (typeof primitive !== 'object' && typeof primitive !== 'function')) {
      return String(primitive)
    }
  }
  return objectToString.call(value)
}

const limit = 1024

// `[A-Za-z0-9_.-]` is left as-is by every format
const reservedChar = /[^\w.-]/

const isUnreserved = function isUnreserved(c: number): boolean {
  return (
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x30 && c <= 0x39) ||
    c === 0x2d ||
    c === 0x2e ||
    c === 0x5f
  )
}

/* eslint operator-linebreak: [2, "before"] */

const encode = function encode(
  str: unknown,
  defaultEncoder?: unknown,
  charset?: string,
  kind?: 'key' | 'value',
  format?: FormatName
): unknown {
  // This code was originally written by Brian White (mscdex) for the io.js core querystring library.
  // It has been adapted here for stricter adherence to RFC 3986
  if ((str as { length?: unknown }).length === 0 && (typeof str === 'string' || isArray(str))) {
    return str
  }

  let string = str as string
  if (typeof str === 'symbol') {
    string = Symbol.prototype.toString.call(str)
  } else if (typeof str !== 'string') {
    string = String(toCoercible(str))
  }

  if (charset === 'iso-8859-1') {
    // `escape` leaves `+` untouched, but a literal `+` is decoded back to a space,
    // so it must be percent-encoded to round-trip (the utf-8 path already does this).
    // `escape` writes each UTF-16 code unit outside latin1 as `%uXXXX`. Browsers write one numeric entity per
    // code point instead, so a surrogate pair becomes a single entity, and a lone surrogate becomes U+FFFD.
    return escape(string)
      .replace(
        /%u(D[89AB][0-9A-F]{2})%u(D[C-F][0-9A-F]{2})|%u([0-9A-F]{4})/gi,
        function ($0: string, high: string | undefined, low: string, unit: string): string {
          let codePoint: number
          if (high) {
            codePoint = 0x10000 + ((parseInt(high, 16) - 0xd800) << 10) + (parseInt(low, 16) - 0xdc00)
          } else {
            codePoint = parseInt(unit, 16)
            if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
              codePoint = 0xfffd
            }
          }
          return '%26%23' + codePoint + '%3B'
        }
      )
      .replace(/\+/g, '%2B')
  }

  // a char loop is cheaper than a regex call on short values, the regex wins on long ones
  let start = 0
  if (string.length > 16) {
    start = string.search(reservedChar)
    if (start === -1) {
      start = string.length
    }
  } else {
    while (start < string.length && isUnreserved(string.charCodeAt(start))) {
      start += 1
    }
  }
  if (start === string.length) {
    return string
  }

  let out = string.slice(0, start)
  for (let j = start; j < string.length; j += limit) {
    let segment = string.slice(j, j + limit)
    if (j + limit < string.length) {
      const last = segment.charCodeAt(segment.length - 1)
      if (last >= 0xd800 && last <= 0xdbff) {
        segment = segment.slice(0, -1)
        j -= 1
      }
    }
    // a string shorter than `limit` is one segment, so build it with `+=` and skip allocating an array;
    // longer strings join each segment's pieces, which keeps the result flat instead of a deep rope of tiny strings
    const arr: string[] | null = string.length >= limit ? [] : null

    for (let i = 0; i < segment.length; ++i) {
      let c = segment.charCodeAt(i)
      let piece: string
      if (
        c === 0x2d || // -
        c === 0x2e || // .
        c === 0x5f || // _
        (c === 0x7e && format !== formats.WHATWG) || // ~
        (c >= 0x30 && c <= 0x39) || // 0-9
        (c >= 0x41 && c <= 0x5a) || // a-z
        (c >= 0x61 && c <= 0x7a) || // A-Z
        (format === formats.RFC1738 && (c === 0x28 || c === 0x29)) || // ( )
        (format === formats.WHATWG && c === 0x2a) // *
      ) {
        piece = segment.charAt(i)
      } else if (c < 0x80) {
        piece = hexTable[c] as string
      } else if (c < 0x800) {
        piece = (hexTable[0xc0 | (c >> 6)] as string) + hexTable[0x80 | (c & 0x3f)]
      } else if (c < 0xd800 || c >= 0xe000) {
        piece =
          (hexTable[0xe0 | (c >> 12)] as string) + hexTable[0x80 | ((c >> 6) & 0x3f)] + hexTable[0x80 | (c & 0x3f)]
      } else {
        const next = segment.charCodeAt(i + 1)
        if (c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
          i += 1
          c = 0x10000 + (((c & 0x3ff) << 10) | (next & 0x3ff))

          piece =
            (hexTable[0xf0 | (c >> 18)] as string) +
            hexTable[0x80 | ((c >> 12) & 0x3f)] +
            hexTable[0x80 | ((c >> 6) & 0x3f)] +
            hexTable[0x80 | (c & 0x3f)]
        } else {
          // a lone surrogate has no UTF-8 encoding; like `URLSearchParams` and `TextEncoder`, emit U+FFFD
          piece = '%EF%BF%BD'
        }
      }

      if (arr) {
        arr[arr.length] = piece
      } else {
        out += piece
      }
    }

    if (arr) {
      out += arr.join('')
    }
  }

  return out
}

const compact = function compact(value: unknown): unknown {
  const queue: QueueItem[] = [{ obj: { o: value }, prop: 'o' }]
  const refs = new WeakMap<object, boolean>()

  for (let i = 0; i < queue.length; ++i) {
    const item = queue[i] as QueueItem
    const obj = item.obj[item.prop] as QsRecord

    const keys = Object.keys(obj)
    for (let j = 0; j < keys.length; ++j) {
      const key = keys[j] as string
      const val = obj[key]
      if (typeof val === 'object' && val !== null && !refs.has(val)) {
        queue[queue.length] = { obj: obj, prop: key }
        refs.set(val, true)
      }
    }
  }

  compactQueue(queue)

  return value
}

const isRegExp = function isRegExp(obj: unknown): obj is RegExp {
  return Object.prototype.toString.call(obj) === '[object RegExp]'
}

const isBuffer = function isBuffer(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') {
    return false
  }

  return !!(
    (obj as BufferLike).constructor &&
    typeof (obj as BufferLike).constructor.isBuffer === 'function' &&
    (obj as BufferLike).constructor.isBuffer(obj)
  )
}

const isPrimitive = function isPrimitive(value: unknown): boolean {
  return value === null || (typeof value !== 'object' && typeof value !== 'function')
}

// an overflow object stands for an array past `arrayLimit`, so append its values the way `concat` spreads an array
const appendOverflow = function appendOverflow(target: QsRecord, offset: number, source: QsRecord): QsRecord {
  const keys = Object.keys(source)
  for (let i = 0; i < keys.length; ++i) {
    target[offset + parseInt(keys[i] as string, 10)] = source[keys[i] as string]
  }
  return markOverflow(target, offset + getMaxIndex(source))
}

const combine = function combine(
  a: unknown,
  b: unknown,
  arrayLimit: number,
  plainObjects: boolean,
  throwOnLimitExceeded: boolean
): unknown[] | QsRecord {
  // If 'a' is already an overflow object, add to it
  if (isOverflow(a)) {
    if (throwOnLimitExceeded) {
      throw new RangeError(
        'Array limit exceeded. Only ' +
          arrayLimit +
          ' element' +
          (arrayLimit === 1 ? '' : 's') +
          ' allowed in an array.'
      )
    }
    if (isOverflow(b)) {
      return appendOverflow(a, getMaxIndex(a) + 1, b)
    }
    // spread `b` one level, matching the `[].concat(a, b)` used below, so a
    // collection appended to an already-overflowed object is flattened
    // rather than nested under a single index
    const bValues = isArray(b) ? b : [b]
    let newIndex = getMaxIndex(a)
    for (let i = 0; i < bValues.length; ++i) {
      newIndex += 1
      a[newIndex] = bValues[i]
    }
    setMaxIndex(a, newIndex)
    return a
  }

  if (isOverflow(b)) {
    const head = ([] as unknown[]).concat(a)
    return appendOverflow(arrayToObject(head, { plainObjects: plainObjects }), head.length, b)
  }

  // `concat` is slow, and two primitives leave it nothing to spread
  const result = isPrimitive(a) && isPrimitive(b) ? [a, b] : ([] as unknown[]).concat(a, b)
  if (result.length > arrayLimit) {
    if (throwOnLimitExceeded) {
      throw new RangeError(
        'Array limit exceeded. Only ' +
          arrayLimit +
          ' element' +
          (arrayLimit === 1 ? '' : 's') +
          ' allowed in an array.'
      )
    }
    return markOverflow(arrayToObject(result, { plainObjects: plainObjects }), result.length - 1)
  }
  return result
}

const maybeMap = function maybeMap(val: unknown, fn: (value: unknown) => unknown): unknown {
  if (isArray(val)) {
    const mapped: unknown[] = []
    for (let i = 0; i < val.length; i += 1) {
      mapped[mapped.length] = fn(val[i])
    }
    return mapped
  }
  return fn(val)
}

/** What `require('./utils')` returns. */
interface Utils {
  arrayToObject: typeof arrayToObject
  assign: typeof assign
  combine: typeof combine
  compact: typeof compact
  decode: DecodeFunction
  encode: EncodeFunction
  isBuffer: typeof isBuffer
  isOverflow: typeof isOverflow
  isPrimitive: typeof isPrimitive
  isRegExp: typeof isRegExp
  markOverflow: typeof markOverflow
  maybeMap: typeof maybeMap
  merge: typeof merge
  setProperty: typeof setProperty
  toCoercible: typeof toCoercible
}

export = {
  arrayToObject: arrayToObject,
  assign: assign,
  combine: combine,
  compact: compact,
  decode: decode,
  encode: encode,
  isBuffer: isBuffer,
  isOverflow: isOverflow,
  isPrimitive: isPrimitive,
  isRegExp: isRegExp,
  markOverflow: markOverflow,
  maybeMap: maybeMap,
  merge: merge,
  setProperty: setProperty,
  toCoercible: toCoercible
} satisfies Utils
