/*!
 * statuses
 * Copyright(c) 2014 Jonathan Ong
 * Copyright(c) 2016 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * `codes.json` sits next to the compiled index.js at the package root, as
 * in 2.0.2. A `require` call, not an `import`, so tsc neither resolves nor
 * copies it.
 * @private
 */

const codes = require('./codes.json') as Record<string, string>

/**
 * A map from status code to a value, as the public type gives it.
 * @private
 */
type CodeMap<T> = { [code: number]: T | undefined }

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = status` alone, at the end of
 * index.js. 2.0.2 has `module.exports = status` here; the order makes no
 * difference, because every property below is set on the function itself.
 * Node's `import` lists no names but `default` for either (the properties
 * are added after the assignment, where cjs-module-lexer doesn't look).
 * test/property.js checks the names `import` lists.
 * @public
 */

export = status

// status code to message map
status.message = codes as CodeMap<string>

// status message (lower-case) to code map
status.code = createMessageToStatusCodeMap(codes)

// array of status codes
status.codes = createStatusCodeList(codes)

// status codes for redirects
status.redirect = {
  300: true,
  301: true,
  302: true,
  303: true,
  305: true,
  307: true,
  308: true
} as CodeMap<boolean>

// status codes for empty bodies
status.empty = {
  204: true,
  205: true,
  304: true
} as CodeMap<boolean>

// status codes for when you should retry the request
status.retry = {
  502: true,
  503: true,
  504: true
} as CodeMap<boolean>

/**
 * Create a map of message to status code.
 * @private
 */

function createMessageToStatusCodeMap(codes: Record<string, string>): { [msg: string]: number | undefined } {
  const map: { [msg: string]: number } = {}

  Object.keys(codes).forEach(function forEachCode(code) {
    const message = codes[code] as string
    const status = Number(code)

    // populate map
    map[message.toLowerCase()] = status
  })

  return map
}

/**
 * Create a list of all status codes.
 * @private
 */

function createStatusCodeList(codes: Record<string, string>): number[] {
  return Object.keys(codes).map(function mapCode(code) {
    return Number(code)
  })
}

/**
 * Get the status code for given message.
 * @private
 */

function getStatusCode(message: string): number {
  const msg = message.toLowerCase()

  if (!Object.prototype.hasOwnProperty.call(status.code, msg)) {
    throw new Error('invalid status message: "' + message + '"')
  }

  return status.code[msg] as number
}

/**
 * Get the status message for given code.
 * @private
 */

function getStatusMessage(code: number): string {
  if (!Object.prototype.hasOwnProperty.call(status.message, code)) {
    throw new Error('invalid status code: ' + code)
  }

  return status.message[code] as string
}

/**
 * Get the status code.
 *
 * Given a number, this will throw if it is not a known status
 * code, otherwise the code will be returned. Given a string,
 * the string will be parsed for a number and return the code
 * if valid, otherwise will lookup the code assuming this is
 * the status message.
 *
 * The overloads are @types/statuses 2.0's (DefinitelyTyped, MIT), so the
 * implementation has the same type as index.d.ts (test/types.ts checks
 * that). `code` is `unknown` in the implementation because 2.0.2 checks
 * its type at run time.
 *
 * @param {string|number} code
 * @returns {number}
 * @public
 */

function status(code: number): string
function status<S extends string>(code: S): status.Result<S>
function status(code: unknown): string | number {
  if (typeof code === 'number') {
    return getStatusMessage(code)
  }

  if (typeof code !== 'string') {
    throw new TypeError('code must be a number or string')
  }

  // '403'
  const n = parseInt(code, 10)
  if (!isNaN(n)) {
    return getStatusMessage(n)
  }

  return getStatusCode(code)
}

type NumericAscii = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '0'
type NonNumericAscii<S> = S extends `${NumericAscii}` ? never : any
type IsNumericString<S extends string> = S extends `${number}` ? any : never
type IsNonNumericString<S extends string> = S extends `${NonNumericAscii<S>}${infer _}` ? any : never

declare namespace status {
  /**
   * What `status(code)` returns for a string `code`: the message for a
   * numeric string, the code for any other, as @types/statuses gives it.
   */
  type Result<S extends string> =
    S extends IsNumericString<S> ? string : S extends IsNonNumericString<S> ? number : string | number
}
