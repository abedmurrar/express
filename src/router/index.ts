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

import { isPromise } from './lib/promise'
const Layer = require('./lib/layer') as LayerConstructor
const { Buffer } = require('node:buffer') as typeof import('node:buffer')
const parseUrl = require('../parseurl') as typeof import('../parseurl')
const Route = require('./lib/route') as RouteConstructor
const symbols = require('./lib/symbols') as typeof import('./lib/symbols')
const { checkPath, trackRoute } = require('./lib/warnings') as typeof import('./lib/warnings')
const { handoff, recordError, requestChannel, traceParam } = require('./lib/tracing') as typeof import('./lib/tracing')
const { matchedPattern } = require('./lib/original-route') as typeof import('./lib/original-route')
const routeList = require('./lib/list-routes') as typeof import('./lib/list-routes')
const { withCode } = require('../error-code') as typeof import('../error-code')
const pathIndex = require('./lib/path-index') as typeof import('./lib/path-index')
const { layersOf, methodReplaced, watchOf, watchStack } =
  require('./lib/stack-watch') as typeof import('./lib/stack-watch')
const mountMatch: typeof symbols.mountMatch = symbols.mountMatch
const routeMatch: typeof symbols.routeMatch = symbols.routeMatch
const matchedRoute: typeof symbols.matchedRoute = symbols.matchedRoute
const debug = (require('node:util') as typeof import('node:util')).debuglog('router')
// Node reads NODE_DEBUG once, when the process starts
const debugging = debug.enabled

import type {
  Layer as LayerInstance,
  LayerConstructor,
  LayerHandler,
  NextFunction,
  Params,
  PathParams,
  RouterRequest,
  RouterResponse
} from './lib/layer'
import type { Cursor, Guarded } from './lib/path-index'
import type { RouteInfo } from './lib/list-routes'
import type { HandlerList, HttpMethod, HttpMethods, Route as RouteInstance, RouteConstructor } from './lib/route'
import type { MatchedRequest, MatchRecord } from './lib/symbols'

export type {
  ErrorRequestHandler,
  LayerHandler,
  NextFunction,
  Params,
  PathParams,
  RequestHandler,
  RouterRequest,
  RouterResponse
} from './lib/layer'
export type { MountedRouter, RouteInfo } from './lib/list-routes'
export type { HandlerList, HelperMethod, HttpMethod, HttpMethods, RouteMethod } from './lib/route'

export interface RouterOptions {
  caseSensitive?: boolean | undefined
  mergeParams?: boolean | undefined
  strict?: boolean | undefined
  strictMount?: boolean | undefined
}

/** `router.param()` callbacks: a middleware that is also given the parameter's value and name. */
export type ParamCallback = (
  req: RouterRequest,
  res: RouterResponse,
  next: NextFunction,
  value: string | string[],
  name: string
) => unknown

/** `router.get(path, handlers...)` and the other methods: adds a route, returns the router. */
export type RouterMethod = (path: PathParams, ...handlers: HandlerList[]) => Router

/** A router: a middleware function, with the routing methods on its prototype. */
export interface Router extends HttpMethods<RouterMethod> {
  (req: RouterRequest, res: RouterResponse, next: NextFunction): void
  caseSensitive: boolean | undefined
  mergeParams: boolean | undefined
  params: Record<string, ParamCallback[]>
  strict: boolean | undefined
  strictMount?: boolean | undefined
  stack: LayerInstance[]
  param(name: string, fn: ParamCallback): Router
  handle(req: RouterRequest, res: RouterResponse, callback: NextFunction): void
  use(handler: PathParams | HandlerList, ...handlers: HandlerList[]): Router
  error(handler: PathParams | HandlerList, ...handlers: HandlerList[]): Router
  route(path: PathParams): RouteInstance
  listRoutes(): RouteInfo[]
  all: RouterMethod
  /** Not in upstream: a route for any method Node supports, in any case (`'PROPFIND'`). */
  method(method: HttpMethod | Uppercase<HttpMethod>, path: PathParams, ...handlers: HandlerList[]): Router
}

/** The `Router` constructor, which also works without `new`, with `Route` on it. */
export interface RouterConstructor {
  new (options?: RouterOptions): Router
  (options?: RouterOptions): Router
  prototype: Router
  Route: RouteConstructor
}

/** What `router.param()` remembers per parameter name, within one request. */
interface ParamCalled {
  error: unknown
  match: string | string[]
  value: string | string[] | undefined
}

/**
 * Module variables.
 * @private
 */

const flatten = Array.prototype.flat
const { helperMethods } = require('./lib/methods') as typeof import('./lib/methods')

/**
 * Not in upstream (router 2.2.0, 2.3.0). When a mount path takes the whole
 * pathname and the request has no slash after it (`GET /dir` on
 * `use('/dir', router)`), `req.url` would be empty, so the router adds a
 * leading slash. A strict router below then saw only "/", so a route for ""
 * could never match (expressjs/express#3798). This maps the request to the
 * exact `req.url` that adding the slash produced, while the mount is entered.
 * For that `req.url`, a strict router tries each route on "" before "/", so
 * `get('')` answers `/dir` and not `/dir/`. A route that matches "/" still
 * answers both, as before, unless the router has the `strictMount` option
 * (expressjs/express#2281): then each route is matched on "" only, so
 * `get('/')` answers `/dir/` and not `/dir`. Once something rewrites
 * `req.url`, it no longer equals the stored value and routes as it reads.
 * @private
 */

const addedSlashUrl = new WeakMap<RouterRequest, string>()

/**
 * Expose `Router`.
 */

module.exports = Router

/**
 * Expose `Route`.
 */

module.exports.Route = Route

