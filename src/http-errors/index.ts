/*!
 * http-errors
 * Copyright(c) 2014 Jonathan Ong
 * Copyright(c) 2016 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 *
 * 2.0.1 required `inherits` and `setprototypeof`, which in Node.js are
 * `util.inherits` and `Object.setPrototypeOf` themselves, so those are used
 * directly; toIdentifier() is ported from `toidentifier` below.
 * @private
 */

const deprecate = (require('../utils') as typeof import('../utils')).deprecate
const setPrototypeOf = Object.setPrototypeOf
const STATUS_CODES = (require('node:http') as typeof import('node:http')).STATUS_CODES
const inherits = (require('node:util') as typeof import('node:util')).inherits

/**
 * Express 6.x: the status codes and messages come from Node's
 * `http.STATUS_CODES`, as Express's own do, instead of the `statuses`
 * package. On Node.js 24 the two tables have the same 63 codes and
 * messages, so the constructors, their names and the default messages are
 * 2.0.1's.
 * @private
 */

const statuses = {
  codes: Object.keys(STATUS_CODES).map(Number),
  message: STATUS_CODES as { [code: number]: string | undefined }
}

/**
 * An error as this module reads and writes it: any Error, plus the fields
 * it sets (and any others copied from a properties object).
 * @private
 */
interface ErrorFields extends Error {
  status?: unknown
  statusCode?: unknown
  expose?: unknown
  [key: string]: unknown
}

/**
 * A status code constructor, as createError() calls it.
 * @private
 */
interface CodeErrorConstructor {
  new (message?: unknown): ErrorFields
}

/**
 * Module exports.
 *
 * module.exports is createError itself, so the properties are set on
 * createError (typed, where module.exports is not) in 2.0.1's order.
 * `export =` compiles to `module.exports = createError` alone. A file
 * with an ES `export` (even of types only) would also get tsc's
 * `__esModule` marker, which `import` then lists as a name; 2.0.1 has
 * none.
 * @public
 */

createError.HttpError = createHttpErrorConstructor()
createError.isHttpError = createIsHttpErrorFunction(createError.HttpError)

// Populate exports for all constructors
populateConstructorExports(createError, statuses.codes, createError.HttpError)

// For Node's `import`, which takes the names it lists from the text of
// index.js (cjs-module-lexer): it finds `HttpError` and `isHttpError` here,
// as in 2.0.1. At run time these write to the original exports object,
// which the `module.exports = createError` that `export =` compiles to (at
// the end of index.js) replaces. test/property.js checks the names.
module.exports.HttpError = createError.HttpError
module.exports.isHttpError = createError.isHttpError

export = createError

/**
 * createError's own properties, read at each call by status code: the
 * constructors populateConstructorExports() added (or whatever replaced them).
 * @private
 */

const constructors = createError as unknown as { [code: number]: CodeErrorConstructor | undefined }

/**
 * Get the code class of a status code.
 * @private
 */

function codeClass(status: number): number {
  return Number(String(status).charAt(0) + '00')
}

/**
 * Create a new HTTP Error.
 *
 * @returns {Error}
 * @public
 */

function createError(...args: unknown[]): ErrorFields {
  // so much arity going on ~_~
  let err: ErrorFields | undefined
  let msg: string | undefined
  let status: unknown = 500
  let props: { [key: string]: unknown } | null = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    const type = typeof arg
    if (type === 'object' && arg instanceof Error) {
      err = arg as ErrorFields
      status = err.status || err.statusCode || status
    } else if (type === 'number' && i === 0) {
      status = arg
    } else if (type === 'string') {
      msg = arg as string
    } else if (type === 'object') {
      // a plain object, or null (which copies nothing)
      props = arg as { [key: string]: unknown } | null
    } else {
      throw new TypeError('argument #' + (i + 1) + ' unsupported type ' + type)
    }
  }

  if (typeof status === 'number' && (status < 400 || status >= 600)) {
    deprecate('EXPRESS_DEP_HTTP_ERRORS_STATUS', 'non-error status code; use only 4xx or 5xx status codes')
  }

  // 2.0.1 sets `status = 500` here; a new const, so that TypeScript knows
  // the code is a number from here on
  const code: number =
    typeof status !== 'number' || (!statuses.message[status] && (status < 400 || status >= 600)) ? 500 : status

  // constructor
  const HttpError = constructors[code] || constructors[codeClass(code)]

  if (!err) {
    // create error
    err = HttpError ? new HttpError(msg) : (new Error(msg || statuses.message[code]) as ErrorFields)
    Error.captureStackTrace(err, createError)
  }

  if (!HttpError || !(err instanceof HttpError) || err.status !== code) {
    // add properties to generic error
    err.expose = code < 500
    err.status = err.statusCode = code
  }

  for (const key in props) {
    if (key !== 'status' && key !== 'statusCode') {
      err[key] = props[key]
    }
  }

  return err
}

