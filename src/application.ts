/*!
 * express
 * Copyright(c) 2009-2013 TJ Holowaychuk
 * Copyright(c) 2013 Roman Shtylman
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { EventEmitter } from 'node:events'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Http2ServerRequest, Http2ServerResponse } from 'node:http2'
import type { ListenOptions } from 'node:net'
import type { Request } from './request'
import type { ExpressResponse, RenderCallback, RenderOptions } from './response'
import type {
  HandlerList,
  HelperMethod,
  HttpMethod,
  HttpMethods,
  LayerHandler,
  NextFunction,
  ParamCallback,
  PathParams,
  Router as RouterInstance,
  RouterConstructor
} from './router'
import type { RouteInfo } from './router/lib/list-routes'
import type { Route } from './router/lib/route'
import type { QueryParser, TrustFunction } from './utils'
import type { Engine, View as ViewInstance, ViewConstructor, ViewOptions } from './view'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @private
 */

const finalhandler = require('./finalhandler') as typeof import('./finalhandler')
const debug = (require('node:util') as typeof import('node:util')).debuglog('express:application')

const View = require('./view') as ViewConstructor

/**
 * The settings and engine each view in an app's view cache was found with, so
 * a cached view is found again once they change (expressjs/express#7625). A
 * view put in `app.cache` by hand has none, and is used as it is.
 * @private
 */

const cachedWith = new WeakMap<
  ViewInstance,
  {
    View: ViewConstructor
    defaultEngine: unknown
    root: unknown
    extensions: unknown
    ext: string
    engine: Engine | undefined
  }
>()
const http = require('node:http') as typeof import('node:http')
const { helperMethods, methods } = require('./router/lib/methods') as typeof import('./router/lib/methods')
const compileETag = (require('./utils') as typeof import('./utils')).compileETag
const compileQueryParser = (require('./utils') as typeof import('./utils')).compileQueryParser
const compileTrust = (require('./utils') as typeof import('./utils')).compileTrust
const { viewNotFound } = require('./utils') as typeof import('./utils')
const { adoptServer, serverClasses } = require('./server-classes') as typeof import('./server-classes')
const resolve = (require('node:path') as typeof import('node:path')).resolve
const Router = require('./router') as RouterConstructor
const { withCode } = require('./error-code') as typeof import('./error-code')
const { appMethods, mountedApps, unusedRouterGetters } =
  require('./router/lib/list-routes') as typeof import('./router/lib/list-routes')
const { configureRouter } = require('./router/lib/configure') as typeof import('./router/lib/configure')
const { layersOf } = require('./router/lib/stack-watch') as typeof import('./router/lib/stack-watch')
const { isHttp2, prepare, requestPrototype, responsePrototype } = require('./http2') as typeof import('./http2')
const { addsNothing, inheritPrototypes, isUnread } = require('./app-prototypes') as typeof import('./app-prototypes')

/**
 * The settings read with a known type: the defaults `defaultConfiguration()`
 * sets, which `src/request` and `app.render()` rely on. Any other setting
 * reads as `unknown`.
 */
export interface ApplicationSettings {
  env: string
  'query parser fn': QueryParser | undefined
  'subdomain offset': number
  'trust proxy fn': TrustFunction
  view: ViewConstructor
  'view engine': string | undefined
  'view engines': string | string[] | undefined
  views: string | string[]
}

/** `app.post(path, handlers...)` and the other methods: adds a route, returns the app. */
export type ApplicationMethod = (path: PathParams, ...handlers: HandlerList[]) => Application

/** The `app.listen()` callback: called once listening, or with the server's first error. */
export type ListenCallback = (err?: Error) => void

/**
 * An Express application: a request handler function, with the
 * EventEmitter methods and the methods below mixed in by `src/express`.
 * Parameters are as loose as the JavaScript accepts, and each method narrows
 * them the way the JavaScript does.
 */
