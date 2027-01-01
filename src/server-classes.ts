/*!
 * express
 * MIT Licensed
 */

'use strict'

/**
 * The `IncomingMessage` and `ServerResponse` classes that make an app's `req`
 * and `res` with its prototypes, so app.handle() has none to swap for requests
 * on servers made by app.listen() or with app.serverOptions(). Not in Express
 * 5.3.0. Idea from upstream PR #7555 by Nigro Simone.
 *
 * An app's own `request` and `response` are the prototypes of two real
 * subclasses of Node's: V8 makes the objects of a subclass straight from a
 * layout it keeps, where giving `Reflect.construct` another prototype goes
 * through its runtime for each object (2026-12-28: 1,700 instructions of the
 * 48,000 of a small request).
 */

const http = require('node:http') as typeof import('node:http')

type AnyConstructor = new (...args: any[]) => object

const isPrototypeOf = Object.prototype.isPrototypeOf

/** The class whose objects have each of the prototypes made here. */
const classes = new WeakMap<object, { Base: AnyConstructor; make: AnyConstructor }>()

/**
 * Make `Class`'s prototype what `Object.create(parent)` gives.
 *
 * @private
 */

function adopt<T extends object>(Base: AnyConstructor, Class: AnyConstructor, parent: T, make: Function): T {
  const proto = Class.prototype as { constructor?: unknown }
  delete proto.constructor
  Object.setPrototypeOf(proto, parent)
  make.prototype = proto
  classes.set(proto, { Base, make: make as unknown as AnyConstructor })
  return proto as T
}

type UpgradeCheck = (this: object, req: object) => boolean
type UpgradingServer = import('node:http').Server & {
  shouldUpgradeCallback?: UpgradeCheck
  [noOthers]?: boolean | undefined
}

/** The listeners for requests that don't go to the app. */
const OTHERS = new Set<string | symbol>(['upgrade', 'connect', 'checkContinue', 'checkExpectation'])

/** On a server: whether it has none of OTHERS, which watchListeners() keeps up to date. */
const noOthers = Symbol('express.noOtherListeners')

/** The upgrade checks made by returnsUpgrades(). */
const upgradeChecks = new WeakSet<object>()

/**
 * Whether `server` gives a request that it hands to an 'upgrade' listener Node's own
 * prototype back. Node asks `server.shouldUpgradeCallback` before it does, since
 * 22.21 and 24.9: the first call here puts a check around it.
 *
 * @private
 */

function returnsUpgrades(server: UpgradingServer): boolean {
  const check = server.shouldUpgradeCallback
  if (typeof check !== 'function') return false
  if (upgradeChecks.has(check)) return true

  const own: UpgradeCheck = function shouldUpgradeCallback(req) {
    const upgrades = Reflect.apply(check, this, [req])
    if (upgrades) Object.setPrototypeOf(req, http.IncomingMessage.prototype)
    return upgrades
  }
  upgradeChecks.add(own)
  server.shouldUpgradeCallback = own
  return true
}

/**
 * Whether the server of a new request's socket has a listener for requests that
 * don't go to the app. Node makes `req` before it knows where it goes, and the app's
 * has getters that a listener can't assign to: `req.query = …` in an 'upgrade'
 * listener, as many WebSocket servers have, works on Node's own and throws on it.
 *
 * @private
 */

function hasOtherListeners(socket?: object): boolean {
  const server = (socket as { server?: UpgradingServer | null } | undefined)?.server
  if (server?.[noOthers] === true || typeof server?.listenerCount !== 'function') return false
  if (
    server.listenerCount('connect') > 0 ||
    server.listenerCount('checkContinue') > 0 ||
    server.listenerCount('checkExpectation') > 0
  ) {
    return true
  }
  if (server.listenerCount('upgrade') > 0) return !returnsUpgrades(server)
  watchListeners(server)
  return false
}

/**
 * Remember that `server` has none of the listeners above until it gets one: to ask for
 * all four takes 800 machine instructions, 2% of a small request (Node.js 24).
 *
 * @private
 */

function watchListeners(server: UpgradingServer): void {
  if (server[noOthers] !== undefined) {
    server[noOthers] = true
    return
  }
  const added = (type: string | symbol) => {
    if (OTHERS.has(type)) server[noOthers] = false
  }
  const removed = (_type: string | symbol, listener: unknown) => {
    if (listener !== added) return
    // with server.removeAllListeners(), for one
    server[noOthers] = undefined
    server.off('removeListener', removed)
  }
  Object.defineProperty(server, noOthers, { value: true, writable: true, configurable: true })
  server.on('newListener', added)
  server.on('removeListener', removed)
}

