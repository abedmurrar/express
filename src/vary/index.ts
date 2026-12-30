/*!
 * vary
 * Copyright(c) 2014-2017 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { ServerResponse } from 'node:http'

/**
 * A response, as this module reads and writes it: 1.1.2 checks only that
 * `getHeader` and `setHeader` are there (truthy), then calls them as
 * methods of `res`.
 * @private
 */
interface ResponseLike {
  getHeader?: (name: string) => unknown
  setHeader?: (name: string, value: string) => unknown
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = vary` alone, which tsc puts at
 * the end of index.js. A file with an ES `export` (even of types only)
 * would also get tsc's `__esModule` marker, which `import` then lists as a
 * name; 1.1.2 has none.
 *
 * `append` is set on the function itself, so it is there once
 * `module.exports` is the function. Node's `import` takes the names it
 * lists from the text of index.js (cjs-module-lexer), and finds `append`
 * in the `module.exports.append =` line below, as in 1.1.2. At run time
 * that line writes to the original exports object, which the
 * `module.exports = vary` at the end then replaces. test/property.js
 * checks the names `import` lists.
 * @public
 */

vary.append = append
module.exports.append = append
export = vary

/**
 * RegExp to match field-name in RFC 7230 sec 3.2
 *
 * field-name    = token
 * token         = 1*tchar
 * tchar         = "!" / "#" / "$" / "%" / "&" / "'" / "*"
 *               / "+" / "-" / "." / "^" / "_" / "`" / "|" / "~"
 *               / DIGIT / ALPHA
 *               ; any VCHAR, except delimiters
 */

const FIELD_NAME_REGEXP = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

/**
 * Append a field to a vary header.
 *
 * `field` is typed `unknown` because 1.1.2 takes anything: a value that
 * isn't an array goes through String(), and the items of an array are
 * used as they are (RegExp#test() converts them to strings, and
 * `toLowerCase` is then called on each). The casts below change nothing
 * at run time, so the same values pass, and the same values throw the same
 * errors, with the same messages.
 *
 * @param {String} header
 * @param {String|Array} field
 * @return {String}
 * @public
 */

function append(header: unknown, field: unknown): string {
  if (typeof header !== 'string') {
    throw new TypeError('header argument is required')
  }

  if (!field) {
    throw new TypeError('field argument is required')
  }

  // get fields array
  const fields: readonly unknown[] = !Array.isArray(field) ? parse(String(field)) : field

  // assert on invalid field names
  for (let j = 0; j < fields.length; j++) {
    if (!FIELD_NAME_REGEXP.test(fields[j] as string)) {
      throw new TypeError('field argument contains an invalid header name')
    }
  }

  // existing, unspecified vary
  if (header === '*') {
    return header
  }

  // enumerate current values
  let val = header
  const vals = parse(header.toLowerCase())

  // unspecified vary
  if (fields.indexOf('*') !== -1 || vals.indexOf('*') !== -1) {
    return '*'
  }

  for (let i = 0; i < fields.length; i++) {
    const fld = (fields[i] as string).toLowerCase()

    // append value (case-preserving)
    if (vals.indexOf(fld) === -1) {
      vals.push(fld)
      val = val ? val + ', ' + (fields[i] as string) : (fields[i] as string)
    }
  }

  return val
}

/**
 * Parse a vary header into an array.
 *
 * @param {String} header
 * @return {Array}
 * @private
 */

function parse(header: string): string[] {
  let end = 0
  const list: string[] = []
  let start = 0

  // gather tokens
  for (let i = 0, len = header.length; i < len; i++) {
    switch (header.charCodeAt(i)) {
      case 0x20 /*   */:
        if (start === end) {
          start = end = i + 1
        }
        break
      case 0x2c /* , */:
        list.push(header.substring(start, end))
        start = end = i + 1
        break
      default:
        end = i + 1
        break
    }
  }

  // final token
  list.push(header.substring(start, end))

  return list
}

/**
 * Mark that a request is varied on a header field.
 *
 * @param {Object} res
 * @param {String|Array} field
 * @public
 */

function vary(res: ResponseLike | null | undefined, field: unknown): void {
  if (!res || !res.getHeader || !res.setHeader) {
    // quack quack
    throw new TypeError('res argument is required')
  }

  // get existing header
  let val: unknown = res.getHeader('Vary') || ''
  const header = Array.isArray(val) ? val.join(', ') : String(val)

  // Not in 1.1.2: one name and no header yet, the usual call. append() gives that
  // name back, after splitting the empty header and the name into lists
  if (header === '' && typeof field === 'string' && FIELD_NAME_REGEXP.test(field)) {
    res.setHeader('Vary', field)
    return
  }

  // set new header (`val` is append()'s result here, as in 1.1.2)
  if ((val = append(header, field))) {
    res.setHeader('Vary', val as string)
  }
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace vary {
  /** The `vary` function, and `vary.append`. */
  export interface Vary {
    (res: ServerResponse, field: string | string[]): void
    append(header: string, field: string | string[]): string
  }
}