/**
 * Create HTTP error abstract base class.
 * @private
 */

function createHttpErrorConstructor(): typeof HttpError {
  function HttpError(): never {
    throw new TypeError('cannot construct abstract class')
  }

  inherits(HttpError, Error)

  return HttpError
}

/**
 * Create a constructor for a client error.
 * @private
 */

function createClientErrorConstructor(HttpError: Function, name: string, code: number): CodeErrorConstructor {
  const className = toClassName(name)

  function ClientError(message?: unknown): ErrorFields {
    // create the error object
    const msg = message != null ? message : statuses.message[code]
    // a message that isn't a string is passed on as it is, as 2.0.1 does
    const err = new Error(msg as string | undefined) as ErrorFields

    // capture a stack trace to the construction point
    Error.captureStackTrace(err, ClientError)

    // adjust the [[Prototype]]
    setPrototypeOf(err, ClientError.prototype)

    // redefine the error message
    Object.defineProperty(err, 'message', {
      enumerable: true,
      configurable: true,
      value: msg,
      writable: true
    })

    // redefine the error name
    Object.defineProperty(err, 'name', {
      enumerable: false,
      configurable: true,
      value: className,
      writable: true
    })

    return err
  }

  inherits(ClientError, HttpError)
  nameFunc(ClientError, className)

  const prototype = ClientError.prototype as ErrorFields
  prototype.status = code
  prototype.statusCode = code
  prototype.expose = true

  return ClientError as unknown as CodeErrorConstructor
}

/**
 * Create function to test is a value is a HttpError.
 * @private
 */

function createIsHttpErrorFunction(HttpError: Function): (val: unknown) => boolean {
  return function isHttpError(val: unknown): boolean {
    if (!val || typeof val !== 'object') {
      return false
    }

    if (val instanceof HttpError) {
      return true
    }

    return (
      val instanceof Error &&
      typeof (val as ErrorFields).expose === 'boolean' &&
      typeof (val as ErrorFields).statusCode === 'number' &&
      (val as ErrorFields).status === (val as ErrorFields).statusCode
    )
  }
}

/**
 * Create a constructor for a server error.
 * @private
 */

function createServerErrorConstructor(HttpError: Function, name: string, code: number): CodeErrorConstructor {
  const className = toClassName(name)

  function ServerError(message?: unknown): ErrorFields {
    // create the error object
    const msg = message != null ? message : statuses.message[code]
    // a message that isn't a string is passed on as it is, as 2.0.1 does
    const err = new Error(msg as string | undefined) as ErrorFields

    // capture a stack trace to the construction point
    Error.captureStackTrace(err, ServerError)

    // adjust the [[Prototype]]
    setPrototypeOf(err, ServerError.prototype)

    // redefine the error message
    Object.defineProperty(err, 'message', {
      enumerable: true,
      configurable: true,
      value: msg,
      writable: true
    })

    // redefine the error name
    Object.defineProperty(err, 'name', {
      enumerable: false,
      configurable: true,
      value: className,
      writable: true
    })

    return err
  }

  inherits(ServerError, HttpError)
  nameFunc(ServerError, className)

  const prototype = ServerError.prototype as ErrorFields
  prototype.status = code
  prototype.statusCode = code
  prototype.expose = false

  return ServerError as unknown as CodeErrorConstructor
}

/**
 * Set the name of a function.
 *
 * 2.0.1 does this only if the function's own `name` is configurable, for
 * old engines where it isn't. From ES2015 on, and so on every Node.js this
 * fork runs on, it always is, so the check is gone; the descriptor is
 * redefined with only its value changed, as 2.0.1 does.
 * @private
 */

function nameFunc(func: Function, name: string): void {
  const desc = Object.getOwnPropertyDescriptor(func, 'name') as PropertyDescriptor

  desc.value = name
  Object.defineProperty(func, 'name', desc)
}

/**
 * Populate the exports object with constructors for every error class.
 * @private
 */

