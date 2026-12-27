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

const debug = (require('node:util') as typeof import('node:util')).debuglog('router:route')
const Layer = require('./layer') as LayerConstructor
const { helperMethods, methods } = require('./methods') as typeof import('./methods')
const { methodAdded } = require('./warnings') as typeof import('./warnings')
const { withCode } = require('../../error-code') as typeof import('../../error-code')
const { requestChannel } = require('./tracing') as typeof import('./tracing')

import type {
  Layer as LayerInstance,
  LayerConstructor,
  LayerHandler,
  NextFunction,
  PathParams,
  RouterRequest,
  RouterResponse
} from './layer'

/** The HTTP methods, in lower case, as Node lists them. */
export type HttpMethod =
  | 'acl'
  | 'bind'
  | 'checkout'
  | 'connect'
  | 'copy'
  | 'delete'
  | 'get'
  | 'head'
  | 'link'
  | 'lock'
  | 'm-search'
  | 'merge'
  | 'mkactivity'
  | 'mkcalendar'
  | 'mkcol'
  | 'move'
  | 'notify'
  | 'options'
  | 'patch'
  | 'post'
  | 'propfind'
  | 'proppatch'
  | 'purge'
  | 'put'
  | 'query'
  | 'rebind'
  | 'report'
  | 'search'
  | 'source'
  | 'subscribe'
  | 'trace'
  | 'unbind'
  | 'unlink'
  | 'unlock'
  | 'unsubscribe'

/** The methods with a helper of their own (./methods): `route.get()`, `router.post()`, `app.put()`, ... */
export type HelperMethod = 'get' | 'head' | 'post' | 'put' | 'delete' | 'options' | 'trace' | 'patch' | 'query'

/** One property per method with a helper, each of type `M`. */
export type HttpMethods<M> = { [method in HelperMethod]: M }

/** Handlers, or arrays of them nested to any depth. */
export type HandlerList = LayerHandler | HandlerList[]

/** `route.get(handlers...)` and the other methods: adds handlers, returns the route. */
export type RouteMethod = (...handlers: HandlerList[]) => Route

export interface Route extends HttpMethods<RouteMethod> {
  path: PathParams
  stack: LayerInstance[]
  methods: Record<string, boolean> // route handlers for various http methods
  _handlesMethod(method: string | undefined): boolean
  _methods(includeAll?: boolean): string[]
  dispatch(req: RouterRequest, res: RouterResponse, done: NextFunction): void
  all: RouteMethod
  /** Not in upstream: add handlers for any method Node supports, in any case (`'PROPFIND'`). */
  method(method: HttpMethod | Uppercase<HttpMethod>, ...handlers: HandlerList[]): Route
}

export interface RouteConstructor {
  new (path: PathParams): Route
  prototype: Route
}

/**
 * Module variables.
 * @private
 */

const slice = Array.prototype.slice
const flatten = Array.prototype.flat

/**
 * `method` in lower case. Not in router 2.2.0, which lower-cased it twice for
 * every matched route: Node's methods are looked up, any other is lower-cased.
 * @private
 */

const lowerCase = new Map<unknown, string>(methods.map((method) => [method.toUpperCase(), method]))

function lowerMethod<T>(method: T): string | T {
  return lowerCase.get(method) ?? (typeof method === 'string' ? method.toLowerCase() : method)
}

/**
 * Expose `Route`.
 */

module.exports = Route

/**
 * Initialize `Route` with the given `path`,
 *
 * @param {String} path
 * @api private
 */

function Route(this: Route, path: PathParams) {
  debug('new %O', path)
  this.path = path
  this.stack = []

  // route handlers for various http methods
  this.methods = Object.create(null)
}

/**
 * The prototype, typed (a function declaration's `prototype` is untyped).
 * @private
 */

const proto = Route.prototype as Route

/**
 * @private
 */

proto._handlesMethod = function _handlesMethod(method) {
  if (this.methods._all) {
    return true
  }

  // normalize name
  let name = lowerMethod(method)

  if (name === 'head' && !this.methods.head) {
    name = 'get'
  }

  return Boolean(this.methods[name as string])
}

/**
 * @param {boolean} [includeAll=false] include a wildcard for `.all()` handlers
 * @return {array} supported HTTP methods
 * @private
 */

// includeAll is router 2.3.0's (pillarjs/router#174), for listRoutes(). Without
// it this is router 2.2.0's: 2.3.0 leaves "_ALL" out. A default value, so the
// function's length stays 0.
proto._methods = function _methods(includeAll = false) {
  const methods = Object.keys(this.methods)

  // append automatic head
  if (this.methods.get && !this.methods.head) {
    methods.push('head')
  }

  for (let i = 0; i < methods.length; i++) {
    // make upper case
    methods[i] = includeAll && methods[i] === '_all' ? '*' : (methods[i] as string).toUpperCase()
  }

  return methods
}

/**
 * dispatch req, res into this route
 *
 * @private
 */