/**
 * Initialize a new `Router` with the given `options`.
 *
 * @param {object} [options]
 * @return {Router} which is a callable function
 * @public
 */

function Router(this: Router, options?: RouterOptions): Router {
  if (!(this instanceof Router)) {
    return new (Router as RouterConstructor)(options)
  }

  const opts = options || {}

  function router(req: RouterRequest, res: RouterResponse, next: NextFunction) {
    ;(router as Router).handle(req, res, next)
  }

  // Inherit from the correct prototype. Router 2.2.0 always puts `this` between
  // the two, an empty object for each router. V8 then has a hidden class for each
  // router, and no fast way to read their properties in an app with more than
  // four. Only an old-style subclass, `Router.call(this)`, can have put something
  // in it.
  Object.setPrototypeOf(router, new.target === undefined ? this : Object.getPrototypeOf(this))

  router.caseSensitive = opts.caseSensitive
  router.mergeParams = opts.mergeParams
  router.params = {}
  router.strict = opts.strict
  // router.stack = [], as a Proxy (not in router 2.2.0, see lib/stack-watch.ts)
  watchStack(router)

  // Not in upstream (router 2.2.0, 2.3.0): opt-in, so a router that doesn't
  // ask for it keeps upstream's own properties (see addedSlashUrl)
  if (opts.strictMount === true) {
    router.strictMount = true
  }

  return router as Router
}

/**
 * Router prototype inherits from a Function.
 */

/* istanbul ignore next */
/* c8 ignore next: a function object only so routers inherit from Function; never called */
Router.prototype = function RouterPrototype() {}

/**
 * The prototype, typed (a function declaration's `prototype` is untyped).
 * @private
 */

const proto = Router.prototype as Router

/**
 * Map the given param placeholder `name`(s) to the given callback.
 *
 * Parameter mapping is used to provide pre-conditions to routes
 * which use normalized placeholders. For example a _:user_id_ parameter
 * could automatically load a user's information from the database without
 * any additional code.
 *
 * The callback uses the same signature as middleware, the only difference
 * being that the value of the placeholder is passed, in this case the _id_
 * of the user. Once the `next()` function is invoked, just like middleware
 * it will continue on to execute the route, or subsequent parameter functions.
 *
 * Just like in middleware, you must either respond to the request or call next
 * to avoid stalling the request.
 *
 *  router.param('user_id', function(req, res, next, id){
 *    User.find(id, function(err, user){
 *      if (err) {
 *        return next(err)
 *      } else if (!user) {
 *        return next(new Error('failed to load user'))
 *      }
 *      req.user = user
 *      next()
 *    })
 *  })
 *
 * @param {string} name
 * @param {function} fn
 * @public
 */

proto.param = function param(name, fn) {
  if (!name) {
    throw withCode(new TypeError('argument name is required'), 'EXPRESS_ERR_PARAM_NAME_REQUIRED')
  }

  if (typeof name !== 'string') {
    throw withCode(new TypeError('argument name must be a string'), 'EXPRESS_ERR_PARAM_NAME_NOT_STRING')
  }

  if (!fn) {
    throw withCode(new TypeError('argument fn is required'), 'EXPRESS_ERR_PARAM_CALLBACK_REQUIRED')
  }

  if (typeof fn !== 'function') {
    throw withCode(new TypeError('argument fn must be a function'), 'EXPRESS_ERR_PARAM_CALLBACK_NOT_FUNCTION')
  }

  let params = this.params[name]

  if (!params) {
    params = this.params[name] = []
  }

  params.push(fn)

  return this
}

/**
 * Dispatch a req, res into the router.
 *
 * @private
 */

proto.handle = function handleRequest(req, res, callback) {
  if (!callback) {
    throw withCode(new TypeError('argument callback is required'), 'EXPRESS_ERR_ROUTER_CALLBACK_REQUIRED')
  }

  // A request target never carries a fragment (RFC 9112 section 3.2), but
  // Node passes one through in req.url, and parseurl then falls back to
  // url.parse, which reads "//user@host/..." as a host and routes a path the
  // client never asked for. Not in upstream (router 2.2.0, 2.3.0): drop the
  // fragment once, in the outermost router (no originalUrl yet), so every
  // reader of req.url, req.originalUrl and req.path sees the same path.
  if (!req.originalUrl && typeof req.url === 'string') {
    const hash = req.url.indexOf('#')
    if (hash !== -1) {
      req.url = req.url.slice(0, hash)
    }
  }

  debug('dispatching %s %s', req.method, req.url)

  // manage inter-router variables
  const parentParams = req.params
  const parentUrl = req.baseUrl || ''
  const done = restoreRequest(callback, req)

  // setup basic req values
  req.baseUrl = parentUrl
  req.originalUrl = req.originalUrl || req.url

  const methods = req.method === 'OPTIONS' ? [] : undefined
  const protohost = getProtohost(req.url) || ''
  const next = walk(this, req, res, done, parentParams, parentUrl, protohost, methods, debugging, 0)

  // setup next layer
  req.next = next

  next()
}

/**
 * The `next` function that takes a request through the layers of a router, from
 * the one at `idx`. Not in router 2.2.0, where this is a part of `handle`: a
 * request that passThrough() took some way goes on from there.
 *
 * `parentParams`, `parentUrl`, `protohost`, and `methods` for an OPTIONS request,
 * are from when the request entered the router; `done` puts back what `req` had.
 *
 * @private
 */