export interface Application extends EventEmitter, Omit<HttpMethods<ApplicationMethod>, 'get'> {
  (req: IncomingMessage, res: ServerResponse, next?: NextFunction): void
  /** Views found by `app.render()`, by name, when the view cache is on. */
  cache: Record<string, ViewInstance>
  /** Template engines, by file extension (with the dot). */
  engines: Record<string, Engine>
  /** The settings; a mounted app's inherit from its parent's. */
  settings: Record<string, unknown>
  locals: Record<string, unknown>
  /** The path (or paths, or pattern) the app was mounted at. */
  mountpath: PathParams
  /** The app this one is mounted on, set by the parent's `app.use()`. */
  parent?: Application
  /** The base router, created on first use. */
  readonly router: RouterInstance
  /** The prototype set on each request. */
  request: Request
  /** The prototype set on each response. */
  response: ExpressResponse
  init(): void
  defaultConfiguration(): void
  handle(req: Request, res: ExpressResponse, callback?: NextFunction): void
  use(...handlers: HandlerList[]): this
  use(path: PathParams, ...handlers: HandlerList[]): this
  /** Not in Express 5.3.0: defined by `src/express` on each app, not on this prototype object. */
  error(...handlers: HandlerList[]): this
  error(path: PathParams, ...handlers: HandlerList[]): this
  /** Not in Express 5.3.0: defined by `src/express` on each app, not on this prototype object. */
  listRoutes(): RouteInfo[]
  /** Not in Express 5.3.0: defined by `src/express` on each app, not on this prototype object. */
  serverOptions(): {
    IncomingMessage: typeof IncomingMessage
    ServerResponse: typeof ServerResponse
    Http2ServerRequest: typeof Http2ServerRequest
    Http2ServerResponse: typeof Http2ServerResponse
  }
  route(path: PathParams): Route
  engine(ext: string, fn: Engine): this
  param(name: string | string[], fn: ParamCallback): this
  set<K extends keyof ApplicationSettings>(setting: K): ApplicationSettings[K]
  set(setting: string): unknown
  set(setting: string, val: unknown): this
  path(): string
  enabled(setting: string): boolean
  disabled(setting: string): boolean
  enable(setting: string): this
  disable(setting: string): this
  /** With one argument, a setting (like `app.set(setting)`); otherwise a GET route. */
  get<K extends keyof ApplicationSettings>(setting: K): ApplicationSettings[K]
  get(setting: string): unknown
  get(path: PathParams, ...handlers: HandlerList[]): this
  all: ApplicationMethod
  /** Not in Express 5.3.0: a route for any method Node supports, in any case (`'PROPFIND'`). */
  method(method: HttpMethod | Uppercase<HttpMethod>, path: PathParams, ...handlers: HandlerList[]): Application
  render(name: string, callback: RenderCallback): void
  render(name: string, options: RenderOptions | undefined, callback: RenderCallback): void
  /** The arguments of `server.listen()`; a trailing callback also gets the server's first error. */
  listen(port?: number, hostname?: string, backlog?: number, callback?: ListenCallback): Server
  listen(port?: number, hostname?: string, callback?: ListenCallback): Server
  listen(port?: number, backlog?: number, callback?: ListenCallback): Server
  listen(port?: number, callback?: ListenCallback): Server
  listen(path: string, backlog?: number, callback?: ListenCallback): Server
  listen(path: string, callback?: ListenCallback): Server
  listen(options: ListenOptions, callback?: ListenCallback): Server
  listen(handle: unknown, backlog?: number, callback?: ListenCallback): Server
  listen(handle: unknown, callback?: ListenCallback): Server
}

/**
 * Module variables.
 * @private
 */

const flatten = Array.prototype.flat
const slice = Array.prototype.slice

/**
 * Application prototype.
 */

const app = (exports = module.exports = {}) as Application

/**
 * Variable for trust proxy inheritance back-compat
 * @private
 */

const trustProxyDefaultSymbol = '@@symbol:trust_proxy_default'

/**
 * Initialize the server.
 *
 *   - setup default configuration
 *   - setup default middleware
 *   - setup route reflection methods
 *
 * @private
 */

app.init = function init(this: Application) {
  let router: RouterInstance | null = null
  const self = this

  this.cache = Object.create(null)
  this.engines = Object.create(null)
  this.settings = Object.create(null)

  this.defaultConfiguration()

  // Not in 5.3.0: app.listRoutes() lists an app without creating its router
  unusedRouterGetters.add(getrouter)

  // Setup getting to lazily add base router
  Object.defineProperty(this, 'router', {
    configurable: true,
    enumerable: true,
    get: getrouter
  })

  function getrouter(this: Application) {
    if (router === null) {
      unusedRouterGetters.delete(getrouter)
      router = new Router(routingOptions(this))
      createdRouters.set(self, router)
    }

    return router
  }
}

