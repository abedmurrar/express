/*!
 * negotiator
 * Copyright(c) 2012 Federico Romero
 * Copyright(c) 2012-2014 Isaac Z. Schlueter
 * Copyright(c) 2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @private
 */

const preferredCharsets = require('./lib/charset') as typeof import('./lib/charset')
const preferredEncodings = require('./lib/encoding') as typeof import('./lib/encoding')
const preferredLanguages = require('./lib/language') as typeof import('./lib/language')
const preferredMediaTypes = require('./lib/mediaType') as typeof import('./lib/mediaType')

/**
 * A negotiator for one request. Each method returns the provided values the
 * client accepts, best first (or the header's own values, when none are
 * provided); the singular methods return only the best one.
 * @public
 */

interface Negotiator {
  request: Negotiator.Request
  charset(available?: readonly string[]): string | undefined
  charsets(available?: readonly string[]): string[]
  encoding(available?: readonly string[], opts?: Negotiator.EncodingOptions): string | undefined
  encodings(available?: readonly string[], options?: Negotiator.EncodingOptions): string[]
  language(available?: readonly string[]): string | undefined
  languages(available?: readonly string[]): string[]
  mediaType(available?: readonly string[]): string | undefined
  mediaTypes(available?: readonly string[]): string[]
  preferredCharset(available?: readonly string[]): string | undefined
  preferredCharsets(available?: readonly string[]): string[]
  preferredEncoding(available?: readonly string[], opts?: Negotiator.EncodingOptions): string | undefined
  preferredEncodings(available?: readonly string[], options?: Negotiator.EncodingOptions): string[]
  preferredLanguage(available?: readonly string[]): string | undefined
  preferredLanguages(available?: readonly string[]): string[]
  preferredMediaType(available?: readonly string[]): string | undefined
  preferredMediaTypes(available?: readonly string[]): string[]
}

/**
 * Create a Negotiator instance from a request.
 *
 * A function, as in 1.1.0, not a class: it works without `new`. The cast
 * gives it its constructor type (`Negotiator.Constructor`, below), so its
 * prototype methods are typed; it compiles to nothing.
 * @param {object} request
 * @public
 */

const Negotiator = function Negotiator(this: Negotiator, request: Negotiator.Request): Negotiator | void {
  if (!(this instanceof Negotiator)) {
    return new (Negotiator as unknown as Negotiator.Constructor)(request)
  }

  this.request = request
} as unknown as Negotiator.Constructor

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = Negotiator` alone, which tsc
 * puts at the end of index.js, with no `__esModule` marker, as in 1.1.0.
 * So `Negotiator.Negotiator` is set on the function itself, and Node's
 * `import`, which takes the names it lists from the text of index.js
 * (cjs-module-lexer), finds it in the `module.exports.Negotiator =` line, as
 * in 1.1.0. At run time that line writes to the original exports object,
 * which the final assignment replaces. test/property.js checks the names
 * `import` lists.
 * @public
 */

Negotiator.Negotiator = Negotiator
module.exports.Negotiator = Negotiator
export = Negotiator

// The headers are read as strings: Node joins a repeated Accept, Accept-Charset,
// Accept-Encoding or Accept-Language header into one. An array (only when
// code sets `headers` itself) reaches the parsers as in 1.1.0, which throw a
// TypeError for it. The casts compile to nothing.

Negotiator.prototype.charset = function charset(available) {
  const set = this.charsets(available)
  return set && set[0]
}

Negotiator.prototype.charsets = function charsets(available) {
  return preferredCharsets(this.request.headers['accept-charset'] as string | undefined, available)
}

Negotiator.prototype.encoding = function encoding(available, opts) {
  const set = this.encodings(available, opts)
  return set && set[0]
}

Negotiator.prototype.encodings = function encodings(available, options) {
  const opts = options || {}
  return preferredEncodings(this.request.headers['accept-encoding'] as string | undefined, available, opts.preferred)
}

Negotiator.prototype.language = function language(available) {
  const set = this.languages(available)
  return set && set[0]
}

Negotiator.prototype.languages = function languages(available) {
  return preferredLanguages(this.request.headers['accept-language'] as string | undefined, available)
}

Negotiator.prototype.mediaType = function mediaType(available) {
  const set = this.mediaTypes(available)
  return set && set[0]
}

Negotiator.prototype.mediaTypes = function mediaTypes(available) {
  return preferredMediaTypes(this.request.headers.accept as string | undefined, available)
}

// Backwards compatibility
Negotiator.prototype.preferredCharset = Negotiator.prototype.charset
Negotiator.prototype.preferredCharsets = Negotiator.prototype.charsets
Negotiator.prototype.preferredEncoding = Negotiator.prototype.encoding
Negotiator.prototype.preferredEncodings = Negotiator.prototype.encodings
Negotiator.prototype.preferredLanguage = Negotiator.prototype.language
Negotiator.prototype.preferredLanguages = Negotiator.prototype.languages
Negotiator.prototype.preferredMediaType = Negotiator.prototype.mediaType
Negotiator.prototype.preferredMediaTypes = Negotiator.prototype.mediaTypes

/**
 * The types this module exports, merged with the function and the instance
 * interface (types only, so nothing is emitted). The names are those of
 * `@types/negotiator` 0.6 (DefinitelyTyped, MIT), with 1.1.0's `preferred`
 * encodings option and the constructor's own type added.
 * @public
 */

declare namespace Negotiator {
  /** A request's headers, as a negotiator reads them. */
  export interface Headers {
    readonly [key: string]: string | readonly string[] | undefined
  }

  /** What a negotiator reads from a request: its headers. */
  export interface Request {
    headers: Headers
  }

  /** `encoding()` and `encodings()` options. */
  export interface EncodingOptions {
    /** encodings to prefer, in order, among those of the same quality */
    preferred?: readonly string[] | undefined
  }

  /** `Negotiator` itself, which works with or without `new`. */
  export interface Constructor {
    new (request: Request): Negotiator
    (request: Request): Negotiator
    prototype: Negotiator
    Negotiator: Constructor
  }
}
