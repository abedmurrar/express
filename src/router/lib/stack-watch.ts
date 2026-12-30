/*!
 * router
 * MIT Licensed
 */

/**
 * Not in router 2.2.0: whether anything outside the router has had its stack in
 * hand.
 *
 * The path index (lib/path-index.ts) skips the layers a path can't match, and may
 * only skip a layer that is as it was when the index was made: a changed one could
 * be an auth check for this path. Looking at each skipped layer on every request
 * takes longer with every route. As long as nothing outside the router has read
 * `router.stack`, nothing can have changed it or a layer in it, and there is
 * nothing to look at.
 *
 * So `router.stack` is a Proxy of the array that the router uses itself. It reads
 * and changes as that array does, and prints as it too, except on Node.js 26, which
 * writes `Proxy([ ... ])`. Once something is read or changed through
 * it, the router looks at every layer it skips again, for good: a layer can be kept
 * and changed at any time.
 *
 * @private
 */

import type { Layer } from './layer'

/** Where a router keeps its watch. Not enumerable, so the router prints as before. */
const stackWatch = Symbol('stackWatch')

class StackWatch implements ProxyHandler<Layer[]> {
  /** The stack itself, for the router. */
  readonly layers: Layer[] = []
  /** What `router.stack` is. */
  readonly shown: Layer[] = new Proxy(this.layers, this)
  /** Whether anything outside the router has had a layer, or changed the stack. */
  touched = false
  /** The router itself: a tool's copy of it can have its `stack` and this watch too. */
  readonly router: object
  /** The paths it has routers mounted at, and whether two are at the same one. */
  readonly mounts = new Set<unknown>()
  sharedMount = false

  constructor(router: object) {
    this.router = router
  }

  // Each way to a layer or to a change ends in one of these four: a push, for
  // one, gets `push` and `length` and then defines two properties.

  get(layers: Layer[], key: PropertyKey): unknown {
    this.touched = true
    return Reflect.get(layers, key)
  }

  getOwnPropertyDescriptor(layers: Layer[], key: PropertyKey): PropertyDescriptor | undefined {
    this.touched = true
    return Reflect.getOwnPropertyDescriptor(layers, key)
  }

  defineProperty(layers: Layer[], key: PropertyKey, descriptor: PropertyDescriptor): boolean {
    this.touched = true
    return Reflect.defineProperty(layers, key, descriptor)
  }

  deleteProperty(layers: Layer[], key: PropertyKey): boolean {
    this.touched = true
    return Reflect.deleteProperty(layers, key)
  }
}

interface Watched {
  stack: Layer[]
  [stackWatch]?: StackWatch
}

/** The methods of a layer as lib/layer.ts defines them, which sets them here. */
const layerMethods: Partial<Pick<Layer, 'handleError' | 'handleRequest' | 'match'>> = {}

/** Whether a tool has put its own method in place of one of them: it is called with a layer as its `this`. */
function methodReplaced(proto: Layer): boolean {
  return (
    proto.handleRequest !== layerMethods.handleRequest ||
    proto.handleError !== layerMethods.handleError ||
    proto.match !== layerMethods.match
  )
}

/** Each watch by what `router.stack` is, for a router that was given another router's stack. */
const watches = new WeakMap<Layer[], StackWatch>()

/** Give `router` its empty stack. */
function watchStack(router: object): void {
  const watch = new StackWatch(router)
  watches.set(watch.shown, watch)
  Object.defineProperty(router, stackWatch, { value: watch })
  ;(router as Watched).stack = watch.shown
}

/** The watch over `router.stack`, or undefined when the app has put an array of its own there. */
function watchOf(router: { stack: Layer[] }): StackWatch | undefined {
  const { stack, [stackWatch]: watch } = router as Watched
  return watch !== undefined && watch.shown === stack ? watch : watches.get(stack)
}

/** The layers of `router`, for the router's own code: reading them here doesn't count. */
function layersOf(router: { stack: Layer[] }): Layer[] {
  const watch = watchOf(router)
  return watch === undefined ? router.stack : watch.layers
}

export type { StackWatch }
export { layerMethods, layersOf, methodReplaced, watchOf, watchStack }
