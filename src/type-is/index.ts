/*!
 * type-is
 * Copyright(c) 2014 Jonathan Ong
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/** A request, as @types/type-is and index.d.ts type it. */
type IncomingMessage = import('node:http').IncomingMessage

/**
 * A request, as this module reads it: only its headers.
 * @private
 */
interface RequestLike {
  headers: Record<string, unknown>
}

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between, and loads
 * them in 2.1.0's order.
 * @private
 */

// Express's copy: our vendored content-type (the fork requires the npm one)
const contentType = require('../content-type') as { parse: import('../content-type').Parse }
const mime = require('../mime-types') as typeof import('../mime-types')
const typer = require('../media-typer') as typeof import('../media-typer')

/**
 * Module exports.
 *
 * 2.1.0's object, built in its order. `satisfies` checks each property
 * against its public type (in the namespace at the end) and compiles to
 * nothing.
 *
 * `export =` compiles to `module.exports = typeofrequest` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 2.1.0 has none. So the four properties are set on the
 * function itself, and Node's `import`, which takes the names it lists
 * from the text of index.js (cjs-module-lexer), finds them in the
 * `module.exports.x =` lines, as in 2.1.0. At run time those lines write
 * to the original exports object, which the final assignment replaces.
 * test/property.js checks the names `import` lists.
 * @public
 */

typeofrequest.is = typeis satisfies typeofrequest.Is
typeofrequest.hasBody = hasbody satisfies typeofrequest.HasBody
typeofrequest.normalize = normalize satisfies typeofrequest.Normalize
typeofrequest.match = mimeMatch satisfies typeofrequest.Match
module.exports.is = typeis
module.exports.hasBody = hasbody
module.exports.normalize = normalize
module.exports.match = mimeMatch
export = typeofrequest

/**
 * Compare a `value` content-type with `types`.
 * Each `type` can be an extension like `html`,
 * a special shortcut like `multipart` or `urlencoded`,
 * or a mime type.
 *
 * If no types match, `false` is returned.
 * Otherwise, the first `type` that matches is returned.
 *
 * 2.1.0 copied the flattened types out of `arguments`; here they are the
 * rest parameter, so `typeis.length` is still 2.
 * @public
 */

function typeis(mediaType: string, types: string[]): string | false
function typeis(mediaType: string, ...types: string[]): string | false
function typeis(value: unknown, types_?: unknown, ...rest: unknown[]): string | false {
  // Backward compatibility. TODO: Remove.
  if (value && typeof value === 'object') {
    value = (value as RequestLike).headers['content-type']
  }

  // remove parameters and normalize
  const val = normalizeType(value)

  // no type or invalid
  if (!val) {
    return false
  }

  // support flattened arguments: a truthy value that is not an array is the
  // first of them. `types` is then an array or falsy (typed as undefined).
  const types = (types_ && !Array.isArray(types_) ? [types_, ...rest] : types_) as readonly unknown[] | undefined

  // no types, return the content type
  if (!types || !types.length) {
    return val
  }

  for (let i = 0; i < types.length; i++) {
    // normalize() returns false for anything that is not a string, so a
    // type that matches is a string
    const type = types[i] as string
    const expected = normalize(type)
    // Not in 2.1.0: a type equal to the request's matches without
    // mimeMatch() splitting both (about 105 ns for application/json, more
    // with parameters). `val` passed media-typer's test, so it is exactly
    // type/subtype without a `*`, which mimeMatch() would also match. Left
    // out of mimeMatch() itself, which is public as `typeis.match()` and
    // takes any two strings. For the same reason, a type without a `*` that
    // isn't equal doesn't match, as when a form meets express.json().
    if (expected === val || (expected && expected.includes('*') && mimeMatch(expected, val))) {
      return type[0] === '+' || type.indexOf('*') !== -1 ? val : type
    }
  }

  // no matches
  return false
}

/**
 * Check if a request has a request body.
 * A request with a body __must__ either have `transfer-encoding`
 * or `content-length` headers set.
 * http://www.w3.org/Protocols/rfc2616/rfc2616-sec4.html#sec4.3
 *
 * The global isNaN, as in 2.1.0: it converts its argument to a number first
 * ('' and ' 12 ' are numbers, 'bogus' and undefined are not), which
 * Number.isNaN does not. The cast only satisfies its `number` parameter.
 *
 * Not in 2.1.0, from jshttp/type-is#36 (sogaani, closed unmerged): an
 * HTTP/2 request (Node's compatibility API) has a body unless the client
 * ended the stream with its headers (`Http2Stream#endAfterHeaders`, Node
 * 10.11). HTTP/2 has no `transfer-encoding`, and its `content-length` is
 * optional (RFC 9113 section 8.1.1).
 * @public
 */

