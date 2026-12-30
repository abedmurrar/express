/*!
 * body-parser
 * Copyright(c) 2014 Jonathan Ong
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)` or the type the
 * file exports for its `module.exports`, so the compiled output calls them
 * directly, with no interop helpers in between.
 * @private
 */

const debug = (require('node:util') as typeof import('node:util')).debuglog('body-parser:json')
const read = require('../read') as ReadFunction
const { normalizeOptions } = require('../utils') as Utils

import type { BodyParserHandler, ReadFunction } from '../read'
import type { BodyParserOptions, Utils } from '../utils'

/** `json()` options. */
export interface JsonOptions extends BodyParserOptions {
  /** passed to `JSON.parse` as its second argument */
  reviver?: ((this: unknown, key: string, value: unknown) => unknown) | undefined
  /** accept only objects and arrays, defaulting to true */
  strict?: boolean | undefined
}

/** `json()` itself. */
export type JsonFunction = (options?: JsonOptions | null) => BodyParserHandler

/**
 * Module exports.
 */

module.exports = json

/**
 * RegExp to match the first non-whitespace character in a string.
 *
 * Allowed whitespace is defined in RFC 7159:
 *
 *    ws = *(
 *            %x20 /              ; Space
 *            %x09 /              ; Horizontal tab
 *            %x0A /              ; Line feed or New line
 *            %x0D )              ; Carriage return
 */
const FIRST_NON_WHITESPACE_REGEXP = /^[\x20\x09\x0a\x0d]*([^\x20\x09\x0a\x0d]|$)/ // eslint-disable-line no-control-regex

const JSON_SYNTAX_CHAR = '#'
const JSON_SYNTAX_REGEXP = /#+/g

/**
 * Create a middleware to parse JSON bodies.
 *
 * @param {Object} [options]
 * @returns {Function}
 * @public
 */
function json(options?: JsonOptions | null): BodyParserHandler {
  const normalizedOptions = normalizeOptions(options, 'application/json')

  const parse = createJsonParser(options)

  const readOptions = {
    ...normalizedOptions,
    // assert charset per RFC 7159 sec 8.1
    isValidCharset: (charset: string) => charset.slice(0, 4) === 'utf-'
  }

  return function jsonParser(req, res, next) {
    read(req, res, next, parse, debug, readOptions)
  }
}

/**
 * A `"__proto__":` or `"constructor":` key in JSON text, with any of its
 * letters written as a `\\u` escape, which JSON.parse reads as the same key.
 * From secure-json-parse 4.1.1 (fastify/secure-json-parse, BSD-3-Clause).
 * @private
 */

const SUSPECT_PROTO_REGEXP =
  /"(?:_|\\u005[Ff])(?:_|\\u005[Ff])(?:p|\\u0070)(?:r|\\u0072)(?:o|\\u006[Ff])(?:t|\\u0074)(?:o|\\u006[Ff])(?:_|\\u005[Ff])(?:_|\\u005[Ff])"\s*:/
const SUSPECT_CONSTRUCTOR_REGEXP =
  /"(?:c|\\u0063)(?:o|\\u006[Ff])(?:n|\\u006[Ee])(?:s|\\u0073)(?:t|\\u0074)(?:r|\\u0072)(?:u|\\u0075)(?:c|\\u0063)(?:t|\\u0074)(?:o|\\u006[Ff])(?:r|\\u0072)"\s*:/

/**
 * Refuse a parsed body with a `__proto__` key, or a `constructor` key whose
 * object has a `prototype` key, at any depth: JSON.parse makes them own
 * properties, which pollute Object.prototype once an app deep-merges the body
 * into another object. secure-json-parse 4.1.1's default (`protoAction` and
 * `constructorAction` 'error'), ported: the text is only walked when it could
 * hold such a key, and the SyntaxError becomes a 400 (`entity.parse.failed`).
 *
 * 6.x (MIGRATING-6.md): Express 5 passed them through.
 *
 * @param {*} obj the parsed body
 * @param {string} text the body it was parsed from
 * @returns {*} obj
 * @private
 */