function walk(
  self: Router,
  req: RouterRequest,
  res: RouterResponse,
  done: NextFunction,
  parentParams: Params | undefined,
  parentUrl: string,
  protohost: string,
  methods: string[] | undefined,
  debugging: boolean,
  idx: number
): NextFunction {
  let entered: MatchRecord | undefined
  let removed = ''
  // req.url before `removed` was cut from it, and after (see trimMountPath)
  let whole = ''
  let trimmed = ''
  let slashAdded = false
  let slashMarked = false
  let sync = 0
  // made for the first layer with params (not in router 2.2.0, which makes
  // it for every request): runParams() reads it only for such a layer
  let paramcalled: Record<string, ParamCalled> | undefined

  // middleware and routes
  const watch = watchOf(self)
  const stack = watch === undefined ? self.stack : watch.layers

  // Not in router 2.2.0 or 2.3.0: whether the tracing channel (lib/tracing)
  // has subscribers, checked once here rather than for every layer. The
  // matched pattern is kept, and so restored, only when something may read it:
  // a subscriber, or a monitoring tool that wraps the layer's methods (2.3.0
  // always keeps and restores it, with baseUrl, next and params).
  const traced = requestChannel.hasSubscribers
  const keepPattern = traced || layerWrapped
  if (keepPattern) done = restore(done, req as RouterRequest & MatchedRequest, matchedRoute)

  // Not in router 2.2.0: see lib/stack-watch.ts. A subscriber is given layers, and so is a tool's method, as its `this`
  if (watch !== undefined && (traced || methodReplaced(Layer.prototype))) watch.touched = true

  // Not in router 2.2.0: the index of the stack's paths, to skip the layers a
  // path can't match (lib/path-index.ts), and the routers mounted at one path
  // that have no layer for it, unless a tool would miss them
  const lookInside = watch !== undefined && watch.sharedMount && !watch.touched && !debugging
  const cursor: Cursor | undefined =
    lookInside || stack.length >= pathIndex.MIN_INDEXED
      ? pathIndex.cursorFor(stack, layerMatch, watch, lookInside ? routerHandle : undefined, parentUrl)
      : undefined

  // for options requests, respond with a default if nothing else responds
  if (methods !== undefined) done = wrap(done, generateOptionsResponder(res, methods))

  return next

  function next(err?: unknown): void | NodeJS.Immediate {
    // Not in router 2.2.0: whether there is an error at all, before it is
    // compared with 'route' here and with 'router' below. V8 calls a helper to
    // compare a value that can be anything, and nearly every call has none.
    let layerError = err && (err === 'route' ? null : err)

    // Router 2.3.0 (tracing): the error has already left its originating
    // callback. Remember it even when that callback was not traced, so
    // enclosing routers cannot claim it. Not in 2.3.0: only while the channel
    // has subscribers, so an untraced request gets nothing new.
    if (err && requestChannel.hasSubscribers) recordError(req, err)

    // Not in router 2.2.0, which always joins `removed` and the rest: when the
    // layer left req.url alone, put back the string that it was. V8 would copy a
    // joined one, and compare it with this one, to parse it for the next layer.
    // Joined for a URL that url.parse() reads in another way than it is written
    if (removed.length !== 0 && req.url === trimmed) {
      req.baseUrl = parentUrl
      req.url =
        protohost.length === 0 && whole.startsWith(removed)
          ? whole
          : protohost + removed + whole.slice(protohost.length + removed.length)
      removed = ''
      slashAdded = false
    }

    // remove added slash, unless the layer rewrote the path under a mount
    // path that has no trailing slash
    if (slashAdded) {
      const pathIsRoot = req.url === '/' || req.url.startsWith('/?')
      if (pathIsRoot || (removed.endsWith('/') && req.url[0] === '/')) {
        req.url = req.url.slice(1)
      }
      slashAdded = false
    }

    // forget the slash this router added (see addedSlashUrl)
    if (slashMarked) {
      addedSlashUrl.delete(req)
      slashMarked = false
    }

    // leave the mount this router entered (see trimPrefix)
    if (entered !== undefined) {
      ;(req as RouterRequest & MatchedRequest)[mountMatch] = entered.parent
      entered = undefined
    }

    // restore altered req.url
    if (removed.length !== 0) {
      req.baseUrl = parentUrl
      req.url = protohost + removed + req.url.slice(protohost.length)
      removed = ''
    }

    // signal to exit router
    if (layerError && layerError === 'router') {
      setImmediate(done, null)
      return
    }

    // no more matching layers
    if (idx >= stack.length) {
      setImmediate(done, layerError)
      return
    }

    // max sync stack
    if (++sync > 100) {
      return setImmediate(next, err)
    }

    // get pathname of request
    const path = getPathname(req)

    if (path == null) {
      return done(layerError)
    }

    // a strict router below a mount that had no slash after it (see addedSlashUrl)
    const noSlash = self.strict && addedSlashUrl.get(req) === req.url

    // find next matching layer
    let layer!: LayerInstance
    let layerKeys!: string[]
    let layerParams!: Params
    let layerPath!: string
    let match = false
    let route: RouteInstance | undefined

    while (!match && idx < stack.length) {
      if (cursor !== undefined && !(layerError && cursor.passesRouters)) {
        idx = cursor.next(stack, idx, path, protohost === '' ? req.url : undefined, req.baseUrl, req, res)
        if (idx === stack.length) {
          // Express 5.3.0 goes into the last layer and out of it, and then it's past the end, as above
          if (cursor.endsInRouter(path)) return setImmediate(done, layerError)
          break
        }
      }

      layer = stack[idx++] as LayerInstance
      route = layer.route

      try {
        match =
          noSlash && route !== undefined
            ? layer.match('') || (self.strictMount !== true && layer.match(path))
            : layer.match(path)
      } catch (err) {
        // Router 2.3.0 (tracing): matching can fail before a handler runs (for
        // example, URI decoding). Forwarding that error must not attribute it
        // to a later handler. Only while traced, as above.
        if (requestChannel.hasSubscribers) recordError(req, err)

        // hold on to layerError
        layerError = layerError || err
        match = false
      }

      if (!match) {
        continue
      }

      // Keep matched values local to this request before param callbacks can
      // yield. Router 2.3.0's match() returns them (pillarjs/router#216); here
      // it still stores them on the layer, so they are read before anything
      // else can run: an accessor on req (method, route, params) or a traced
      // pattern's RegExp may handle another request with this layer.
      layerKeys = layer.keys
      layerParams = layer.params as Params
      layerPath = layer.path as string

      if (!route) {
        // process non-route handlers normally
        continue
      }

      if (layerError) {
        // routes do not match with a pending error
        match = false
        continue
      }

      const method = req.method
      const hasMethod = route._handlesMethod(method)

      // build up automatic options response
      if (!hasMethod && method === 'OPTIONS' && methods) {
        methods.push(...route._methods())
      }

      // don't even bother matching route
      if (!hasMethod && method !== 'HEAD') {
        match = false
      }
    }

    // no match
    if (!match) {
      return done(layerError)
    }

    // store route for dispatch on change
    if (route) {
      req.route = route

      // Not in upstream (router 2.2.0, 2.3.0): what req.originalRoute is built
      // from when it is read (lib/original-route), kept as long as req.route
      // is, with the mounts the request is in at this moment
      ;(req as RouterRequest & MatchedRequest)[routeMatch] = {
        layer,
        path,
        noSlash,
        parent: (req as RouterRequest & MatchedRequest)[mountMatch]
      }

      // Router 2.3.0 (tracing): the route's pattern, for its parameter
      // callbacks and handlers (see setMatchedRoute). Here, not in the
      // callback below, which would make noSlash a context variable that the
      // matching loop reads on every layer.
      if (keepPattern) setMatchedRoute(req, layer, path, noSlash)
    }

    req.params = self.mergeParams ? mergeParams(layerParams, parentParams) : layerParams

    // Not in router 2.2.0, where processParams() made this check after the
    // callback below was made: a layer with no parameters (every middleware,
    // and a route without any) goes on at once, so the callback is made only
    // for a layer whose parameter callbacks it has to wait for (2026-12-26:
    // about 2% less time through ten middleware). The same for a layer whose
    // parameters have no callback, which runParams() would only step over.
    if (!hasParamCallback(self.params, layerKeys)) {
      if (route) {
        // a route's own layer: route.dispatch traces its handlers
        layer.handleRequest(req, res, next)
      } else {
        const guarded =
          cursor !== undefined && lookInside && methods === undefined && !requestChannel.hasSubscribers
            ? cursor.guarded(idx - 1, path, protohost === '' ? req.url : undefined)
            : undefined
        trimPrefix(layer, layerError, layerPath, path, guarded)
      }

      sync = 0
      return
    }

    // this should be done for the layer
    if (paramcalled === undefined) paramcalled = {}

    runParams(self.params, layer, layerKeys, path, paramcalled, req, res, function (err) {
      if (err) {
        next(layerError || err)
      } else if (route) {
        // a route's own layer: route.dispatch traces its handlers
        layer.handleRequest(req, res, next)
      } else {
        trimPrefix(layer, layerError, layerPath, path)
      }

      sync = 0
    })
  }

  // Not in router 2.2.0 or 2.3.0, which did this inside trimPrefix: trim a
  // mount path off req.url, or give false when the path doesn't match it at a
  // "/". Apart, trimPrefix stays under V8's inlining limit (460 bytes of
  // bytecode); a "/" mount, the usual case, never calls it.
  function trimMountPath(layerPath: string, path: string): boolean {
    // Validate path is a prefix match
    if (layerPath !== path.substring(0, layerPath.length)) {
      return false
    }

    // Validate path breaks on a path separator
    const c = path[layerPath.length]
    if (c && c !== '/') {
      return false
    }

    // Trim off the part of the url that matches the route
    // middleware (.use stuff) needs to have the path stripped
    debug('trim prefix (%s) from url %s', layerPath, req.url)
    removed = layerPath
    whole = req.url
    req.url = protohost + whole.slice(protohost.length + removed.length)

    // Ensure leading slash
    if (!protohost && req.url[0] !== '/') {
      req.url = '/' + req.url
      slashAdded = true

      // the request had no slash after the mount path (see addedSlashUrl)
      if (removed[removed.length - 1] !== '/') {
        addedSlashUrl.set(req, req.url)
        slashMarked = true
      }
    }

    trimmed = req.url

    // Setup base URL (no trailing slash)
    req.baseUrl = parentUrl + (removed[removed.length - 1] === '/' ? removed.substring(0, removed.length - 1) : removed)
    return true
  }

  function trimPrefix(
    layer: LayerInstance,
    layerError: unknown,
    layerPath: string,
    path: string,
    guarded?: Guarded | undefined
  ) {
    if (layerPath.length !== 0 && !trimMountPath(layerPath, path)) {
      next(layerError)
      return
    }

    // Not in upstream (router 2.2.0, 2.3.0): record the mount the request
    // enters, for req.originalRoute (see the route record in next()), until
    // it comes back to next(). A "/" mount adds nothing to the route.
    if (!layer.slash) {
      entered = { layer, path, noSlash: false, parent: (req as RouterRequest & MatchedRequest)[mountMatch] }
      ;(req as RouterRequest & MatchedRequest)[mountMatch] = entered
    }

    debug('%s %s : %s', layer.name, layerPath, req.originalUrl)

    // Not in router 2.2.0: the layer's pattern (see setMatchedRoute), and
    // whether its handler is traced (see traceRequest in lib/layer)
    if (keepPattern) {
      setMatchedRoute(req, layer, path, false)
      if (traced) handoff.toTrace = layer
    }

    if (layerError) {
      layer.handleError(layerError, req, res, next)
    } else if (guarded !== undefined) {
      const url = layerPath.length === 0 ? req.url : whole
      const { mount } = guarded.group
      // the next router that is mounted here and only passed through too
      const follow = function (): Guarded | undefined {
        if (++sync > 100 || requestChannel.hasSubscribers) return undefined
        const position = cursor!.following(stack, idx, mount, path, url, req, res)
        if (position === -1) return undefined
        idx = position + 1
        return cursor!.index!.guarded[position]
      }
      const done = restoreRequest(next, req)
      passThrough(guarded, req, res, done, req.params, layerPath === mount ? follow : undefined)
    } else if (keepPattern || debugging || methods !== undefined || !runRoute(layer, req, res, next)) {
      layer.handleRequest(req, res, next)
    }
  }
}