// Each object is checked as it's made: if the app's prototype no longer
// inherits from Node's (its chain was pointed somewhere else, as in the
// "Prototype" section of the overriding guide), a plain Node object is made and
// app.handle() swaps its prototype. Every argument is passed on: Node gives
// `IncomingMessage` the socket alone, and Bun the method and the URL too. The two
// functions below are alike, and apart so that V8 sees one class in each and can
// compile Node's constructor into it.

/** `Object.create(parent)`, for an app's `request`. */
export function requestPrototype<T extends object>(parent: T): T {
  const Base = http.IncomingMessage
  const Class = class IncomingMessage extends Base {}
  const proto = adopt(Base, Class, parent, function IncomingMessage(socket: import('node:net').Socket, ...rest: []) {
    return isPrototypeOf.call(Base.prototype, proto) && !hasOtherListeners(socket)
      ? new Class(socket, ...rest)
      : new Base(socket, ...rest)
  })
  return proto
}

/** `Object.create(parent)`, for an app's `response`. */
export function responsePrototype<T extends object>(parent: T): T {
  const Base = http.ServerResponse as new (req: unknown, options?: unknown) => object
  const Class = class ServerResponse extends Base {}
  const proto = adopt(Base, Class, parent, function ServerResponse(req: unknown, options?: unknown, ...rest: []) {
    return isPrototypeOf.call(Base.prototype, proto)
      ? new Class(req, options, ...rest)
      : new Base(req, options, ...rest)
  })
  return proto
}

/**
 * Return a constructor that makes `Base` objects whose prototype is `proto`.
 *
 * @private
 */

function classFor<T extends Function>(Base: T, proto: object): T
function classFor(Base: Function, proto: object): Function {
  const own = classes.get(proto)
  if (own !== undefined && own.Base === Base) return own.make

  // an app.request or app.response that the app put in the place of its own; the
  // first argument is a socket or, for a response, its request, which has no server
  function WithPrototype(first?: object) {
    const own = isPrototypeOf.call(Base.prototype, proto) && !hasOtherListeners(first)
    return Reflect.construct(Base, arguments, own ? WithPrototype : Base)
  }
  WithPrototype.prototype = proto
  return WithPrototype
}

/** The classes for a server of `app`: see `app.serverOptions()`. */
export function serverClasses(app: { request: object; response: object }) {
  return {
    IncomingMessage: classFor(http.IncomingMessage, app.request),
    ServerResponse: classFor(http.ServerResponse, app.response)
  }
}

// V8 12 (Node 22) keeps no record of a property added to an object whose prototype
// was changed: each one makes a new hidden class, for every request, which none of
// its caches know (`Map::IsDetached` in its map.cc). V8 13 (Node 24) does.
const FORGETS_PROPERTIES = Number.parseInt(process.versions.v8, 10) < 13

const mark: unique symbol = Symbol('express.changePrototype')

/**
 * `Object.setPrototypeOf(obj, proto)` for a `req` or `res`, which gets more
 * properties afterwards. On V8 12, deleting a property that was there before the
 * change makes V8 keep the object's properties in a dictionary, where one more
 * needs no new hidden class.
 */
export function changePrototype(obj: object, proto: object, forgets = FORGETS_PROPERTIES): void {
  const marked = obj as { [mark]?: true }
  if (forgets) marked[mark] = true
  Object.setPrototypeOf(obj, proto)
  if (forgets) delete marked[mark]
}

/** The servers that adoptServer() has looked at. */
const servers = new WeakSet<object>()

/**
 * Let the server that made `req` make its next requests with the app's classes, as
 * one from app.listen() does. This is for `http.createServer(app)`, where nothing
 * tells Node that the server is for an Express app, and only when the app is the
 * server's one 'request' listener by its first request: another one in front of it,
 * or a function that calls the app, would see the difference.
 *
 * Node keeps the two classes under symbols of its own. They are found by what they
 * hold, so a class given to createServer() stays, and where a runtime keeps them
 * somewhere else nothing happens and app.handle() swaps each request's prototypes.
 */
export function adoptServer(req: { socket?: object }, app: { request: object; response: object }): void {
  // null on a socket that isn't a server's, and anything on a made-up request
  const server = (req.socket as { server?: import('node:http').Server | null } | undefined)?.server
  if (typeof server?.listeners !== 'function' || servers.has(server)) return
  servers.add(server)

  const listeners: unknown[] = server.listeners('request')
  if (listeners.length !== 1 || listeners[0] !== app) return

  const { IncomingMessage, ServerResponse } = serverClasses(app)
  const store = server as unknown as Record<symbol, unknown>
  for (const key of Object.getOwnPropertySymbols(server)) {
    if (store[key] === http.IncomingMessage) store[key] = IncomingMessage
    else if (store[key] === http.ServerResponse) store[key] = ServerResponse
  }
}