function populateConstructorExports(exports: object, codes: number[], HttpError: Function): void {
  const table = exports as { [key: string]: unknown }

  codes.forEach(function forEachCode(code) {
    let CodeError: CodeErrorConstructor | undefined
    // every code in statuses.codes has a message
    const name = toIdentifier(statuses.message[code] as string)

    switch (codeClass(code)) {
      case 400:
        CodeError = createClientErrorConstructor(HttpError, name, code)
        break
      case 500:
        CodeError = createServerErrorConstructor(HttpError, name, code)
        break
    }

    if (CodeError) {
      // export the constructor
      table[code] = CodeError
      table[name] = CodeError
    }
  })
}

/**
 * Convert a string of words to a JavaScript identifier: each word's first
 * character upper-cased, the words joined, and every character that isn't
 * a letter, digit, space or underscore removed.
 *
 * Ported from toidentifier 1.0.1 (https://github.com/component/toidentifier),
 * Copyright(c) 2016 Douglas Christopher Wilson, MIT Licensed.
 *
 * @param {string} str
 * @returns {string}
 * @private
 */

function toIdentifier(str: string): string {
  return str
    .split(' ')
    .map(function (token) {
      return token.slice(0, 1).toUpperCase() + token.slice(1)
    })
    .join('')
    .replace(/[^ _0-9a-z]/gi, '')
}

/**
 * Get a class name from a name identifier.
 *
 * @param {string} name
 * @returns {string}
 * @private
 */

function toClassName(name: string): string {
  return name.slice(-5) === 'Error' ? name : name + 'Error'
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace createError {
  // the value `createError.HttpError` (the interface below shares its
  // name, which hides the property's type from the assignment above)
  export let HttpError: ReturnType<typeof createHttpErrorConstructor>

  /** An error made or extended by `createError`, or made by a constructor such as `createError.NotFound`. */
  export interface HttpError<N extends number = number> extends Error {
    status: N
    statusCode: N
    expose: boolean
    headers?: { [key: string]: string } | undefined
    [key: string]: unknown
  }

  /** What `createError` takes after the status: a message, an error to extend, or properties to copy. */
  export type UnknownError = Error | string | { [key: string]: unknown }

  /** A constructor such as `createError.NotFound`, called with or without `new`. */
  export interface HttpErrorConstructor<N extends number = number> {
    (msg?: string): HttpError<N>
    new (msg?: string): HttpError<N>
  }

  /** The `createError` function. */
  export interface CreateHttpError {
    <N extends number = number>(arg: N, ...rest: UnknownError[]): HttpError<N>
    (...rest: UnknownError[]): HttpError
  }

  /** `createError.isHttpError`. */
  export type IsHttpError = (error: unknown) => error is HttpError

  /** The name of each constructor, and its status code. */
  interface Codes {
    BadRequest: 400
    Unauthorized: 401
    PaymentRequired: 402
    Forbidden: 403
    NotFound: 404
    MethodNotAllowed: 405
    NotAcceptable: 406
    ProxyAuthenticationRequired: 407
    RequestTimeout: 408
    Conflict: 409
    Gone: 410
    LengthRequired: 411
    PreconditionFailed: 412
    PayloadTooLarge: 413
    URITooLong: 414
    UnsupportedMediaType: 415
    RangeNotSatisfiable: 416
    ExpectationFailed: 417
    ImATeapot: 418
    MisdirectedRequest: 421
    UnprocessableEntity: 422
    Locked: 423
    FailedDependency: 424
    TooEarly: 425
    UpgradeRequired: 426
    PreconditionRequired: 428
    TooManyRequests: 429
    RequestHeaderFieldsTooLarge: 431
    UnavailableForLegalReasons: 451
    InternalServerError: 500
    NotImplemented: 501
    BadGateway: 502
    ServiceUnavailable: 503
    GatewayTimeout: 504
    HTTPVersionNotSupported: 505
    VariantAlsoNegotiates: 506
    InsufficientStorage: 507
    LoopDetected: 508
    BandwidthLimitExceeded: 509
    NotExtended: 510
    NetworkAuthenticationRequired: 511
  }

  /** `createError.HttpError`, and each constructor by name and by status code. */
  export type NamedConstructors = { HttpError: HttpErrorConstructor } & {
    [K in keyof Codes]: HttpErrorConstructor<Codes[K]>
  } & { [K in keyof Codes as `${Codes[K]}`]: HttpErrorConstructor<Codes[K]> }

  /** The type of what this module exports. */
  export type CreateHttpErrorModule = CreateHttpError & NamedConstructors & { isHttpError: IsHttpError }
}