/**
 * Run the route of a mounted router that a request comes to first, without going into the
 * router: what that sets up is for the layers after the route, which only its `next()` needs.
 * False when something else comes first, or something may see the difference.
 *
 * @private
 */

function runRoute(mount: LayerInstance, req: RouterRequest, res: RouterResponse, out: NextFunction): boolean {
  const router = mount.handle as unknown as Router
  const watch = watchOf(router)
  if (watch === undefined || watch.router !== router || watch.touched || router.handle !== routerHandle) return false
  const stack = watch.layers
  if (stack.length === 0 || stack[0]!.route === undefined || router.strict) return false
  if (mount.handleRequest !== handoff.handleRequest || methodReplaced(Layer.prototype)) return false

  const url = req.url as string
  const path = getPathname(req)
  if (path == null || url[0] !== '/') return false

  const parentUrl = req.baseUrl as string
  const cursor =
    stack.length >= pathIndex.MIN_INDEXED
      ? pathIndex.cursorFor(stack, layerMatch, watch, undefined, parentUrl)
      : undefined
  let idx = 0
  for (;;) {
    if (cursor !== undefined) idx = cursor.next(stack, idx, path, url, parentUrl, req, res)
    if (idx >= stack.length) return false
    const layer = stack[idx++] as LayerInstance
    const { route } = layer
    if (route === undefined) return false
    try {
      if (!layer.match(path)) continue
    } catch {
      return false
    }
    if (!route._handlesMethod(req.method)) {
      if (req.method === 'HEAD') return false
      continue
    }
    if (hasParamCallback(router.params, layer.keys)) return false

    const layerParams = layer.params as Params
    const { next: outerNext, params: parentParams } = req
    let rest: NextFunction | undefined
    const next: NextFunction = function (err?: unknown) {
      if (rest === undefined) {
        const done = function (err?: unknown) {
          req.baseUrl = parentUrl
          req.next = outerNext
          req.params = parentParams
          return out(err)
        } as NextFunction
        rest = walk(router, req, res, done, parentParams, parentUrl, '', undefined, false, idx)
        if (req.next === next) req.next = rest
      }
      return rest(err)
    } as NextFunction
    req.next = next
    req.route = route
    ;(req as RouterRequest & MatchedRequest)[routeMatch] = {
      layer,
      path,
      noSlash: false,
      parent: (req as RouterRequest & MatchedRequest)[mountMatch]
    }
    req.params = router.mergeParams ? mergeParams(layerParams, parentParams) : layerParams
    layer.handleRequest(req, res, next)
    return true
  }
}