function hasbody(req: IncomingMessage): boolean {
  return (
    req.headers['transfer-encoding'] !== undefined ||
    !isNaN(req.headers['content-length'] as unknown as number) ||
    (req.httpVersionMajor === 2 &&
      (req as IncomingMessage & { stream?: { endAfterHeaders?: boolean } }).stream?.endAfterHeaders === false)
  )
}

/**
 * Check if the incoming request contains the "Content-Type"
 * header field, and it contains any of the give mime `type`s.
 * If there is no request body, `null` is returned.
 * If there is no content type, `false` is returned.
 * Otherwise, it returns the first `type` that matches.
 *
 * Examples:
 *
 *     // With Content-Type: text/html; charset=utf-8
 *     this.is('html'); // => 'html'
 *     this.is('text/html'); // => 'text/html'
 *     this.is('text/*', 'application/json'); // => 'text/html'
 *
 *     // When Content-Type is application/json
 *     this.is('json', 'urlencoded'); // => 'json'
 *     this.is('application/json'); // => 'application/json'
 *     this.is('html', 'application/*'); // => 'application/json'
 *
 *     this.is('html'); // => false
 *
 * 2.1.0 sliced the flattened types out of `arguments`; here they are the
 * rest parameter, so `typeofrequest.length` is still 2.
 * @public
 */

function typeofrequest(request: IncomingMessage, types: string[]): string | false | null
function typeofrequest(request: IncomingMessage, ...types: string[]): string | false | null
function typeofrequest(req: IncomingMessage, types_?: unknown, ...rest: unknown[]): string | false | null {
  // no body
  if (!hasbody(req)) return null
  // support flattened arguments
  const types = rest.length > 0 ? [types_, ...rest] : types_
  // request content type
  const value = req.headers['content-type']

  return typeis(value as string, types as string[])
}

/**
 * Normalize a mime type.
 * If it's a shorthand, expand it to a valid mime type.
 *
 * In general, you probably want:
 *
 *   const type = is(req, ['urlencoded', 'json', 'multipart']);
 *
 * Then use the appropriate body parsers.
 * These three are the most common request body types
 * and are thus ensured to work.
 * @public
 */

function normalize(type: string): string | false {
  if (typeof type !== 'string') {
    // invalid type
    return false
  }

  switch (type) {
    case 'urlencoded':
      return 'application/x-www-form-urlencoded'
    case 'multipart':
      return 'multipart/*'
  }

  if (type[0] === '+') {
    // "+json" -> "*/*+json" expando
    return '*/*' + type
  }

  return type.indexOf('/') === -1 ? mime.lookup(type) : type
}

/**
 * Check if `expected` mime type
 * matches `actual` mime type with
 * wildcard and +suffix support.
 *
 * The parameter names are 2.1.0's: a value without `split` throws a
 * TypeError that names them ("actual.split is not a function"). The parts
 * are read only after the check that there are two of each, so the
 * non-null assertions hold.
 * @public
 */

function mimeMatch(expected: false | string, actual: string): boolean {
  // invalid type
  if (expected === false) {
    return false
  }

  // split types
  const actualParts = actual.split('/')
  const expectedParts = expected.split('/')

  // invalid format
  if (actualParts.length !== 2 || expectedParts.length !== 2) {
    return false
  }

  // validate type
  if (expectedParts[0] !== '*' && expectedParts[0] !== actualParts[0]) {
    return false
  }

  // validate suffix wildcard
  if (expectedParts[1]!.slice(0, 2) === '*+') {
    return (
      expectedParts[1]!.length <= actualParts[1]!.length + 1 &&
      expectedParts[1]!.slice(1) === actualParts[1]!.slice(1 - expectedParts[1]!.length)
    )
  }

  // validate subtype
  if (expectedParts[1] !== '*' && expectedParts[1] !== actualParts[1]) {
    return false
  }

  return true
}

/**
 * Normalize a type and remove parameters.
 *
 * content-type 2.x parses only strings: anything else that is truthy reaches
 * it as in 2.1.0 and throws its TypeError. The cast only satisfies its
 * `string` parameter.
 * @private
 */
function normalizeType(value: unknown): string | null {
  if (!value) return null
  const type = contentType.parse(value as string, { parameters: false }).type

  return typer.test(type) ? type : null
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace typeofrequest {
  /** The type of `typeis(req, types)`, the function this module exports. */
  export interface TypeOfRequest {
    (request: IncomingMessage, types: string[]): string | false | null
    (request: IncomingMessage, ...types: string[]): string | false | null
  }

  /** The type of `typeis.is(mediaType, types)`. */
  export interface Is {
    (mediaType: string, types: string[]): string | false
    (mediaType: string, ...types: string[]): string | false
  }

  /** The type of `typeis.hasBody(req)`. */
  export type HasBody = (request: IncomingMessage) => boolean

  /** The type of `typeis.normalize(type)`. */
  export type Normalize = (type: string) => string | false

  /** The type of `typeis.match(expected, actual)`. */
  export type Match = (expected: false | string, actual: string) => boolean
}
