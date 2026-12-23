/*!
 * accepts
 * Copyright(c) 2014 Jonathan Ong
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

// Express's copies: our vendored negotiator and mime-types (the fork requires the npm ones)
const Negotiator = require('../negotiator') as typeof import('../negotiator')
const mime = require('../mime-types') as typeof import('../mime-types')

type IncomingHttpHeaders = import('node:http').IncomingHttpHeaders

/**
 * What the methods read from `this`: 2.0.0's constructor sets `headers` and
 * `negotiator` on every object. The public type, `Accepts.Accepts` (as in
 * `@types/accepts`), doesn't list them.
 * @private
 */

interface State extends Accepts.Accepts {
  headers: IncomingHttpHeaders
  negotiator: InstanceType<typeof Negotiator>
}

/**
 * Create a new Accepts object for the given req.
 *
 * A function, as in 2.0.0, not a class: it works without `new`. The cast
 * gives it its constructor type (`Accepts.Constructor`, below), so its
 * prototype methods are typed; it compiles to nothing.
 *
 * @param {object} req
 * @public
 */

const Accepts = function Accepts(this: State, req: Accepts.Request): State | void {
  if (!(this instanceof Accepts)) {
    return new (Accepts as unknown as Accepts.Constructor)(req) as State
  }

  this.headers = req.headers
  this.negotiator = new Negotiator(req)
} as unknown as Accepts.Constructor

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = Accepts`, which tsc puts at the
 * end of index.js, with no `__esModule` marker, as in 2.0.0, so `import`
 * lists the same names. test/property.js checks them.
 * @public
 */

export = Accepts

/**
 * Check if the given `type(s)` is acceptable, returning
 * the best match when true, otherwise `undefined`, in which
 * case you should respond with 406 "Not Acceptable".
 *
 * The `type` value may be a single mime type string
 * such as "application/json", the extension name
 * such as "json" or an array `["json", "html", "text/plain"]`. When a list
 * or array is given the _best_ match, if any is returned.
 *
 * Examples:
 *
 *     // Accept: text/html
 *     this.types('html');
 *     // => "html"
 *
 *     // Accept: text/*, application/json
 *     this.types('html');
 *     // => "html"
 *     this.types('text/html');
 *     // => "text/html"
 *     this.types('json', 'text');
 *     // => "json"
 *     this.types('application/json');
 *     // => "application/json"
 *
 *     // Accept: text/*, application/json
 *     this.types('image/png');
 *     this.types('png');
 *     // => undefined
 *
 *     // Accept: text/*;q=.5, application/json
 *     this.types(['html', 'json']);
 *     this.types('html', 'json');
 *     // => "json"
 *
 * @param {String|Array} types...
 * @return {String|Array|Boolean}
 * @public
 */

Accepts.prototype.type = Accepts.prototype.types = function (this: State, types_?: string | string[]) {
  let types = types_

  // support flattened arguments
  if (types && !Array.isArray(types)) {
    types = new Array<string>(arguments.length)
    for (let i = 0; i < types.length; i++) {
      types[i] = arguments[i] as string
    }
  }

  // no types, return all requested types
  if (!types || types.length === 0) {
    return this.negotiator.mediaTypes()
  }

  // no accept header, return first given type
  if (!this.headers.accept) {
    return types[0]
  }

  const mimes = (types as string[]).map(extToMime)
  const accepts = this.negotiator.mediaTypes(mimes.filter(validMime))
  const first = accepts[0]

  return first ? types[mimes.indexOf(first)] : false
} as Accepts.Accepts['types']

/**
 * Return accepted encodings or best fit based on `encodings`.
 *
 * Given `Accept-Encoding: gzip, deflate`
 * an array sorted by quality is returned:
 *
 *     ['gzip', 'deflate']
 *
 * @param {String|Array} encodings...
 * @return {String|Array}
 * @public
 */

Accepts.prototype.encoding = Accepts.prototype.encodings = function (this: State, encodings_?: string | string[]) {
  let encodings = encodings_

  // support flattened arguments
  if (encodings && !Array.isArray(encodings)) {
    encodings = new Array<string>(arguments.length)
    for (let i = 0; i < encodings.length; i++) {
      encodings[i] = arguments[i] as string
    }
  }

  // no encodings, return all requested encodings
  if (!encodings || encodings.length === 0) {
    return this.negotiator.encodings()
  }

  return this.negotiator.encodings(encodings as string[])[0] || false
} as Accepts.Accepts['encodings']

/**
 * Return accepted charsets or best fit based on `charsets`.
 *
 * Given `Accept-Charset: utf-8, iso-8859-1;q=0.2, utf-7;q=0.5`
 * an array sorted by quality is returned:
 *
 *     ['utf-8', 'utf-7', 'iso-8859-1']
 *
 * @param {String|Array} charsets...
 * @return {String|Array}
 * @public
 */

Accepts.prototype.charset = Accepts.prototype.charsets = function (this: State, charsets_?: string | string[]) {
  let charsets = charsets_

  // support flattened arguments
  if (charsets && !Array.isArray(charsets)) {
    charsets = new Array<string>(arguments.length)
    for (let i = 0; i < charsets.length; i++) {
      charsets[i] = arguments[i] as string
    }
  }

  // no charsets, return all requested charsets
  if (!charsets || charsets.length === 0) {
    return this.negotiator.charsets()
  }

  return this.negotiator.charsets(charsets as string[])[0] || false
} as Accepts.Accepts['charsets']

/**
 * Return accepted languages or best fit based on `langs`.
 *
 * Given `Accept-Language: en;q=0.8, es, pt`
 * an array sorted by quality is returned:
 *
 *     ['es', 'pt', 'en']
 *
 * @param {String|Array} langs...
 * @return {Array|String}
 * @public
 */

Accepts.prototype.lang =
  Accepts.prototype.langs =
  Accepts.prototype.language =
  Accepts.prototype.languages =
    function (this: State, languages_?: string | string[]) {
      let languages = languages_

      // support flattened arguments
      if (languages && !Array.isArray(languages)) {
        languages = new Array<string>(arguments.length)
        for (let i = 0; i < languages.length; i++) {
          languages[i] = arguments[i] as string
        }
      }

      // no languages, return all requested languages
      if (!languages || languages.length === 0) {
        return this.negotiator.languages()
      }

      return this.negotiator.languages(languages as string[])[0] || false
    } as Accepts.Accepts['languages']

/**
 * Convert extnames to mime.
 *
 * @param {String} type
 * @return {String}
 * @private
 */

function extToMime(type: string): string | false {
  return type.indexOf('/') === -1 ? mime.lookup(type) : type
}

/**
 * Check if mime is valid.
 *
 * @param {String} type
 * @return {Boolean}
 * @private
 */

function validMime(type: string | false): type is string {
  return typeof type === 'string'
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted). `Accepts` has the method overloads of
 * `@types/accepts` 1.3 (DefinitelyTyped, MIT): with no arguments a method
 * returns everything the client accepts, best first; with a list it returns
 * the best accepted entry, or `false` when none is accepted.
 * @public
 */

declare namespace Accepts {
  /** What `accepts` reads from a request: its headers. */
  export interface Request {
    headers: IncomingHttpHeaders
  }

  export interface Accepts {
    charset(): string[]
    charset(charsets: string[]): string | false
    charset(...charsets: string[]): string | false
    charsets(): string[]
    charsets(charsets: string[]): string | false
    charsets(...charsets: string[]): string | false
    encoding(): string[]
    encoding(encodings: string[]): string | false
    encoding(...encodings: string[]): string | false
    encodings(): string[]
    encodings(encodings: string[]): string | false
    encodings(...encodings: string[]): string | false
    language(): string[]
    language(languages: string[]): string | false
    language(...languages: string[]): string | false
    languages(): string[]
    languages(languages: string[]): string | false
    languages(...languages: string[]): string | false
    lang(): string[]
    lang(languages: string[]): string | false
    lang(...languages: string[]): string | false
    langs(): string[]
    langs(languages: string[]): string | false
    langs(...languages: string[]): string | false
    type(types: string[]): string[] | string | false
    type(...types: string[]): string[] | string | false
    types(types: string[]): string[] | string | false
    types(...types: string[]): string[] | string | false
  }

  /** `accepts` itself, which works with or without `new`. */
  export interface Constructor {
    new (req: Request): Accepts
    (req: Request): Accepts
    prototype: Accepts
  }
}