/**
 * Send a request through a router that has nothing for its path but middleware
 * for every path, as `router.handle()` would, without looking at its other
 * layers. Not in router 2.2.0.
 *
 * A middleware can rewrite `req.url`, and layers can be added while the request
 * waits: then it goes on in the router itself, from the layer it had come to.
 *
 * `follow` gives the router that comes next, when it is mounted at the same path
 * and the request only passes through it too: it goes there without leaving the
 * mount path and entering it again.
 *
 * @private
 */

function passThrough(
  { router, watch, length, always }: Guarded,
  req: RouterRequest,
  res: RouterResponse,
  done: NextFunction,
  parentParams: Params | undefined,
  follow: (() => Guarded | undefined) | undefined
): void {
  const { url } = req
  const parentUrl = req.baseUrl as string
  // as in handle(): a middleware before this router may have changed the method
  const methods = req.method === 'OPTIONS' ? [] : undefined
  const stack = watch.layers
  let at = 0
  let idx = 0
  let sync = 0
  let rest: NextFunction | undefined

  req.next = next
  if (!req.originalUrl) req.originalUrl = url

  next()

  function next(err?: unknown): void | NodeJS.Immediate {
    // a second call goes on from where the first one led
    if (rest !== undefined) return void rest(err)

    const layerError = err && (err === 'route' ? null : err)

    if (layerError && layerError === 'router') return setImmediate(done, null)
    if (idx >= stack.length) return setImmediate(done, layerError)
    if (++sync > 100) return setImmediate(next, err)

    if (req.url !== url || stack.length !== length || watch.touched) {
      rest = walk(router as Router, req, res, done, parentParams, parentUrl, '', methods, false, idx)
      if (req.next === next) req.next = rest
      return void rest(err)
    }

    // no more middleware
    if (at === always.length) {
      idx = length
      req.baseUrl = parentUrl
      const following = layerError ? undefined : follow?.()
      if (following === undefined) return void done(layerError)
      return passThrough(following, req, res, done, parentParams, follow)
    }

    idx = always[at++] as number
    const layer = stack[idx++] as LayerInstance

    req.params = (router as Router).mergeParams ? mergeParams({}, parentParams) : {}

    if (layerError) layer.handleError(layerError, req, res, next)
    else layer.handleRequest(req, res, next)

    sync = 0
  }
}