function rejectPrototypeKeys(obj: unknown, text: string): unknown {
  if (obj === null || typeof obj !== 'object') return obj
  // Both regular expressions need the key as it is, or a "\u" in it. Looking for
  // that takes a third of their work.
  if (!text.includes('\\u') && !text.includes('__proto__') && !text.includes('constructor')) return obj
  if (!SUSPECT_PROTO_REGEXP.test(text) && !SUSPECT_CONSTRUCTOR_REGEXP.test(text)) return obj

  let next: object[] = [obj]

  while (next.length !== 0) {
    const nodes = next
    next = []

    for (const node of nodes) {
      const ctor = Object.hasOwn(node, 'constructor') ? (node as { constructor: unknown }).constructor : undefined

      if (
        Object.hasOwn(node, '__proto__') ||
        (ctor !== null && typeof ctor === 'object' && Object.hasOwn(ctor, 'prototype'))
      ) {
        throw new SyntaxError('Object contains forbidden prototype property')
      }

      for (const key in node) {
        const value = (node as Record<string, unknown>)[key]
        if (value && typeof value === 'object') next.push(value)
      }
    }
  }

  return obj
}

/**
 * Create a JSON parse function
 *
 * @param {object} [options]
 * @return {function}
 * @private
 */
function createJsonParser(options?: JsonOptions | null): (body: string) => unknown {
  const reviver = options?.reviver
  const strict = options?.strict !== false

  if (strict) {
    return function parse(body) {
      if (body.length === 0) {
        // special-case empty json body, as it's a common client-side mistake
        // TODO: maybe make this configurable or part of "strict" option
        return {}
      }

      if (body[0] !== '{' && body[0] !== '[') {
        const first = firstNonWhitespaceChar(body)
        if (first !== '{' && first !== '[') {
          debug('strict violation')
          throw createStrictSyntaxError(body, first)
        }
      }

      let obj: unknown
      try {
        debug('parse json')
        obj = JSON.parse(body, reviver)
      } catch (e) {
        throw normalizeJsonSyntaxError(e as SyntaxError, {
          message: (e as SyntaxError).message,
          stack: (e as SyntaxError).stack
        })
      }
      return rejectPrototypeKeys(obj, body)
    }
  }

  return function parseNonStrict(body) {
    if (body.length === 0) {
      // special-case empty json body, as it's a common client-side mistake
      // TODO: maybe make this configurable or part of "strict" option
      return {}
    }

    let obj: unknown
    try {
      debug('parse json')
      obj = JSON.parse(body, reviver)
    } catch (e) {
      throw normalizeJsonSyntaxError(e as SyntaxError, {
        message: (e as SyntaxError).message,
        stack: (e as SyntaxError).stack
      })
    }
    return rejectPrototypeKeys(obj, body)
  }
}

/**
 * Create strict violation syntax error matching native error.
 *
 * @param {string} str
 * @param {string} char
 * @returns {Error}
 * @private
 */
function createStrictSyntaxError(str: string, char: string | undefined): SyntaxError {
  const index = str.indexOf(char as string)
  let partial = ''

  if (index !== -1) {
    partial = str.substring(0, index) + JSON_SYNTAX_CHAR.repeat(str.length - index)
  }

  try {
    JSON.parse(partial)
    throw new SyntaxError('strict violation')
  } catch (e) {
    return normalizeJsonSyntaxError(e as SyntaxError, {
      message: (e as SyntaxError).message.replace(JSON_SYNTAX_REGEXP, function (placeholder) {
        return str.substring(index, index + placeholder.length)
      }),
      stack: (e as SyntaxError).stack
    })
  }
}

/**
 * Get the first non-whitespace character in a string.
 *
 * @param {string} str
 * @returns {string|undefined}
 * @private
 */
function firstNonWhitespaceChar(str: string): string | undefined {
  const match = FIRST_NON_WHITESPACE_REGEXP.exec(str)

  return match && match[1] ? match[1] : undefined
}

/**
 * Normalize a SyntaxError for JSON.parse.
 *
 * @param {SyntaxError} error
 * @param {Object} obj
 * @returns {SyntaxError}
 * @private
 */
function normalizeJsonSyntaxError(
  error: SyntaxError,
  obj: { message: string; stack: string | undefined }
): SyntaxError {
  const keys = Object.getOwnPropertyNames(error)

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string
    if (key !== 'stack' && key !== 'message') {
      delete (error as SyntaxError & { [key: string]: unknown })[key]
    }
  }

  // replace stack before message for Node.js 0.10 and below
  error.stack = (obj.stack as string).replace(error.message, obj.message)
  error.message = obj.message

  return error
}