/**
 * Initialize application configuration.
 * @private
 */

app.defaultConfiguration = function defaultConfiguration(this: Application) {
  // 6.x: production when NODE_ENV is unset or empty (MIGRATING-6.md)
  const env = process.env.NODE_ENV || 'production'

  // default settings
  this.set('etag', 'weak')
  this.set('env', env)
  this.set('query parser', 'simple')
  this.set('subdomain offset', 2)
  this.set('trust proxy', false)

  // trust proxy inherit back-compat
  Object.defineProperty(this.settings, trustProxyDefaultSymbol, {
    configurable: true,
    value: true
  })

  debug('booting in %s mode', env)

  this.on('mount', function onmount(this: Application, parent: Application) {
    // inherit trust proxy
    if (this.settings[trustProxyDefaultSymbol] === true && typeof parent.settings['trust proxy fn'] === 'function') {
      delete this.settings['trust proxy']
      delete this.settings['trust proxy fn']
    }

    // inherit protos
    inheritPrototypes(this, parent)
    Object.setPrototypeOf(this.engines, parent.engines)
    Object.setPrototypeOf(this.settings, parent.settings)

    // 6.x: routes added before the mount follow the inherited routing
    // settings too (MIGRATING-6.md)
    reconfigureRouters(this)
  })

  // setup locals
  this.locals = Object.create(null)

  // top-most app is mounted at /
  this.mountpath = '/'

  // default locals
  this.locals.settings = this.settings

  // default configuration
  this.set('view', View)
  this.set('views', resolve('views'))
  this.set('jsonp callback name', 'callback')

  if (env === 'production') {
    this.enable('view cache')
  }
}

/**
 * Give `req` or `res` an `app` of its own where it reads another: it kept the
 * prototype of the app around this one, or an app that did so set `app` before.
 *
 * @private
 */

function setApp(message: { app: Application }, app: Application): void {
  if (message.app !== app) message.app = app
}

/**
 * Dispatch a req, res pair into the application. Starts pipeline processing.
 *
 * If no callback is provided, then default error handlers will respond
 * in the event of an error bubbling through the stack.
 *
 * @private
 */

app.handle = function handle(this: Application, req: Request, res: ExpressResponse, callback?: NextFunction) {
  // final handler
  let done =
    callback ||
    finalhandler(req, res, {
      env: this.get('env'),
      onerror: logerror.bind(this)
    })

  // set circular references
  req.res = res
  res.req = req

  const reqProto: object | null = Object.getPrototypeOf(req)
  const resProto: object | null = Object.getPrototypeOf(res)

  // Not in 5.3.0: running inside another Express app (mounted with app.use()
  // or router.use(), or called as its middleware), give the caller back its app
  // and prototypes when control returns to it, so req.app, req.ip and the rest
  // read the caller's settings again (#7427). 5.3.0 did this only in
  // app.use()'s mounted_app wrapper. A caller that is not an Express app (no
  // req.app) keeps this app's prototypes, as in 5.3.0.
  const nested = callback !== undefined && 'app' in req
  // 6.x: when this app's prototypes only add `app` to the caller's, req and res
  // get that (setApp) and keep the caller's prototypes, which are slow to change
  const swaps =
    !nested ||
    !(isHttp2(req)
      ? // the caller's own are right below the ones made from them
        addsNothing(this, Object.getPrototypeOf(reqProto), Object.getPrototypeOf(resProto))
      : addsNothing(this, reqProto, resProto))

  if (nested) {
    const reqApp = req.app
    const resApp = res.app
    done = function restoreCaller(err?: unknown) {
      if (swaps) {
        Object.setPrototypeOf(req, reqProto)
        Object.setPrototypeOf(res, resProto)
      }
      setApp(req, reqApp)
      setApp(res, resApp)
      callback(err)
    }
  }

  // alter the prototypes, unless the server already made req and res with
  // them. Not in 5.3.0: a request from Node's HTTP/2 compatibility API gets
  // prototypes made from the app's that keep its class's members (src/http2.ts)
  if (swaps) {
    if (reqProto !== this.request && isHttp2(req)) {
      const http2Req = requestPrototype(this.request)
      const http2Res = responsePrototype(this.response)
      if (reqProto !== http2Req) Object.setPrototypeOf(req, http2Req)
      if (resProto !== http2Res) Object.setPrototypeOf(res, http2Res)
    } else {
      if (reqProto !== this.request) Object.setPrototypeOf(req, this.request)
      if (resProto !== this.response) {
        Object.setPrototypeOf(res, this.response)
        if (!callback) adoptServer(req, this)
      }
    }
  }
  // once, by the first app: middleware may change the host for an app further in
  if (req.originalUrl === undefined && isHttp2(req)) prepare(req)

  // reading this.request would make it, for an app that never needs one
  const unread = !swaps && isUnread(this)
  setApp(req, unread ? this : this.request.app)
  setApp(res, unread ? this : this.response.app)

  // setup locals
  if (!res.locals) {
    res.locals = Object.create(null)
  }

  // Not in 5.3.0: the router gives req.next back as it was when the request
  // leaves it, which was undefined. A handler that answers after that (its
  // slow work ended after a timeout called next(err)) had no next for the
  // error of res.sendFile, res.download or res.render: a TypeError where
  // nothing catches it, which ends the process
  if (!req.next) req.next = done

  this.router.handle(req, res, done)
}