/**
 * Use the given middleware function, with optional path, defaulting to "/".
 *
 * Use (like `.all`) will run for any http METHOD, but it will not add
 * handlers for those methods so OPTIONS requests will not consider `.use`
 * functions even if they could respond.
 *
 * The other difference is that _route_ path is stripped and not visible
 * to the handler function. The main effect of this feature is that mounted
 * handlers can operate without any code changes regardless of the "prefix"
 * pathname.
 *
 * @public
 */

proto.use = function use(handler, ...rest) {
  let offset = 0
  let path: PathParams = '/'

  // default path to '/'
  // disambiguate router.use([handler])
  if (typeof handler !== 'function') {
    let arg: unknown = handler

    while (Array.isArray(arg) && arg.length !== 0) {
      arg = arg[0]
    }

    // first arg is the path
    if (typeof arg !== 'function') {
      offset = 1
      path = handler as PathParams
    }
  }

  const args: unknown[] = offset === 0 ? [handler, ...rest] : rest
  const callbacks: unknown[] = flatten.call(args, Infinity)

  if (callbacks.length === 0) {
    throw withCode(new TypeError('argument handler is required'), 'EXPRESS_ERR_HANDLER_REQUIRED')
  }

  for (let i = 0; i < callbacks.length; i++) {
    const fn = callbacks[i]

    if (typeof fn !== 'function') {
      throw withCode(new TypeError('argument handler must be a function'), 'EXPRESS_ERR_HANDLER_NOT_FUNCTION')
    }

    // Not in upstream (router 2.2.0, 2.3.0): a router mounted at "/" on
    // itself, directly or through routers mounted at "/", sends every request
    // it doesn't answer round forever. Mounts at other paths consume a part
    // of the path on each pass, so those cycles end and still work.
    if (path === '/' && fn instanceof Router && mountsAtRoot(fn as Router, this, new Set())) {
      throw withCode(
        new TypeError('argument handler would mount this router on itself at "/", which loops forever'),
        'EXPRESS_ERR_ROUTER_MOUNTS_ITSELF'
      )
    }

    // add the middleware
    debug('use %O %s', path, fn.name || '<anonymous>')

    const layer = new Layer(
      path,
      {
        sensitive: this.caseSensitive,
        strict: false,
        end: false
      },
      fn as LayerHandler
    )

    layer.route = undefined

    layersOf(this).push(layer)

    // Not in router 2.2.0: see lib/path-index.ts
    const watch = watchOf(this)
    if (watch !== undefined && (fn instanceof Router || routeList.mountedApps.has(fn))) {
      if (watch.mounts.has(path)) watch.sharedMount = true
      watch.mounts.add(path)
    }
  }

  // Not in upstream (router 2.2.0, 2.3.0): warn about a path no request can
  // match (lib/warnings), on the express:router debuglog section
  checkPath(path, 'use')

  return this
}

/**
 * Not in upstream (router 2.2.0, 2.3.0): use() for error handlers
 * (expressjs/express#2896; pillarjs/router#59 proposed it). The arguments are
 * use()'s, and each function is mounted as use() mounts it, but runs only for
 * an error, whatever its length, so a wrapped, bound or compiled handler whose
 * length isn't 4 still works. A router or an app can't take the error, so it
 * is refused.
 *
 * @public
 */

proto.error = function error(handler, ...rest) {
  const stack = layersOf(this)
  const start = stack.length

  this.use(handler, ...rest)

  for (let i = start; i < stack.length; i++) {
    const layer = stack[i] as LayerInstance

    if (typeof (layer.handle as { handle?: unknown }).handle === 'function') {
      stack.length = start
      throw withCode(
        new TypeError('argument handler must be an error handler, not a router or an app'),
        'EXPRESS_ERR_ERROR_HANDLER_IS_ROUTER'
      )
    }

    layer.errorOnly = true
  }

  return this
}

/**
 * Create a new Route for the given path.
 *
 * Each route contains a separate middleware stack and VERB handlers.
 *
 * See the Route api documentation for details on adding handlers
 * and middleware to routes.
 *
 * @param {string} path
 * @return {Route}
 * @public
 */

proto.route = function route(path) {
  const route = new Route(path)

  const layer = new Layer(
    path,
    {
      sensitive: this.caseSensitive,
      strict: this.strict,
      end: true
    },
    handle
  )

  function handle(req: RouterRequest, res: RouterResponse, next: NextFunction) {
    route.dispatch(req, res, next)
  }

  layer.route = route

  const stack = layersOf(this)
  stack.push(layer)

  // Not in upstream (router 2.2.0, 2.3.0): the express:router warnings
  // (lib/warnings) about a path no request can match and duplicate routes
  checkPath(path, 'route')
  trackRoute(this, route, stack.length - 1)

  return route
}

/**
 * List the routes and mounted routers registered on this router.
 *
 * Returns one `{ path, methods, router }` object per registered path.
 * `methods` lists registered HTTP methods in first registration order,
 * with `'*'` representing `.all()` handlers. The automatic `HEAD` for
 * `GET` routes is appended unless explicitly registered. It is `undefined`
 * for mounted routers. Plain middleware is not listed.
 * `router` is the mounted router instance for
 * `.use(path, router)` layers, so consumers can recurse by calling
 * `router.listRoutes()` themselves when it is available.
 *
 * Not in router 2.2.0: router 2.3.0's (pillarjs/router#174), in
 * lib/list-routes, which lists mounted Express apps too.
 *
 * @return {Array<{path: string|RegExp, methods: Array<string>|undefined, router: Router|undefined}>}
 * @public
 */

proto.listRoutes = function listRoutes() {
  return routeList.listRoutes(this)
}

// create Router#VERB functions, for the methods with a helper (lib/methods)
;[...helperMethods, 'all' as const].forEach(function (method) {
  proto[method] = function (path, ...handlers) {
    const route = this.route(path)
    route[method].apply(route, handlers)
    return this
  }
})

