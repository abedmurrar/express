/*!
 * router
 * MIT Licensed
 */

'use strict'

/**
 * Not in upstream (router 2.2.0, 2.3.0): give an existing router other
 * `caseSensitive`, `strict` and `strictMount` options. Express 6.x calls it
 * when it mounts an app whose router already exists, so the routes the app
 * added before it was mounted follow the routing settings it inherits
 * (MIGRATING-6.md), as the routes it adds afterwards do.
 */

import type { Router } from '../index'
import type { LayerConstructor } from './layer'

const Layer = require('./layer') as LayerConstructor
const { layersOf } = require('./stack-watch') as typeof import('./stack-watch')

/** The router options that routing settings give. */
export interface RoutingOptions {
  caseSensitive: boolean
  strict: boolean
  strictMount: boolean
}

/**
 * Give `router` the options, building the matchers of each of its layers
 * again when `caseSensitive` or `strict` changes, with the options use() and
 * route() build them with. The layers keep their identity, handle, route and
 * every other property. The matchers are built from `rawPath`, as router 2.3.0
 * builds them: a nested path array matches the same paths, flattened.
 *
 * @param {Router} router
 * @param {object} options
 * @private
 */

export function configureRouter(router: Router, options: RoutingOptions): void {
  const rematch = router.caseSensitive !== options.caseSensitive || router.strict !== options.strict

  if (!rematch && (router.strictMount === true) === options.strictMount) return

  router.caseSensitive = options.caseSensitive
  router.strict = options.strict

  // as the Router constructor: an own property only when it is on
  if (options.strictMount) {
    router.strictMount = true
  } else {
    delete router.strictMount
  }

  if (rematch) {
    for (const layer of layersOf(router) as Array<InstanceType<typeof Layer> | undefined>) {
      // a hole, after `delete router.stack[i]`
      if (layer === undefined) continue

      const route = layer.route !== undefined
      const fresh = new Layer(
        layer.rawPath,
        { sensitive: options.caseSensitive, strict: route && options.strict, end: route },
        layer.handle
      )

      layer.matchers = fresh.matchers
      layer.rawMatchers = fresh.rawMatchers
    }
  }
}
