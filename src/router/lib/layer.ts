/*!
 * router
 * Copyright(c) 2013 Roman Shtylman
 * Copyright(c) 2014-2022 Douglas Christopher Wilson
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

const isPromise = require('is-promise') as typeof import('is-promise').default
const pathRegexp = require('../../path-to-regexp') as typeof import('../../path-to-regexp')
const debug = (require('debug') as typeof import('debug'))('router:layer')
const deprecate = (require('depd') as typeof import('depd'))('router')
const { withCode } = require('../../error-code') as typeof import('../../error-code')
const symbols = require('./symbols') as typeof import('./symbols')
const pathIndex = require('./path-index') as typeof import('./path-index')
const { layerMethods } = require('./stack-watch') as typeof import('./stack-watch')
const { handoff, publishEnd, recordThrown, requestChannel, traceAsyncEnd, wrapNext } =
  require('./tracing') as typeof import('./tracing')
const matchedRoute: typeof symbols.matchedRoute = symbols.matchedRoute

import type { MatchFunction, MatchOptions, ParamData } from '../../path-to-regexp'
import type { Request } from '../../request'
import type { ExpressResponse } from '../../response'
import type { Route } from './route'
import type { MatchedRequest } from './symbols'
import type { TraceContext } from './tracing'

/** Call it to pass control on, or with an error (or `'route'`, `'router'`) to skip ahead. */
export type NextFunction = (err?: unknown) => void
export type Params = ParamData
export type PathParams = string | RegExp | Array<string | RegExp>

/**
 * The request: the Express request, which declares what the router reads and
 * sets on it (`url`, `baseUrl`, `originalUrl`, `params`, `route`, `next`).
 */
export type RouterRequest = Request

/** The response, which the router writes to only for the automatic OPTIONS response. */
export type RouterResponse = ExpressResponse

export type RequestHandler = (req: RouterRequest, res: RouterResponse, next: NextFunction) => unknown
/** Told apart from a request handler by taking four arguments. */
export type ErrorRequestHandler = (err: unknown, req: RouterRequest, res: RouterResponse, next: NextFunction) => unknown
export type LayerHandler = RequestHandler | ErrorRequestHandler

export interface LayerOptions {
  sensitive?: boolean | undefined
  strict?: boolean | undefined
  end?: boolean | undefined
}

export interface Layer {
  handle: LayerHandler
  keys: string[]
  name: string
  params: Params | undefined
  path: string | undefined
  slash: boolean
  matchers: Array<MatchFunction<Params>>
  paramless: boolean[] // per matcher: it can match with no params only
  paramNames: Array<string[] | null | undefined> // per matcher: see the constructor
  rawPath: string | RegExp | Array<string | RegExp> // the path it was registered with, arrays flattened
  rawMatchers: Array<MatchFunction<Params>> // one per rawPath entry
  checked: { handle: LayerHandler | undefined } // the handler handleRequest found to take at most 3 arguments
  method?: string | undefined // set by the route
  route?: Route | undefined // set by the router
  errorOnly: boolean // registered with error(): an error handler whatever its length (false on the prototype)
  handleError(error: unknown, req: RouterRequest, res: RouterResponse, next: NextFunction): void
  handleRequest(req: RouterRequest, res: RouterResponse, next: NextFunction): void
  traceError(error: unknown, req: RouterRequest, res: RouterResponse, next: NextFunction): void
  traceRequest(req: RouterRequest, res: RouterResponse, next: NextFunction): void
  match(path: string | null | undefined): boolean
}

export interface LayerConstructor {
  new (path: PathParams, options: LayerOptions | undefined, fn: LayerHandler): Layer
  (path: PathParams, options: LayerOptions | undefined, fn: LayerHandler): Layer
  prototype: Layer
}

/**
 * Module variables.
 * @private
 */

