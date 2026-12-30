/*!
 * express
 * MIT Licensed
 */

'use strict'

/**
 * `app.request` and `app.response`, the prototypes an app gives `req` and
 * `res`, made when something first reads them. Express 5.3.0 makes both with
 * the app.
 *
 * An app mounted in another needs them only for what it adds to them. One that
 * nobody has read has nothing added, so app.handle() can tell without looking
 * at their properties, which took V8 about 4,000 instructions of the 47,000 of
 * a small request (2026-12-29).
 */

import type { Application } from './application'
import type { Request } from './request'
import type { ExpressResponse } from './response'

// what the prototypes of every app inherit from until it is mounted
const base = { request: require('./request') as Request, response: require('./response') as ExpressResponse }
const { requestPrototype, responsePrototype } = require('./server-classes') as typeof import('./server-classes')

const { isPrototypeOf } = Object.prototype

/** The apps whose prototypes nothing has read, each with the app it is mounted in. */
const unread = new WeakMap<Application, Application | null>()

/** Give `app` its `request` and `response`. */
export function definePrototypes(app: Application): void {
  const own = {} as Pick<Application, 'request' | 'response'>
  unread.set(app, null)
  defineLazy('request')
  defineLazy('response')

  function defineLazy(name: 'request' | 'response') {
    Object.defineProperty(app, name, {
      configurable: true,
      enumerable: true,
      get: function getPrototype() {
        make()
        return own[name]
      },
      set: function setPrototype(this: Application, value: unknown) {
        make()
        define(this, name, value)
      }
    })
  }

  // both become plain properties, as in Express 5.3.0. A tool's own
  // Object.setPrototypeOf may read them while they are made: undefined, then
  function make() {
    const parent = unread.get(app)
    if (parent === undefined) return
    unread.delete(app)
    own.request = define(requestPrototype(base.request), 'app', app)
    own.response = define(responsePrototype(base.response), 'app', app)
    define(app, 'request', own.request)
    define(app, 'response', own.response)
    if (parent !== null) inherit(app, parent)
  }
}

/** Make the prototypes of `app` inherit from those of `parent`, which it was mounted in. */
export function inheritPrototypes(app: Application, parent: Application): void {
  if (unread.has(app)) unread.set(app, parent)
  else inherit(app, parent)
}

/** Whether nothing has read the prototypes of `app`. */
export function isUnread(app: Application): boolean {
  return unread.has(app)
}

/**
 * Whether `req` and `res` have what the prototypes of `app` would give them, but
 * for `app` itself: neither those nor the caller's hold anything else that the
 * other's don't. So it is for an app mounted in the caller, in one of its
 * routers, or called by a function of it, until something is added to one.
 */
export function addsNothing(app: Application, reqProto: object | null, resProto: object | null): boolean {
  let at: Pick<Application, 'request' | 'response'> = app
  let parent = unread.get(app)
  while (parent) {
    at = parent
    parent = unread.get(parent)
  }
  // nothing has read it, and it isn't mounted
  if (parent === null) at = base
  return differInApp(at.request, reqProto) && differInApp(at.response, resProto)
}

function differInApp(proto: object, caller: object | null): boolean {
  let shared = proto
  while (shared !== caller && !isPrototypeOf.call(shared, caller!)) {
    if (!holdsOnlyApp(shared)) return false
    shared = Object.getPrototypeOf(shared)
  }
  for (let at = caller; at !== shared; at = Object.getPrototypeOf(at)) {
    if (!holdsOnlyApp(at!)) return false
  }
  return true
}

function holdsOnlyApp(proto: object): boolean {
  return Reflect.ownKeys(proto).length === 1 && Object.hasOwn(proto, 'app')
}

function inherit(app: Application, parent: Application): void {
  Object.setPrototypeOf(app.request, parent.request)
  Object.setPrototypeOf(app.response, parent.response)
}

function define<T extends object>(object: T, name: string, value: unknown): T {
  return Object.defineProperty(object, name, { configurable: true, enumerable: true, writable: true, value })
}