appMethods.handle = app.handle

/**
 * Proxy `Router#use()` to add middleware to the app router.
 * See Router#use() documentation for details.
 *
 * If the _fn_ parameter is an express app, then it will be
 * mounted at the _route_ specified.
 *
 * @public
 */

app.use = function use(this: Application, fn: unknown) {
  let offset = 0
  let path: PathParams = '/'

  // default path to '/'
  // disambiguate app.use([fn])
  if (typeof fn !== 'function') {
    let arg: unknown = fn

    while (Array.isArray(arg) && arg.length !== 0) {
      arg = arg[0]
    }

    // first arg is the path
    if (typeof arg !== 'function') {
      offset = 1
      path = fn as PathParams
    }
  }

  // middleware functions, and express apps (told apart below by having handle and set)
  // from `arguments`, as in 5.3.0: Aikido's firewall changes that object to wrap them
  const fns = flatten.call(slice.call(arguments, offset), Infinity) as Array<LayerHandler & Partial<Application>>

  if (fns.length === 0) {
    throw withCode(new TypeError('app.use() requires a middleware function'), 'EXPRESS_ERR_MIDDLEWARE_REQUIRED')
  }

  // get router
  const router = this.router

  fns.forEach(function (this: Application, fn): RouterInstance | void {
    // non-express app
    if (!fn || !fn.handle || !fn.set) {
      return router.use(path, fn)
    }

    debug('.use app under %s', path)

    // 6.x: a sub-app takes its routing settings from one parent
    // (MIGRATING-6.md), before anything changes
    if (fn.parent !== undefined && fn.parent !== this) {
      checkRoutingSettings(fn as Application, this)
    }

    fn.mountpath = path
    fn.parent = this

    // app.handle gives req and res back this app's prototypes (and .app) when it is done
    function mounted_app(req: Request, res: ExpressResponse, next: NextFunction) {
      fn.handle!(req, res, next)
    }

    // Not in 5.3.0: so that listRoutes() can tell which app it is
    mountedApps.set(mounted_app, fn as Application)
    router.use(path, mounted_app)

    // mounted an app
    fn.emit!('mount', this)
  }, this)

  return this
}

/**
 * Proxy to the app `Router#route()`
 * Returns a new `Route` instance for the _path_.
 *
 * Routes are isolated middleware stacks for specific paths.
 * See the Route api docs for details.
 *
 * @public
 */

app.route = function route(this: Application, path: PathParams) {
  return this.router.route(path)
}

