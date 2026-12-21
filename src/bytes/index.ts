/*!
 * bytes
 * Copyright(c) 2012-2014 TJ Holowaychuk
 * Copyright(c) 2015 Jed Watson
 * MIT Licensed
 */

'use strict'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = bytes` alone, which tsc puts at
 * the end of index.js. A file with an ES `export` (even of types only)
 * would also get tsc's `__esModule` marker, which `import` then lists as a
 * name; 3.1.2 has none. `format` and `parse` are set on the function, in
 * 3.1.2's order, and Node's `import` takes the names it lists from the
 * `module.exports.format =` and `module.exports.parse =` lines, as in
 * 3.1.2. At run time those lines write to the first exports object, which
 * `module.exports = bytes` at the end then replaces. test/property.js
 * checks the names `import` lists.
 * @public
 */

bytes.format = format
bytes.parse = parse
module.exports.format = format
module.exports.parse = parse
export = bytes

/**
 * Module variables.
 * @private
 */

const formatThousandsRegExp = /\B(?=(\d{3})+(?!\d))/g

const formatDecimalsRegExp = /(?:\.0*|(\.[^0]+)0+)$/

// A plain object, as in 3.1.2: a unit such as `constructor` finds
// Object.prototype's properties, and the result follows from them.
const map: Record<string, number> = {
  b: 1,
  kb: 1 << 10,
  mb: 1 << 20,
  gb: 1 << 30,
  tb: 1024 ** 4,
  pb: 1024 ** 5
}

const parseRegExp = /^((-|\+)?(\d+(?:\.\d+)?)) *(kb|mb|gb|tb|pb)$/i

/**
 * Convert the given value in bytes into a string or parse to string to an integer in bytes.
 * @public
 */

function bytes(value: number, options?: bytes.BytesOptions): string | null
function bytes(value: string): number | null
function bytes(value: unknown, options?: bytes.BytesOptions): string | number | null {
  if (typeof value === 'string') {
    return parse(value)
  }

  if (typeof value === 'number') {
    return format(value, options)
  }

  return null
}

/**
 * Format the given value in bytes into a string.
 *
 * If the value is negative, it is kept as such. If it is a float,
 * it is rounded.
 * @public
 */

function format(value: number, options?: bytes.BytesOptions): string | null {
  if (!Number.isFinite(value)) {
    return null
  }

  const mag = Math.abs(value)
  // `&&` as in 3.1.2: `?.` would read from the prototype of a falsy
  // `options` such as 0
  const thousandsSeparator = (options && options.thousandsSeparator) || ''
  const unitSeparator = (options && options.unitSeparator) || ''
  const decimalPlaces = options && options.decimalPlaces !== undefined ? options.decimalPlaces : 2
  const fixedDecimals = Boolean(options && options.fixedDecimals)
  let unit: string = (options && options.unit) || ''

  if (!unit || !map[unit.toLowerCase()]) {
    if (mag >= map.pb!) {
      unit = 'PB'
    } else if (mag >= map.tb!) {
      unit = 'TB'
    } else if (mag >= map.gb!) {
      unit = 'GB'
    } else if (mag >= map.mb!) {
      unit = 'MB'
    } else if (mag >= map.kb!) {
      unit = 'KB'
    } else {
      unit = 'B'
    }
  }

  const val = value / (map[unit.toLowerCase()] as number)
  let str = val.toFixed(decimalPlaces)

  if (!fixedDecimals) {
    str = str.replace(formatDecimalsRegExp, '$1')
  }

  if (thousandsSeparator) {
    str = str
      .split('.')
      .map((s, i) =>
        // a function here is a replacer, as in 3.1.2
        i === 0 ? s.replace(formatThousandsRegExp, thousandsSeparator) : s
      )
      .join('.')
  }

  return str + unitSeparator + unit
}

/**
 * Parse the string value into an integer in bytes.
 *
 * If no unit is given, it is assumed the value is in bytes.
 * @public
 */

function parse(val: string | number): number | null {
  // `val` is a number here, so this is 3.1.2's global isNaN
  if (typeof val === 'number' && !Number.isNaN(val)) {
    return val
  }

  if (typeof val !== 'string') {
    return null
  }

  // Test if the string passed is valid
  const results = parseRegExp.exec(val)
  let floatValue: number
  let unit = 'b'

  if (!results) {
    // Nothing could be extracted from the given string
    floatValue = Number.parseInt(val, 10)
    unit = 'b'
  } else {
    // Retrieve the value and the unit
    floatValue = Number.parseFloat(results[1] as string)
    unit = (results[4] as string).toLowerCase()
  }

  // a number, so this is 3.1.2's global isNaN too
  if (Number.isNaN(floatValue)) {
    return null
  }

  return Math.floor((map[unit] as number) * floatValue)
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted). The shape is that of @types/bytes 3.1.5
 * (DefinitelyTyped, MIT), so code typed against it compiles unchanged.
 * @public
 */

declare namespace bytes {
  /** A unit `format()` writes in: `B`, `KB`, `MB`, `GB`, `TB` or `PB`, in either case. */
  export type Unit = 'b' | 'gb' | 'kb' | 'mb' | 'pb' | 'tb' | 'B' | 'GB' | 'KB' | 'MB' | 'PB' | 'TB'
  /** The options `format()` reads. */
  export interface BytesOptions {
    /** Digits after the decimal point; 2 by default. */
    decimalPlaces?: number | undefined
    /** Keep trailing zeros after the decimal point. */
    fixedDecimals?: boolean | undefined
    /** Separator between thousands, such as `,`. */
    thousandsSeparator?: string | undefined
    /** The unit to write in; the largest that keeps the value at least 1 by default. */
    unit?: Unit | undefined
    /** Separator between the number and the unit, such as a space. */
    unitSeparator?: string | undefined
  }
}
