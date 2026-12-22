/*!
 * router
 * MIT Licensed
 */

'use strict'

/**
 * Not in upstream (router 2.2.0, 2.3.0): which HTTP methods get a helper of
 * their own (pillarjs/router#129). Express 6.x (MIGRATING-6.md).
 */

import type { HelperMethod, HttpMethod } from './route'

const { METHODS } = require('node:http') as typeof import('node:http')

/** The HTTP methods Node supports, in lower case: what `method()` takes. */
export const methods = METHODS.map((method) => method.toLowerCase()) as HttpMethod[]

/**
 * The methods with a helper on routes, routers and apps (`route.get()`,
 * `router.post()`, `app.put()`, ...): those HTTP itself defines (RFC 9110)
 * that reach a request handler (Node hands CONNECT to the server's 'connect'
 * event instead), PATCH (RFC 5789) and QUERY, in `http.METHODS` order (which
 * is alphabetical), as Express 5 added its helpers; QUERY even on a Node.js
 * whose `http.METHODS` lacks it. Every other method goes through `method()`.
 * Express 5 had a helper for each method Node supports, and `bind` replaced
 * Function.prototype.bind on apps and routers.
 */
export const helperMethods: HelperMethod[] = [
  'delete',
  'get',
  'head',
  'options',
  'patch',
  'post',
  'put',
  'query',
  'trace'
]