/**
 * Register the given template engine callback `fn`
 * as `ext`.
 *
 * By default will `require()` the engine based on the
 * file extension. For example if you try to render
 * a "foo.ejs" file Express will invoke the following internally:
 *
 *     app.engine('ejs', require('ejs').__express);
 *
 * For engines that do not provide `.__express` out of the box,
 * or if you wish to "map" a different extension to the template engine
 * you may use this method. For example mapping the EJS template engine to
 * ".html" files:
 *
 *     app.engine('html', require('ejs').renderFile);
 *
 * In this case EJS provides a `.renderFile()` method with
 * the same signature that Express expects: `(path, options, callback)`,
 * though note that it aliases this method as `ejs.__express` internally
 * so if you're using ".ejs" extensions you don't need to do anything.
 *
 * Some template engines do not follow this convention, the
 * [Consolidate.js](https://github.com/tj/consolidate.js)
 * library was created to map all of node's popular template
 * engines to follow this convention, thus allowing them to
 * work seamlessly within Express.
 *
 * @param {String} ext
 * @param {Function} fn
 * @return {app} for chaining
 * @public
 */

app.engine = function engine(this: Application, ext: string, fn: Engine) {
  if (typeof fn !== 'function') {
    throw withCode(new Error('callback function required'), 'EXPRESS_ERR_ENGINE_CALLBACK_REQUIRED')
  }

  // get file extension
  const extension = ext[0] !== '.' ? '.' + ext : ext

  // store engine
  this.engines[extension] = fn

  return this
}

/**
 * Proxy to `Router#param()` with one added api feature. The _name_ parameter
 * can be an array of names.
 *
 * See the Router#param() docs for more details.
 *
 * @param {String|Array} name
 * @param {Function} fn
 * @return {app} for chaining
 * @public
 */

app.param = function param(this: Application, name: string | string[], fn: ParamCallback) {
  if (Array.isArray(name)) {
    for (let i = 0; i < name.length; i++) {
      this.param(name[i] as string, fn)
    }

    return this
  }

  this.router.param(name, fn)

  return this
}

/**
 * Assign `setting` to `val`, or return `setting`'s value.
 *
 *    app.set('foo', 'bar');
 *    app.set('foo');
 *    // => "bar"
 *
 * Mounted servers inherit their parent server's settings.
 *
 * @param {String} setting
 * @param {*} [val]
 * @return {Server} for chaining
 * @public
 */

app.set = function set(this: Application, setting: string, val?: unknown) {
  if (arguments.length === 1) {
    // app.get(setting)
    return this.settings[setting]
  }

  debug('set "%s" to %O', setting, val)

  // set the value, and for the matched settings their compiled function.
  // Not in Express 5.3.0, which stored a value before compiling it: a value
  // that throws is not stored, so the settings stay as they were.
  switch (setting) {
    case 'etag': {
      const fn = compileETag(val)
      this.settings[setting] = val
      this.set('etag fn', fn)
      break
    }
    case 'query parser': {
      const fn = compileQueryParser(val)
      this.settings[setting] = val
      this.set('query parser fn', fn)
      break
    }
    case 'trust proxy': {
      const fn = compileTrustSetting(val)
      this.settings[setting] = val
      this.set('trust proxy fn', fn)

      // trust proxy inherit back-compat
      Object.defineProperty(this.settings, trustProxyDefaultSymbol, {
        configurable: true,
        value: false
      })

      break
    }
    default:
      this.settings[setting] = val
  }

  return this
} as Application['set']

/**
 * The router each app created (in `init`), so a mount can reach it without
 * reading `app.router`, which may be replaced.
 * @private
 */

const createdRouters = new WeakMap<Application, RouterInstance>()

/**
 * The settings that become router options, in the order of their options.
 * @private
 */

const ROUTING_SETTINGS = ['case sensitive routing', 'strict routing', 'strict mount routing'] as const

/**
 * The router options the app's routing settings give.
 * @private
 */

function routingOptions(app: Application): import('./router/lib/configure').RoutingOptions {
  return {
    caseSensitive: app.enabled(ROUTING_SETTINGS[0]),
    strict: app.enabled(ROUTING_SETTINGS[1]),
    strictMount: app.enabled(ROUTING_SETTINGS[2])
  }
}