proto.dispatch = function dispatch(req, res, done) {
  let idx = 0
  const stack = this.stack
  let sync = 0

  if (stack.length === 0) {
    return done()
  }

  let method = lowerMethod(req.method)

  if (method === 'head' && !this.methods.head) {
    method = 'get'
  }

  req.route = this

  // Not in router 2.2.0 or 2.3.0: whether the tracing channel (./tracing) has
  // subscribers, checked once per dispatch, which picks each layer's traced
  // or untraced method
  const traced = requestChannel.hasSubscribers

  next()

  function next(err?: unknown): void | NodeJS.Immediate {
    // signal to exit route
    if (err && err === 'route') {
      return done()
    }

    // signal to exit router
    if (err && err === 'router') {
      return done(err)
    }

    // no more matching layers
    if (idx >= stack.length) {
      return done(err)
    }

    // max sync stack
    if (++sync > 100) {
      return setImmediate(next, err)
    }

    let layer!: LayerInstance
    let match: boolean | undefined

    // find next matching layer
    while (match !== true && idx < stack.length) {
      layer = stack[idx++] as LayerInstance
      match = !layer.method || layer.method === method
    }

    // no match
    if (match !== true) {
      return done(err)
    }

    if (err) {
      if (traced) layer.traceError(err, req, res, next)
      else layer.handleError(err, req, res, next)
    } else if (traced) {
      layer.traceRequest(req, res, next)
    } else {
      layer.handleRequest(req, res, next)
    }

    sync = 0
  }
}

/**
 * Add a handler for all HTTP verbs to this route.
 *
 * Behaves just like middleware and can respond or call `next`
 * to continue processing.
 *
 * You can use multiple `.all` call to add multiple handlers.
 *
 *   function check_something(req, res, next){
 *     next()
 *   }
 *
 *   function validate_user(req, res, next){
 *     next()
 *   }
 *
 *   route
 *   .all(validate_user)
 *   .all(check_something)
 *   .get(function(req, res, next){
 *     res.send('hello world')
 *   })
 *
 * @param {array|function} handler
 * @return {Route} for chaining
 * @api public
 */

proto.all = function all(handler) {
  const callbacks: unknown[] = flatten.call(slice.call(arguments), Infinity)

  if (callbacks.length === 0) {
    throw withCode(new TypeError('argument handler is required'), 'EXPRESS_ERR_HANDLER_REQUIRED')
  }

  for (let i = 0; i < callbacks.length; i++) {
    const fn = callbacks[i]

    if (typeof fn !== 'function') {
      throw withCode(new TypeError('argument handler must be a function'), 'EXPRESS_ERR_HANDLER_NOT_FUNCTION')
    }

    const layer = Layer('/', {}, fn as LayerHandler)
    layer.method = undefined

    this.methods._all = true
    this.stack.push(layer)
  }

  // Not in upstream (router 2.2.0, 2.3.0): the duplicate-route warning
  methodAdded(this, 'all')

  return this
}

/**
 * The handler adders made so far (handlerAdder, below), by method.
 * @private
 */

const adders = new Map<HttpMethod, (this: Route, ...handlers: HandlerList[]) => Route>()

helperMethods.forEach(function (method) {
  const helper = handlerAdder(method)

  // anonymous, as Express 5's helpers (test/fork-function-signatures.js); a
  // call as route[method]() still starts its stack at a frame with the name
  Object.defineProperty(helper, 'name', { value: '' })
  proto[method] = helper
})

/**
 * Not in upstream (router 2.2.0, 2.3.0; pillarjs/router#129): add handlers
 * for `method`, any method Node supports (http.METHODS), in any case. The
 * helpers cover the common ones; this covers the rest, such as
 * `route.method('PROPFIND', handler)`. Express 6.x (MIGRATING-6.md).
 *
 * @param {string} method
 * @param {...function} handlers
 * @return {Route} for chaining
 * @public
 */

proto.method = function method(name, ...handlers) {
  const lower = (typeof name === 'string' ? name.toLowerCase() : undefined) as HttpMethod

  if (!methods.includes(lower)) {
    throw withCode(
      new TypeError('argument method must be an HTTP method Node supports (http.METHODS): ' + String(name)),
      'EXPRESS_ERR_UNKNOWN_METHOD'
    )
  }

  return handlerAdder(lower).apply(this, handlers)
}

/**
 * The function that adds handlers for `method` (lower case), one per method:
 * the helper itself for a method that has one. It is named after the method,
 * so an error from it starts at a frame with the method's name, as in
 * Express 5, where each method had a helper.
 * @private
 */

function handlerAdder(method: HttpMethod): (this: Route, ...handlers: HandlerList[]) => Route {
  let adder = adders.get(method)

  if (adder === undefined) {
    adder = {
      // one declared parameter, as Express 5's helpers
      [method]: function (this: Route, _handler: HandlerList) {
        const callbacks: unknown[] = flatten.call(slice.call(arguments), Infinity)

        if (callbacks.length === 0) {
          throw withCode(new TypeError('argument handler is required'), 'EXPRESS_ERR_HANDLER_REQUIRED')
        }

        for (let i = 0; i < callbacks.length; i++) {
          const fn = callbacks[i]

          if (typeof fn !== 'function') {
            throw withCode(new TypeError('argument handler must be a function'), 'EXPRESS_ERR_HANDLER_NOT_FUNCTION')
          }

          debug('%s %s', method, this.path)

          const layer = Layer('/', {}, fn as LayerHandler)
          layer.method = method

          this.methods[method] = true
          this.stack.push(layer)
        }

        // Not in upstream (router 2.2.0, 2.3.0): the duplicate-route warning
        methodAdded(this, method)

        return this
      }
    }[method] as (this: Route, ...handlers: HandlerList[]) => Route
    adders.set(method, adder)
  }

  return adder
}