/**
 * Not in upstream (router 2.2.0, 2.3.0; pillarjs/router#129): a route for
 * `path` with handlers for `method`, any method Node supports, in any case:
 * `router.method('PROPFIND', '/files', handler)`. Express 6.x
 * (MIGRATING-6.md).
 *
 * @param {string} method
 * @param {string} path
 * @param {...function} handlers
 * @return {Router} for chaining
 * @public
 */

proto.method = function method(name, path, ...handlers) {
  const route = this.route(path)
  route.method(name, ...handlers)
  return this
}

/**
 * Generate a callback that will make an OPTIONS response.
 *
 * @param {OutgoingMessage} res
 * @param {array} methods
 * @private
 */

function generateOptionsResponder(res: RouterResponse, methods: string[]) {
  return function onDone(fn: NextFunction, err?: unknown) {
    if (err || methods.length === 0) {
      return fn(err)
    }

    trySendOptionsResponse(res, methods, fn)
  }
}

/**
 * Get pathname of request.
 *
 * @param {IncomingMessage} req
 * @private
 */

/**
 * Not in router 2.2.0: `Layer.prototype.match` as loaded, for the path index
 * (lib/path-index.ts): a layer with another `match` is never skipped.
 * @private
 */

const layerMatch = Layer.prototype.match

/** `Router.prototype.handle` as loaded, for the same index. @private */
const routerHandle = proto.handle

/**
 * Not in router 2.2.0: whether a monitoring tool has wrapped the layer's
 * `handleRequest`, as Datadog's does while lib/layer loads. Its wrapper reads
 * `req[matchedRoute]` for a route with several paths, with no subscriber to
 * the tracing channel.
 * @private
 */

const layerWrapped = Layer.prototype.handleRequest !== handoff.handleRequest

function getPathname(req: RouterRequest) {
  try {
    return (parseUrl(req) as import('node:url').Url).pathname
  } catch {
    return undefined
  }
}

/**
 * Get get protocol + host for a URL.
 *
 * @param {string} url
 * @private
 */

function getProtohost(url: string) {
  if (typeof url !== 'string' || url.length === 0 || url[0] === '/') {
    return undefined
  }

  const searchIndex = url.indexOf('?')
  const pathLength = searchIndex !== -1 ? searchIndex : url.length
  const fqdnIndex = url.substring(0, pathLength).indexOf('://')

  return fqdnIndex !== -1 ? url.substring(0, url.indexOf('/', 3 + fqdnIndex)) : undefined
}

/**
 * Router 2.3.0's `req[matchedRoute] = match.pattern` (tracing): the pattern
 * the layer matched with, which the tracing context reports as `route`. Not
 * in 2.3.0: set only when something may read it, right before the layer's
 * parameter callbacks or handler run (2.3.0 sets it in next() for every
 * matched layer), and taken from `rawPath`, since match() returns true here,
 * not a match object (pillarjs/router#216).
 *
 * @private
 */

function setMatchedRoute(req: RouterRequest, layer: LayerInstance, path: string, noSlash: boolean | undefined) {
  ;(req as RouterRequest & MatchedRequest)[matchedRoute] = Array.isArray(layer.rawPath)
    ? matchedPattern(layer, path, noSlash)
    : layer.rawPath
}

/**
 * Merge params with parent params
 *
 * @private
 */

function mergeParams(params: Params, parent: Params | undefined): Params {
  if (typeof parent !== 'object' || !parent) {
    return params
  }

  // make copy of parent for base
  const obj = Object.assign({}, parent)

  // simple non-numeric merging
  if (!(0 in params) || !(0 in parent)) {
    return Object.assign(obj, params)
  }

  let i = 0
  let o = 0

  // determine numeric gap in params
  while (i in params) {
    i++
  }

  // determine numeric gap in parent
  while (o in parent) {
    o++
  }

  // offset numeric indices in params before merge
  for (i--; i >= 0; i--) {
    params[i + o] = params[i]

    // create holes for the merge when necessary
    if (i < o) {
      delete params[i]
    }
  }

  return Object.assign(obj, params)
}

/**
 * Whether `router` is `target`, or mounts it through routers mounted at "/".
 * Not in upstream (router 2.2.0, 2.3.0). Runs when a router is mounted,
 * never per request; `seen` stops it at a router it has already walked.
 *
 * @private
 */

function mountsAtRoot(router: Router, target: Router, seen: Set<Router>): boolean {
  if (router === target) {
    return true
  }

  if (seen.has(router)) {
    return false
  }

  seen.add(router)

  for (const layer of layersOf(router) as Array<LayerInstance | undefined>) {
    // undefined: a hole, after `delete router.stack[i]`
    if (layer?.slash && layer.handle instanceof Router && mountsAtRoot(layer.handle as Router, target, seen)) {
      return true
    }
  }

  return false
}

/**
 * Whether any of a layer's parameters has a `router.param()` callback. Not in
 * router 2.2.0.
 * @private
 */

function hasParamCallback(params: Record<string, ParamCallback[]>, keys: string[]): boolean {
  for (let i = 0; i < keys.length; i++) {
    if (params[keys[i] as string]) return true
  }
  return false
}

/**
 * Process the parameters of a layer that has some. `path` is the one it
 * matched, for the traced pattern (not in router 2.3.0, see
 * setMatchedRoute). Router 2.2.0's processParams() did this behind a check
 * for a layer without parameters, which the caller now makes before it makes
 * `done` (see next()). Not in upstream either: the rest was apart from that
 * check, as its closures over two more arguments kept V8 from inlining the
 * check where it had nothing to do.
 *
 * @private
 */