/**
 * Give the app's router, when it exists, the options its routing settings
 * give now, and so on down the apps mounted on it, whose settings inherit
 * from it. 6.x (MIGRATING-6.md): Express 5 built a router's routes with the
 * settings the app had when each route was added, so routes a sub-app added
 * before it was mounted ignored the settings it inherits, though app.get()
 * reported them (#2564, PR #7561).
 * @private
 */

function reconfigureRouters(app: Application): void {
  const router = createdRouters.get(app)

  if (router === undefined) return

  configureRouter(router, routingOptions(app))

  for (const layer of layersOf(router)) {
    // undefined: a hole, after `delete router.stack[i]`
    const mounted = mountedApps.get(layer?.handle)

    if (mounted !== undefined) reconfigureRouters(mounted as Application)
  }
}

/**
 * Throw when `sub`, already mounted on another app, would inherit a routing
 * setting from `parent` that differs from the one it has: its routes can
 * follow only one (PR #7561). A setting the sub-app sets itself is not
 * inherited, so it never conflicts.
 * @private
 */

function checkRoutingSettings(sub: Application, parent: Application): void {
  for (const setting of ROUTING_SETTINGS) {
    if (!Object.hasOwn(sub.settings, setting) && sub.enabled(setting) !== parent.enabled(setting)) {
      throw withCode(
        new Error(
          "app.use(): the sub-app is mounted under parents with conflicting '" +
            setting +
            "' settings; set '" +
            setting +
            "' on the sub-app itself"
        ),
        'EXPRESS_ERR_CONFLICTING_ROUTING_SETTING'
      )
    }
  }
}

/**
 * compileTrust, rejecting a hop count (#6541; MIGRATING-6.md): `trust proxy`
 * set to n trusted the nearest n hops (the connection, then X-Forwarded-For
 * from the right) whoever wrote them, so a client on a shorter path than
 * expected could set req.ip. Not in
 * Express 5.3.0. The check lives here and not in app.set(), because app.get()
 * goes through app.set() on every request, and any code added to app.set()
 * changed how V8 optimized app.handle (0.3% more instructions per request).
 * @private
 */

function compileTrustSetting(val: unknown): ReturnType<typeof compileTrust> {
  if (typeof val === 'number') {
    throw withCode(
      new TypeError(
        "app.set('trust proxy', " + val + '): a hop count is not supported; list the proxy addresses or subnets instead'
      ),
      'EXPRESS_ERR_TRUST_PROXY_HOP_COUNT'
    )
  }

  return compileTrust(val)
}

/**
 * Return the app's absolute pathname
 * based on the parent(s) that have
 * mounted it.
 *
 * For example if the application was
 * mounted as "/admin", which itself
 * was mounted as "/blog" then the
 * return value would be "/blog/admin".
 *
 * @return {String}
 * @private
 */

app.path = function path(this: Application): string {
  // Not in 5.3.0, which gave "//admin" in an app mounted at "/", and "/" for that
  // app: a redirect to "//admin", or to "/" + "/login", goes to another host
  return this.parent ? this.parent.path() + String(this.mountpath).replace(/\/+$/, '') : ''
}

/**
 * Check if `setting` is enabled (truthy).
 *
 *    app.enabled('foo')
 *    // => false
 *
 *    app.enable('foo')
 *    app.enabled('foo')
 *    // => true
 *
 * @param {String} setting
 * @return {Boolean}
 * @public
 */

app.enabled = function enabled(this: Application, setting: string) {
  return Boolean(this.set(setting))
}

/**
 * Check if `setting` is disabled.
 *
 *    app.disabled('foo')
 *    // => true
 *
 *    app.enable('foo')
 *    app.disabled('foo')
 *    // => false
 *
 * @param {String} setting
 * @return {Boolean}
 * @public
 */

app.disabled = function disabled(this: Application, setting: string) {
  return !this.set(setting)
}

/**
 * Enable `setting`.
 *
 * @param {String} setting
 * @return {app} for chaining
 * @public
 */

app.enable = function enable(this: Application, setting: string) {
  return this.set(setting, true)
}

/**
 * Disable `setting`.
 *
 * @param {String} setting
 * @return {app} for chaining
 * @public
 */

app.disable = function disable(this: Application, setting: string) {
  return this.set(setting, false)
}