const TRAILING_SLASH_REGEXP = /\/+$/
const MATCHING_GROUP_REGEXP = /\((?:\?<(.*?)>)?(?!\?)/g

/**
 * Expose `Layer`.
 */

module.exports = Layer

function Layer(this: Layer, path: PathParams, options: LayerOptions | undefined, fn: LayerHandler): Layer | void {
  if (!(this instanceof Layer)) {
    return new (Layer as LayerConstructor)(path, options, fn)
  }

  debug('new %o', path)
  const opts = options || {}

  this.handle = fn
  this.keys = []
  this.name = fn.name || '<anonymous>'
  this.params = undefined
  this.path = undefined
  this.slash = path === '/' && opts.end === false
  this.checked = { handle: undefined }

  function matcher(_path: string | RegExp): MatchFunction<Params> {
    if (_path instanceof RegExp) {
      const keys: Array<{ name: string | number; offset: number }> = []
      let name = 0
      let m: RegExpExecArray | null
      // eslint-disable-next-line no-cond-assign
      while ((m = MATCHING_GROUP_REGEXP.exec(_path.source))) {
        keys.push({
          name: m[1] || name++,
          offset: m.index
        })
      }

      // A RegExp with the g or y flag keeps state in lastIndex between calls,
      // so the next request would be matched from where the last match ended
      // and fail: a guard like app.use(/^\/admin/g, auth) was skipped on every
      // other request. Not in upstream (router 2.2.0): start every match at 0,
      // as on the first request, which keeps each flag's meaning (y stays
      // anchored at the start).
      const stateful = _path.global || _path.sticky

      return function regexpMatcher(p) {
        if (stateful) _path.lastIndex = 0
        const match = _path.exec(p)
        if (!match) {
          return false
        }

        const params: Params = {}
        for (let i = 1; i < match.length; i++) {
          const key = keys[i - 1] as { name: string | number }
          const prop = key.name
          const val = decodeParam(match[i])

          if (val !== undefined) {
            params[prop] = val
          }
        }

        return {
          params,
          path: match[0]
        }
      }
    }

    const text = opts.strict ? _path : loosen(_path)
    const match = pathRegexp.match(text, {
      sensitive: opts.sensitive,
      end: opts.end,
      trailing: !opts.strict,
      decode: decodeParam
    } as MatchOptions)
    const fn = typeof text === 'string' ? textMatcher(text, opts.end !== false, match) : match

    // Not in router 2.2.0: what the path requires, for the router's index
    // (path-index.ts). path-to-regexp's defaults: end true, sensitive false.
    if (typeof text === 'string') pathIndex.describe(fn, text, opts.end !== false, Boolean(opts.sensitive))
    return fn
  }
  this.matchers = Array.isArray(path) ? path.map(matcher) : [matcher(path)]

  // Not in router 2.2.0: whether each matcher's pattern has params, so
  // match() can skip Object.keys() where it would return []. In
  // path-to-regexp's syntax a param starts with `:` or `*`, so a string with
  // neither has none. One with only an escaped `\:` counts as having some,
  // which costs just the Object.keys() call. Read from the string, so
  // registering a route doesn't parse its path. A path that isn't a string
  // (a RegExp, a nested array) may have them.
  this.paramless = (Array.isArray(path) ? path : [path]).map(function (p) {
    return typeof p === 'string' && !/[:*]/.test(p)
  })

  // Not in router 2.2.0: the names of each matcher's params, for match() to
  // set as `keys`. Without an optional part, which path-to-regexp writes in
  // braces, a path has the same params every time it matches: null until its
  // first match lists them. A path that may have one, and one that isn't a
  // string, is undefined: match() lists its params every time. Each match gets
  // its own copy, as Object.keys() gave it.
  this.paramNames = (Array.isArray(path) ? path : [path]).map(function (p) {
    return typeof p === 'string' && !p.includes('{') ? null : undefined
  })

  // Not in router 2.2.0: the path as registered, which req.originalRoute
  // reads. rawPath is router 2.3.0's (pillarjs/router#174), with its comment:
  // flat unnests nested path arrays and snapshots the caller's array.
  // rawMatchers has one matcher per rawPath entry, so the entry that matched
  // can be told apart; it's the same array as matchers unless the path nests
  // arrays (2.3.0 builds matchers from rawPath, so they are always the same).
  this.rawPath = Array.isArray(path) ? (path.flat(Infinity) as Array<string | RegExp>) : path
  this.rawMatchers =
    Array.isArray(path) && path.some(Array.isArray)
      ? (this.rawPath as Array<string | RegExp>).map(matcher)
      : this.matchers
}

/**
 * The prototype, typed (a function declaration's `prototype` is untyped).
 * @private
 */

const proto = Layer.prototype as Layer

// Not in upstream (router 2.2.0, 2.3.0): router.error() (and app.error())
// set it on their layers, which then handle errors only, whatever their
// handler's length. Other layers read this default.
proto.errorOnly = false

/**
 * Handle the error for the layer.
 *
 * @param {Error} error
 * @param {Request} req
 * @param {Response} res
 * @param {function} next
 * @api private
 */

proto.handleError = function handleError(error, req, res, next) {
  // Not in router 2.2.0: see traceError
  if (handoff.toTrace === this) {
    handoff.toTrace = undefined
    return this.traceError(error, req, res, next)
  }

  const fn = this.handle as ErrorRequestHandler

  if (fn.length !== 4 && !this.errorOnly) {
    // not a standard error handler
    return next(error)
  }

  try {
    // invoke function
    const ret = fn(error, req, res, next)

    // wait for returned promise
    if (isPromise(ret)) {
      if (!(ret instanceof Promise)) {
        deprecate('handlers that are Promise-like are deprecated, use a native Promise instead')
      }

      passRejection(ret, next)
    }
  } catch (err) {
    next(err)
  }
}

/**
 * Handle the request for the layer.
 *
 * @param {Request} req
 * @param {Response} res
 * @param {function} next
 * @api private
 */

proto.handleRequest = function handleRequest(req, res, next) {
  // Not in router 2.2.0: see traceRequest
  if (handoff.toTrace === this) {
    handoff.toTrace = undefined
    return this.traceRequest(req, res, next)
  }

  const fn = this.handle as RequestHandler

  // Not in router 2.2.0, which reads the handler's length every time: V8 keeps
  // a function's length behind an accessor in C++, which optimized code calls
  // for each read. So a handler is asked once, and again when a tool has put
  // another one in its place. The answer is in an object of its own, as the
  // layer may be frozen, or be an object that the constructor didn't make.
  const checked = this.checked as Layer['checked'] | undefined
  if (checked === undefined || checked.handle !== fn) {
    if (fn.length > 3) {
      // not a standard request handler
      return next()
    }
    if (checked !== undefined) checked.handle = fn
  }

  if (this.errorOnly) {
    return next()
  }

  try {
    // invoke function
    const ret = fn(req, res, next)

    // wait for returned promise
    if (isPromise(ret)) {
      if (!(ret instanceof Promise)) {
        deprecate('handlers that are Promise-like are deprecated, use a native Promise instead')
      }

      passRejection(ret, next)
    }
  } catch (err) {
    next(err)
  }
}

handoff.handleRequest = proto.handleRequest

/**
 * Pass a returned promise's rejection to `next`, with router 2.2.0's
 * `then(null, ...)` and error. Not in router 2.2.0, which wrote this inside
 * `handleError` and `handleRequest`: there the callback's closure over `next`
 * made V8 allocate a context on every call, and took `handleRequest` past
 * V8's inlining limit (460 bytes of bytecode, at 521).
 * @private
 */

function passRejection(ret: PromiseLike<unknown>, next: (err?: unknown) => void): void {
  ret.then(null, function (error: unknown) {
    next(error || withCode(new Error('Rejected promise'), 'EXPRESS_ERR_REJECTED_PROMISE'))
  })
}

/**
 * Not in router 2.2.0: handleError and handleRequest traced through router
 * 2.3.0's request TracingChannel (lib/tracing). When the channel has
 * subscribers, which the router and the route check once as they start on a
 * request, they set `handoff.toTrace` before they call handleError or
 * handleRequest, which then go on here. Router 2.3.0 checks for subscribers
 * before every handler instead. The call always goes through those two methods,
 * as in 2.3.0, because monitoring tools (Sentry, Datadog) wrap them. A route's
 * own layer only calls route.dispatch, which traces the route's handlers one
 * by one, so the router never has it traced.
 *
 * @api private
 */

proto.traceError = function traceError(error, req, res, next) {
  const fn = this.handle as ErrorRequestHandler

  if (fn.length !== 4 && !this.errorOnly) {
    // not a standard error handler
    return next(error)
  }

  invokeWithTrace(
    function invokeErrorHandler(wrappedNext) {
      return fn(error, req, res, wrappedNext)
    },
    {
      req,
      res,
      incomingError: error,
      layer: this,
      handler: fn,
      route: (req as RouterRequest & MatchedRequest)[matchedRoute],
      errorHandler: true
    },
    next
  )
}

proto.traceRequest = function traceRequest(req, res, next) {
  const fn = this.handle as RequestHandler

  if (fn.length > 3 || this.errorOnly) {
    // not a standard request handler
    return next()
  }

  invokeWithTrace(
    function invokeHandler(wrappedNext) {
      return fn(req, res, wrappedNext)
    },
    {
      req,
      res,
      layer: this,
      handler: fn,
      route: (req as RouterRequest & MatchedRequest)[matchedRoute]
    },
    next
  )
}

/**
 * Invoke a handler wrapped in the request TracingChannel. Only called when the
 * channel has subscribers, so ctx is always present. Router 2.3.0's, with the
 * promise check written out as in the untraced path above (2.3.0 moved it to
 * a `handlePromise` helper that both paths share).
 * @private
 */

function invokeWithTrace(exec: (next: NextFunction) => unknown, ctx: TraceContext, next: NextFunction): void {
  const wrappedNext = wrapNext(ctx, next)
  let settled = false

  // runStores fires `start` and sets the async context. Synchronous layers
  // emit only start/end. All outcomes flow through wrappedNext to keep signal
  // filtering and dedup in one place.
  requestChannel.start.runStores(ctx, function () {
    let out: PromiseLike<unknown> | undefined
    try {
      const ret = exec(wrappedNext)
      if (isPromise(ret)) {
        if (!(ret instanceof Promise)) {
          deprecate('handlers that are Promise-like are deprecated, use a native Promise instead')
        }
        out = ret
      } else {
        // Same as tracePromise, a promise only gets its result once it resolves
        ctx.result = ret
      }
    } catch (err) {
      // A sync throw is forwarded verbatim, so a falsy value keeps routing
      // exactly as the untraced path does.
      wrappedNext(err)
      recordThrown(ctx, err, true)
      publishEnd(ctx, false)
      return
    }

    publishEnd(ctx, out !== undefined)
    if (out === undefined) return

    try {
      out.then(
        function (value) {
          // Same as tracePromise, only the first outcome settles the trace
          if (settled) return
          settled = true
          ctx.result = value
          traceAsyncEnd(ctx)
        },
        function (err: unknown) {
          // A rejected promise is an error even when the reason is falsy;
          // normalize it to the error the router forwards to next().
          rejected(err || withCode(new Error('Rejected promise'), 'EXPRESS_ERR_REJECTED_PROMISE'))
        }
      )
    } catch (err) {
      // Same as tracePromise, a `then` that throws is a rejection, forwarded
      // verbatim as the untraced path does
      rejected(err)
    }
  })

  function rejected(err: unknown) {
    // Routing still gets every outcome, as the untraced path does
    wrappedNext(err)
    if (settled) return
    settled = true
    recordThrown(ctx, err, false)
    traceAsyncEnd(ctx)
  }
}

/**
 * Check if this route matches `path`, if so
 * populate `.params`.
 *
 * @param {String} path
 * @return {Boolean}
 * @api private
 */

proto.match = function match(path) {
  let match: ReturnType<MatchFunction<Params>> | undefined
  let i = 0

  if (path != null) {
    // fast path non-ending match for / (any path matches)
    if (this.slash) {
      this.params = {}
      this.path = ''
      return true
    }

    while (!match && i < this.matchers.length) {
      // match the path
      match = (this.matchers[i] as MatchFunction<Params>)(path)
      i++
    }

    // a path with no params can only match with none (not in router 2.2.0,
    // which reads them with Object.keys(), slow on their null prototype)
    if (match && this.paramless[i - 1]) {
      this.params = match.params
      this.path = match.path
      this.keys = []
      return true
    }
  }

  if (!match) {
    this.params = undefined
    this.path = undefined
    return false
  }

  // store values
  this.params = match.params
  this.path = match.path
  const names = this.paramNames[i - 1]
  // most paths with params have one: writing the copy out runs less code than
  // slice()
  this.keys = names ? (names.length === 1 ? [names[0] as string] : names.slice()) : Object.keys(match.params)
  if (names === null) this.paramNames[i - 1] = this.keys.slice()

  return true
}

// for lib/stack-watch.ts: these three are given a layer as `this`
Object.assign(layerMethods, { handleError: proto.handleError, handleRequest: proto.handleRequest, match: proto.match })

/**
 * Decode param value.
 *
 * @param {string} val
 * @return {string}
 * @private
 */

function decodeParam(val: string): string
function decodeParam(val: string | undefined): string | undefined
function decodeParam(val: string | undefined): string | undefined {
  if (typeof val !== 'string' || val.length === 0 || val.indexOf('%') === -1) {
    return val
  }

  try {
    return decodeURIComponent(val)
  } catch (err) {
    if (err instanceof URIError) {
      err.message = "Failed to decode param '" + val + "'"
      const httpError = err as URIError & { status: number; statusCode: number }
      httpError.status = httpError.statusCode = 400
      withCode(err, 'EXPRESS_ERR_PARAM_DECODE_FAILED')
    }

    throw err
  }
}

/** A path of plain ASCII text and parameters that are whole parts, such as "/users/:id/posts". */
const WHOLE_PARTS = /^(?:\/(?:[^\\/:*{}()[\]+?!\x80-\uffff]*|:[A-Za-z_$][\w$]*))+$/

/** The parameters in such a path. */
const PARAM = /:([A-Za-z_$][\w$]*)/

/**
 * Whether `path` has another text than `lower`, in lower case, at `at`. A letter
 * outside ASCII is never the same as one of `lower`, which is ASCII.
 *
 * @private
 */
function differs(path: string, lower: string, at: number): boolean {
  return path.slice(at, at + lower.length).toLowerCase() !== lower
}

/**
 * `match` for a path that comparing text can answer, without a regular
 * expression: one of plain text and parameters that are whole parts. A request
 * with the same text matches; on a mount path (`end` false), another part has to
 * follow. One with another text, or with more or fewer parts, doesn't. `match`
 * decides about the others: with the text in another case, a slash at the end, or
 * an encoded character in a parameter.
 * Not in router 2.2.0: running a regular expression takes more code than the
 * rest of the match, and each has code of its own, which a processor's
 * instruction cache doesn't hold from one request to the next.
 *
 * @private
 */
function textMatcher(text: string, end: boolean, match: MatchFunction<Params>): MatchFunction<Params> {
  if (!WHOLE_PARTS.test(text)) return match

  // [text, name, text, name, ... text]: split() keeps what a group matched
  const parts = text.split(PARAM)
  const start = parts[0] as string
  const lowerStart = start.toLowerCase()

  if (parts.length === 1) {
    if (end) {
      return function plainPathMatcher(path) {
        if (path === start) return { path, params: Object.create(null) as Params }
        if (typeof path !== 'string') return match(path)
        const more = path.length - start.length
        const near = more === 0 || (more === 1 && path.endsWith('/'))
        return near && !differs(path, lowerStart, 0) ? match(path) : false
      }
    }

    return function mountPathMatcher(path) {
      if (typeof path !== 'string') return match(path)
      // the text ends where a part does, which one character shows for most others
      if (path.length < start.length || (path.length > start.length && path.charCodeAt(start.length) !== 47) /* / */) {
        return false
      }
      if (path.length > start.length + 1 && path.startsWith(start)) {
        return { path: start, params: Object.create(null) as Params }
      }
      return differs(path, lowerStart, 0) ? false : match(path)
    }
  }

  // V8's shared copies of the names: see match() in path-to-regexp
  const names = parts.filter((_, i) => i % 2 === 1).map((name) => Object.keys({ [name]: true })[0] as string)
  /** What follows each parameter. */
  const texts = parts.filter((_, i) => i % 2 === 0).slice(1)
  const lowerTexts = texts.map((text) => text.toLowerCase())

  return function partsMatcher(path) {
    if (typeof path !== 'string') return match(path)
    // the text before the first parameter ends with a slash
    if (path.charCodeAt(start.length - 1) !== 47 /* / */) return false
    if (!path.startsWith(start)) return differs(path, lowerStart, 0) ? false : match(path)

    const params = Object.create(null) as Params
    let at = start.length

    for (let i = 0; i < names.length; i++) {
      const slash = path.indexOf('/', at)
      const to = slash === -1 ? path.length : slash
      if (to === at) return false

      const text = texts[i] as string
      if (text !== '' && !path.startsWith(text, to)) {
        return differs(path, lowerTexts[i] as string, to) ? false : match(path)
      }

      params[names[i] as string] = path.slice(at, to)
      at = to + text.length
    }

    if (path.length > at) {
      // one slash more, which `match` decides about, or another part
      if (path.length === at + 1 || (!end && !path.startsWith('/', at))) return match(path)
      if (end) return false
    }

    if (path.indexOf('%') !== -1) return match(path)
    return { path: end ? path : path.slice(0, at), params }
  }
}

/**
 * Loosens the given path for path-to-regexp matching.
 */
function loosen(path: string): string
function loosen(path: string | RegExp): string | RegExp
function loosen(path: PathParams): PathParams {
  if (path instanceof RegExp || path === '/') {
    return path
  }

  if (Array.isArray(path)) {
    return path.map(function (p) {
      return loosen(p)
    })
  }

  const str = String(path)
  const loose = str.replace(TRAILING_SLASH_REGEXP, '')

  // Preserve paths that consist entirely of slashes (e.g. '//')
  // to prevent them from being reduced to an empty string,
  // which would incorrectly match all paths.
  return loose || str
}
