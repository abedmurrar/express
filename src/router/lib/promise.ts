/*!
 * Not in router 2.2.0. On the 6.x line, replaces the `is-promise` package
 * (pillarjs/router#136, #137).
 * MIT Licensed
 */

import { types } from 'node:util'

/**
 * Whether a handler, error handler or parameter callback returned a native
 * promise, which the router waits for. Other thenables are not awaited
 * (MIGRATING-6.md, "Only native promises are awaited").
 *
 * `util.types.isPromise` is true for a promise from any realm (a `vm` context
 * such as Jest's) and for a Promise subclass, and false for an object that
 * only inherits `Promise.prototype`, where pillarjs/router#137's
 * `instanceof Promise` gets the first wrong and the last right. The `typeof`
 * check keeps the usual return value, `undefined`, off the native call.
 *
 * @private
 */
export function isPromise(value: unknown): value is Promise<unknown> {
  return typeof value === 'object' && value !== null && types.isPromise(value)
}