/**
 * Delegate `.VERB(...)` calls to `router.VERB(...)`.
 */

helperMethods.forEach(function (method) {
  // assigned through a plain map of methods: `get` is also the setting reader
  ;(app as HttpMethods<unknown>)[method] = function (this: Application, path: PathParams, ...handlers: HandlerList[]) {
    // arguments.length, not handlers.length: app.get() with no arguments is a route, as in Express
    if (method === 'get' && arguments.length === 1) {
      // app.get(setting)
      return this.set(path as string)
    }

    const route = this.route(path)
    route[method].apply(route, handlers)
    return this
  }
})

/**
 * Not in Express 5.3.0 (pillarjs/router#129): a route for `path` with
 * handlers for `method`, any method Node supports, in any case:
 * `app.method('PROPFIND', '/files', handler)`. The helpers (app.get(),
 * app.post(), ...) cover the common methods (src/router/lib/methods).
 * 6.x (MIGRATING-6.md).
 *
 * @param {string} method
 * @param {string} path
 * @param {...function} handlers
 * @return {app} for chaining
 * @public
 */

app.method = function method(this: Application, name, path, ...handlers) {
  const route = this.route(path)
  route.method(name, ...handlers)
  return this
}

/**
 * Special-cased "all" method, applying the given route `path`,
 * middleware, and callback to _every_ HTTP method.
 *
 * @param {String} path
 * @param {Function} ...
 * @return {app} for chaining
 * @public
 */

app.all = function all(this: Application, path: PathParams, ...args: HandlerList[]) {
  const route = this.route(path)

  for (const method of methods) {
    // the helper where there is one, as in Express 5: tools such as Instana wrap those
    if (helperMethods.includes(method as HelperMethod)) route[method as HelperMethod](...args)
    else route.method(method, ...args)
  }

  return this
}

/**
 * Render the given view `name` with `options`
 * and a callback accepting an error and the
 * rendered template string.
 *
 * Example:
 *
 *    app.render('email', { name: 'Tobi' }, function(err, html){
 *      // ...
 *    })
 *
 * @param {String} name
 * @param {Object|Function} options or fn
 * @param {Function} callback
 * @public
 */

app.render = function render(
  this: Application,
  name: string,
  options?: RenderOptions | RenderCallback,
  callback?: RenderCallback
) {
  const cache = this.cache
  // the third argument, or the second (below): a callback is required
  let done = callback as RenderCallback
  const engines = this.engines
  // a function here is replaced with {} below, before opts is read
  let opts = (options || {}) as RenderOptions
  let view: ViewInstance | undefined

  // support callback function as second arg
  if (typeof options === 'function') {
    done = options
    opts = {}
  }

  // merge options
  const renderOptions: RenderOptions = { ...this.locals, ...opts._locals, ...opts }

  // set .cache unless explicitly provided
  if (renderOptions.cache == null) {
    renderOptions.cache = this.enabled('view cache')
  }

  // not `View`, which is the built-in class (below)
  const ViewClass: ViewConstructor = this.get('view')
  const defaultEngine = this.get('view engine')
  const root = this.get('views')
  const extensions = this.get('view engines')

  // primed cache
  if (renderOptions.cache) {
    view = cache[name]

    // Not in Express 5.3.0, where a cached view kept its engine and folder
    // after app.engine() or app.set('views') changed them
    // (expressjs/express#7625): it's found again when they changed.
    const found = view && cachedWith.get(view)
    if (
      found &&
      (found.View !== ViewClass ||
        found.defaultEngine !== defaultEngine ||
        !sameViews(found.root, root) ||
        found.extensions !== extensions ||
        found.engine !== engines[found.ext])
    ) {
      view = undefined
    }
  }

  // view
  if (!view) {
    const viewOptions: ViewOptions = {
      defaultEngine: defaultEngine,
      root: root,
      engines: engines
    }

    // only when set, so a custom "view" class gets the same options as before

    if (extensions) {
      viewOptions.extensions = extensions
    }

    view = new ViewClass(name, viewOptions)

    // A view that has no file yet and renders with View's own render() looks
    // its file up on that first render (6.x), from fs callbacks: View itself,
    // and a subclass that leaves `path` as View sets it. Any other view
    // without a `path`, as from a custom "view" class, wasn't found.
    if (!view.path && !(view.path === undefined && view.render === View.prototype.render)) {
      return done(viewNotFound(view, name))
    }

    // prime the cache, with what the view was found with
    if (renderOptions.cache) {
      cache[name] = view
      const settings = {
        View: ViewClass,
        defaultEngine,
        // a copy, so a "views" array changed in place and set again is noticed
        root: Array.isArray(root) ? root.slice() : root,
        extensions,
        ext: view.ext,
        engine: engines[view.ext]
      }
      cachedWith.set(view, settings)

      // a view whose file isn't found isn't kept, as when it was looked up here
      if (!view.path) {
        const found = view
        const callerDone = done

        done = function onLookup(this: unknown, ...args) {
          if (!found.path && cache[name] === found) {
            delete cache[name]
          }

          // with "view engines", the extension and engine the lookup chose
          // (on a failed lookup, the ones the view was made with)
          settings.ext = found.ext
          settings.engine = engines[found.ext]

          return callerDone.apply(this, args)
        }
      }
    }
  }

  // render
  tryRender(view, renderOptions, done)
}