function runParams(
  params: Record<string, ParamCallback[]>,
  layer: LayerInstance,
  keys: string[],
  path: string,
  called: Record<string, ParamCalled>,
  req: RouterRequest,
  res: RouterResponse,
  done: NextFunction
) {
  // the parameter whose callbacks run; set by nextParam before paramCallback reads them
  let i = 0
  let paramIndex = 0
  let key: string
  let paramVal: string | string[]
  let paramCallbacks: ParamCallback[]
  let paramCalled: ParamCalled

  // process params in order
  // param callbacks can be async
  function nextParam(err?: unknown): void {
    if (err) {
      return done(err)
    }

    if (i >= keys.length) {
      return done()
    }

    // Not in router 2.2.0, where a parameter without a callback, or without a
    // value, took the place of the one before in the state below. Then a
    // callback that called next() again, or rejected after it, threw a
    // TypeError that nothing could catch, and ended the process. So did one
    // that did it after the request had left the router: no req.params by then
    const name = keys[i++] as string
    const value = req.params?.[name] as string | string[] | undefined
    const callbacks = params[name]

    if (value === undefined || !callbacks) {
      return nextParam()
    }

    paramIndex = 0
    key = name
    paramVal = value
    paramCallbacks = callbacks
    paramCalled = called[key] as ParamCalled

    // param previously called with same value or error occurred
    if (paramCalled && (paramCalled.match === paramVal || (paramCalled.error && paramCalled.error !== 'route'))) {
      // restore value
      req.params[key] = paramCalled.value

      // next param
      return nextParam(paramCalled.error)
    }

    called[key] = paramCalled = {
      error: null,
      match: paramVal,
      value: paramVal
    }

    paramCallback()
  }

  // single param callbacks
  function paramCallback(err?: unknown) {
    const fn = paramCallbacks[paramIndex++]

    // store updated value
    paramCalled.value = req.params?.[key]

    if (err) {
      // store error
      paramCalled.error = err
      nextParam(err)
      return
    }

    if (!fn) return nextParam()

    // Not in router 2.2.0: router 2.3.0's tracing (lib/tracing), only while
    // the channel has subscribers
    if (requestChannel.hasSubscribers) {
      // the pattern of the layer whose parameter it is, from the path the layer
      // matched, not req.url, which an earlier callback may have rewritten (the
      // path of a route's "" entry has no parameters, so noSlash can't apply)
      setMatchedRoute(req, layer, path, false)
      traceParam(
        fn,
        {
          req,
          res,
          layer,
          handler: fn,
          route: (req as RouterRequest & MatchedRequest)[matchedRoute],
          param: key
        },
        paramCallback,
        paramVal,
        key
      )
      return
    }

    try {
      const ret = fn(req, res, paramCallback, paramVal, key)
      if (isPromise(ret)) {
        ret.then(null, function (error: unknown) {
          paramCallback(error || withCode(new Error('Rejected promise'), 'EXPRESS_ERR_REJECTED_PROMISE'))
        })
      }
    } catch (e) {
      paramCallback(e)
    }
  }

  nextParam()
}

/**
 * restore(fn, req, 'baseUrl', 'next', 'params'), for the three properties
 * every request restores: the same values put back in the same order, then
 * `fn` called with the same `this` and arguments. Not in router 2.2.0, which
 * makes two arrays for the property names and their values on each request.
 *
 * @param {function} fn
 * @param {object} req
 * @return {function}
 * @private
 */

function restoreRequest(fn: NextFunction, req: RouterRequest): NextFunction {
  const baseUrl = req.baseUrl
  const next = req.next
  const params = req.params

  return function (this: unknown): unknown {
    // restore vals
    req.baseUrl = baseUrl
    req.next = next
    req.params = params

    return fn.apply(this, arguments as unknown as Parameters<NextFunction>)
  } as NextFunction
}

/**
 * Restore obj props after function
 *
 * @private
 */

function restore<T extends object, K extends keyof T>(fn: NextFunction, obj: T, ...props: K[]): NextFunction
function restore<T extends object, K extends keyof T>(fn: Function, obj: T, ...props: K[]): Function {
  const vals = new Array<T[K]>(props.length)

  for (let i = 0; i < props.length; i++) {
    vals[i] = obj[props[i] as K]
  }

  return function (this: unknown): unknown {
    // restore vals
    for (let i = 0; i < props.length; i++) {
      obj[props[i] as K] = vals[i] as T[K]
    }

    return fn.apply(this, arguments)
  }
}

/**
 * Send an OPTIONS response.
 *
 * @private
 */

function sendOptionsResponse(res: RouterResponse, methods: string[]) {
  const options: Record<string, boolean> = Object.create(null)

  // build unique method map
  for (let i = 0; i < methods.length; i++) {
    options[methods[i] as string] = true
  }

  // construct the allow list
  const allow = Object.keys(options).sort().join(', ')

  // send response
  res.setHeader('Allow', allow)
  // not in router 2.2.0: a client refuses it next to a Transfer-Encoding. A
  // response made by hand, as in a test, may have no getHeader
  if (!res.getHeader?.('Transfer-Encoding')) res.setHeader('Content-Length', Buffer.byteLength(allow))
  res.setHeader('Content-Type', 'text/plain')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(allow)
}

/**
 * Try to send an OPTIONS response.
 *
 * @private
 */

function trySendOptionsResponse(res: RouterResponse, methods: string[], next: NextFunction) {
  try {
    sendOptionsResponse(res, methods)
  } catch (err) {
    next(err)
  }
}

/**
 * Wrap a function
 *
 * @private
 */

function wrap(old: NextFunction, fn: Function): NextFunction {
  return function proxy(this: unknown, ...args: unknown[]) {
    fn.call(this, old, ...args)
  }
}
