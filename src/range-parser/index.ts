/*!
 * range-parser
 * Copyright(c) 2012-2014 TJ Holowaychuk
 * Copyright(c) 2015-2016 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = rangeParser` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 1.3.0 has none. test/property.js checks the names
 * `import` lists.
 * @public
 */

export = rangeParser

/**
 * A range with the index of its place in the header, while ranges are
 * combined.
 * @private
 */
interface IndexedRange extends rangeParser.Range {
  index: number
}

/**
 * Parse "Range" header `str` relative to the given file `size`.
 *
 * `size` is used as 1.3.0 uses it, in `size - end` and `size - 1`, so a
 * value that isn't a number is converted the same way, at the same points.
 *
 * @param {Number} size
 * @param {String} str
 * @param {Object} [options]
 * @return {Array}
 * @public
 */

function rangeParser(
  size: number,
  str: string,
  options?: rangeParser.Options
): rangeParser.Result | rangeParser.Ranges {
  if (typeof str !== 'string') {
    throw new TypeError('argument str must be a string')
  }

  const index = str.indexOf('=')

  if (index === -1) {
    return -2
  }

  // split the range string
  const arr = str.slice(index + 1).split(',')
  const ranges = [] as unknown as rangeParser.Ranges

  // add ranges type
  ranges.type = str.slice(0, index)

  // parse all ranges
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i] as string
    const indexOf = item.indexOf('-')
    if (indexOf === -1) {
      return -2
    }

    const startStr = item.slice(0, indexOf).trim()
    const endStr = item.slice(indexOf + 1).trim()

    let start = parsePos(startStr)
    let end = parsePos(endStr)

    if (startStr.length === 0) {
      start = size - end
      end = size - 1
    } else if (endStr.length === 0) {
      end = size - 1
    }

    // limit last-byte-pos to current length
    if (end > size - 1) {
      end = size - 1
    }

    if (Number.isNaN(start) || Number.isNaN(end)) {
      return -2
    }

    // invalid or unsatisifiable
    if (start > end || start < 0) {
      continue
    }

    // add range
    ranges.push({
      start: start,
      end: end
    })
  }

  if (ranges.length < 1) {
    // unsatisifiable
    return -1
  }

  return options && options.combine ? combineRanges(ranges) : ranges
}

/**
 * Parse string to integer.
 * @private
 */

function parsePos(str: string): number {
  if (/^\d+$/.test(str)) return Number(str)
  return Number.NaN
}

/**
 * Combine overlapping & adjacent ranges.
 * @private
 */

function combineRanges(ranges: rangeParser.Ranges): rangeParser.Ranges {
  const ordered = ranges.map(mapWithIndex).sort(sortByRangeStart)

  let j = 0
  for (let i = 1; i < ordered.length; i++) {
    const range = ordered[i] as IndexedRange
    const current = ordered[j] as IndexedRange

    if (range.start > current.end + 1) {
      // next range
      ordered[++j] = range
    } else if (range.end > current.end) {
      // extend range
      current.end = range.end
      current.index = Math.min(current.index, range.index)
    }
  }

  // trim ordered array
  ordered.length = j + 1

  // generate combined range
  const combined = ordered.sort(sortByRangeIndex).map(mapWithoutIndex) as rangeParser.Ranges

  // copy ranges type
  combined.type = ranges.type

  return combined
}

/**
 * Map function to add index value to ranges.
 * @private
 */

function mapWithIndex(range: rangeParser.Range, index: number): IndexedRange {
  return {
    start: range.start,
    end: range.end,
    index: index
  }
}

/**
 * Map function to remove index value from ranges.
 * @private
 */

function mapWithoutIndex(range: IndexedRange): rangeParser.Range {
  return {
    start: range.start,
    end: range.end
  }
}

/**
 * Sort function to sort ranges by index.
 * @private
 */

function sortByRangeIndex(a: IndexedRange, b: IndexedRange): number {
  return a.index - b.index
}

/**
 * Sort function to sort ranges by start position.
 * @private
 */

function sortByRangeStart(a: IndexedRange, b: IndexedRange): number {
  return a.start - b.start
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted). The shape is that of @types/range-parser 1.2.
 * @public
 */

declare namespace rangeParser {
  /** The ranges, with the range type (usually `bytes`) as `type`. */
  export interface Ranges extends Array<Range> {
    type: string
  }
  /** One range: its first and last byte positions. */
  export interface Range {
    start: number
    end: number
  }
  /** The options `rangeParser()` reads. */
  export interface Options {
    /** Combine overlapping and adjacent ranges into one. */
    combine?: boolean | undefined
  }
  /** Unsatisfiable. */
  export type ResultUnsatisfiable = -1
  /** Syntactically invalid. */
  export type ResultInvalid = -2
  /** `-1` or `-2`. */
  export type Result = ResultUnsatisfiable | ResultInvalid
  /** The `rangeParser` function. */
  export interface RangeParser {
    (size: number, str: string, options?: Options): Result | Ranges
  }
}