/**
 * Listen for connections.
 *
 * A node `http.Server` is returned, with this
 * application (which is a `Function`) as its
 * callback. If you wish to create both an HTTP
 * and HTTPS server you may do so with the "http"
 * and "https" modules as shown here:
 *
 *    const http = require('node:http')
 *      , https = require('node:https')
 *      , express = require('express')
 *      , app = express();
 *
 *    http.createServer(app.serverOptions(), app).listen(80);
 *    https.createServer({ ...app.serverOptions(), ... }, app).listen(443);
 *
 * A trailing callback is called once the server is listening, or with the
 * error when it fails to start. Later server errors are not passed to it.
 *
 * @return {http.Server}
 * @public
 */

app.listen = function listen(this: Application, ...args: unknown[]) {
  const server = http.createServer(serverClasses(this), this)
  if (typeof args[args.length - 1] === 'function') {
    const done = args[args.length - 1] as ListenCallback
    // The error listener only reports a failed start. Once the server is
    // listening it's removed, so a later 'error' goes to the app's own
    // listeners, or is thrown when there are none, as on a server made with
    // http.createServer(). A failed start removes the 'listening' listeners,
    // so the callback runs once either way.
    const onListening = function onListening() {
      server.removeListener('error', onError)
    }
    const onError = function onError(this: Server, err: Error) {
      server.removeListener('listening', onListening)
      server.removeListener('listening', done)
      done.call(this, err)
    }
    server.once('error', onError)
    server.once('listening', onListening)
  }
  return server.listen.apply(server, args as Parameters<Server['listen']>)
}

/**
 * Whether the "views" setting a cached view was found with (a copy, when it
 * was an array) has the same folders, in the same order, as `root` now.
 * @private
 */

function sameViews(found: unknown, root: unknown): boolean {
  if (!Array.isArray(found) || !Array.isArray(root)) return found === root
  return found.length === root.length && found.every((dir, i) => dir === root[i])
}

/**
 * Log error using console.error.
 *
 * 6.x: an error whose own status is 4xx is the client's (a bad request, a
 * body too large, a route parameter that doesn't decode), which the server
 * can do nothing about, so it isn't logged (#2263; MIGRATING-6.md). The
 * status is read as finalhandler reads it for the response: `status`, then
 * `statusCode`, each only when it is a number from 400 to 599. finalhandler
 * calls this only with an error that is truthy, so reading it can't throw.
 *
 * @param {Error} err
 * @private
 */

function logerror(this: Application, err: unknown) {
  if (this.get('env') !== 'test' && !isClientError(err)) console.error(err)
}

function isClientError(err: unknown): boolean {
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown }
  const code = typeof status === 'number' && status >= 400 && status < 600 ? status : statusCode
  return typeof code === 'number' && code >= 400 && code < 500
}

/**
 * Try rendering a view.
 * @private
 */

function tryRender(view: ViewInstance, options: RenderOptions, callback: RenderCallback) {
  try {
    view.render(options, callback)
  } catch (err) {
    callback(err as Error)
  }
}
