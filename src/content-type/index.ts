/*!
 * content-type
 * Copyright(c) 2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * The content type object contains a type string and optional parameters.
 */
export interface ContentType {
  type: string
  index: number
  parameters: Record<string, string>
}

/**
 * Options for parsing a `Content-Type` header.
 */
export interface ParseOptions {
  /**
   * Exit early on the first semicolon, returning only the type.
   * This is useful for parsing the MIME from `Content-Type` headers.
   *
   * @default false
   */
  parameters?: boolean
  /**
   * Exits early on a comma, returning the first value and parameters.
   * This is useful for parsing `Accept` headers.
   *
   * @default false
   */
  comma?: boolean
  /**
   * The index to start parsing from: a whole number from 0 (a TypeError
   * otherwise). Past the end of the header, the type is empty.
   *
   * @default 0
   */
  start?: number
}

/** The type of the `format` function this module exports. */
export type Format = typeof format

/** The type of the `parse` function this module exports. */
export type Parse = typeof parse

const TEXT_REGEXP = /^[\u0009\u0020-\u007e\u0080-\u00ff]*$/
const TOKEN_REGEXP = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

/**
 * RegExp to match chars that must be quoted-pair in RFC 9110 sec 5.6.4
 */
const QUOTE_REGEXP = /[\\"]/g

/**
 * RegExp to match type in RFC 9110 sec 8.3.1
 *
 * media-type = type "/" subtype
 * type       = token
 * subtype    = token
 */
const TYPE_REGEXP = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+\/[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

/**
 * Null object perf optimization. Faster than `Object.create(null)` and `{ __proto__: null }`.
 *
 * TypeScript can't call `new` on a function expression, so the constructor
 * is cast to one that builds the parameters record (2.1.0 cast it to
 * `{ new (): any }`). Each instance's prototype is `C.prototype`, an object
 * with no prototype and no keys, as in 2.1.0.
 */
const NullObject = /* @__PURE__ */ (() => {
  const C = function () {}
  C.prototype = Object.create(null)
  return C
})() as unknown as new () => Record<string, string>

/**
 * Module exports.
 *
 * 2.1.0 is tsc output of ES exports: an object marked with a non-enumerable
 * `__esModule: true`, then `format` and `parse`. The same object, with its
 * keys in the same order, so `require`, `import { parse }` and transpiled
 * default imports see what they saw in 2.1.0.
 * @public
 */

module.exports = Object.defineProperty({}, '__esModule', { value: true })
module.exports.format = format
module.exports.parse = parse

/**
 * Format an object into a `Content-Type` header.
 */
function format(obj: Partial<ContentType>): string {
  const { type, parameters } = obj

  if (!type || !TYPE_REGEXP.test(type)) {
    throw new TypeError(`Invalid type: ${type}`)
  }

  let result = type

  if (parameters) {
    for (const param of Object.keys(parameters)) {
      if (!TOKEN_REGEXP.test(param)) {
        throw new TypeError(`Invalid parameter name: ${param}`)
      }

      // an own key of `parameters`, so the value is the record's string (the
      // cast only drops noUncheckedIndexedAccess's `undefined`)
      result += `; ${param}=${qstring(parameters[param] as string)}`
    }
  }

  return result
}

/**
 * Parse a `Content-Type` header.
 */
function parse(header: string, options?: ParseOptions): ContentType {
  const stopChar = options?.comma === true ? COMMA : 65_536 // Sentinel for "no stop char".
  const len = header.length
  const start = options?.start ?? 0
  // 2.1.0 used any value here: -Infinity never returned (`index++` leaves it
  // -Infinity), and negative, fractional, NaN and non-number starts gave
  // wrong types and indexes such as 14.5 or NaN
  if (!Number.isSafeInteger(start) || start < 0) {
    throw new TypeError('options.start must be a whole number from 0')
  }
  let index = skipOWS(header, start, len)

  const valueStart = index
  index = skipValue(header, index, len, stopChar)
  const valueEnd = trailingOWS(header, valueStart, index)
  const type = header.slice(valueStart, valueEnd).toLowerCase()

  if (options?.parameters === false) {
    return { type, index, parameters: new NullObject() }
  }

  return parseParameters(header, type, index, len, stopChar)
}

const SP = 32 // " "
const HTAB = 9 // "\t"
const SEMI = 59 // ";"
const EQ = 61 // "="
const DQUOTE = 34 // '"'
const BSLASH = 92 // "\\"
const COMMA = 44 // ","

/**
 * Parses the parameters of a `Content-Type` header starting at the given index.
 */
function parseParameters(header: string, type: string, index: number, len: number, stopChar: number): ContentType {
  const parameters: Record<string, string> = new NullObject()

  parameter: while (index < len) {
    if (header.charCodeAt(index) === stopChar) break

    index = skipOWS(header, index + 1 /* Skip over ; */, len)

    const keyStart = index

    while (index < len) {
      const code = header.charCodeAt(index)
      if (code === stopChar) break parameter

      if (code === SEMI) continue parameter

      if (code === EQ) {
        const keyEnd = trailingOWS(header, keyStart, index)
        const key = header.slice(keyStart, keyEnd).toLowerCase()

        index = skipOWS(header, index + 1, len)

        if (index < len && header.charCodeAt(index) === DQUOTE) {
          index++

          let value = ''
          while (index < len) {
            const code = header.charCodeAt(index++)
            if (code === DQUOTE) {
              index = skipValue(header, index, len, stopChar)
              if (parameters[key] === undefined) parameters[key] = value
              break
            }

            if (code === BSLASH && index < len) {
              value += header[index++]
              continue
            }

            value += String.fromCharCode(code)
          }

          continue parameter
        }

        const valueStart = index
        index = skipValue(header, index, len, stopChar)

        if (parameters[key] === undefined) {
          const valueEnd = trailingOWS(header, valueStart, index)
          parameters[key] = header.slice(valueStart, valueEnd)
        }

        continue parameter
      }

      index++
    }
  }

  return { type, index, parameters }
}

/**
 * Skip over characters until a semicolon or other exit character.
 */
function skipValue(str: string, index: number, len: number, stopChar: number): number {
  while (index < len) {
    const code = str.charCodeAt(index)
    if (code === SEMI || code === stopChar) break
    index++
  }
  return index
}

/**
 * Skip optional whitespace (OWS) in an HTTP header value.
 *
 * OWS is defined in RFC 9110 sec 5.6.3 as SP (" ") or HTAB ("\t").
 */
function skipOWS(header: string, index: number, len: number): number {
  while (index < len) {
    const char = header.charCodeAt(index)
    if (char !== SP && char !== HTAB) break
    index++
  }
  return index
}

/**
 * Trim optional whitespace (OWS) from the end of a substring.
 *
 * OWS is defined in RFC 9110 sec 5.6.3 as SP (" ") or HTAB ("\t").
 */
function trailingOWS(header: string, start: number, end: number): number {
  while (end > start) {
    const char = header.charCodeAt(end - 1)
    if (char !== SP && char !== HTAB) break
    end--
  }
  return end
}

/**
 * Serialize a parameter value.
 */
function qstring(str: string): string {
  if (TOKEN_REGEXP.test(str)) return str
  if (TEXT_REGEXP.test(str)) return `"${str.replace(QUOTE_REGEXP, '\\$&')}"`

  throw new TypeError(`Invalid parameter value: ${str}`)
}
