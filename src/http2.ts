/*!
 * express
 * MIT Licensed
 */

/**
 * Not in Express 5.3.0: requests from Node's HTTP/2 compatibility API
 * (`http2.createServer(app)`, `http2.createSecureServer(options, app)`).
 *
 * Express gives each request its app's `request` and `response` prototypes,
 * which inherit from `http.IncomingMessage` and `http.ServerResponse`. An
 * `Http2ServerRequest` and `Http2ServerResponse` keep their own members
 * (`url`, `method`, `headers`, `writeHead`, `end` and the rest) on their
 * classes' prototypes, which that would take away. So an HTTP/2 request
 * gets, in place of the app's prototype, a prototype made from it: one that
 * inherits from the app's (so members added to `app.request` later still
 * show) and carries the HTTP/2 class's own members above it. The HTTP/1
 * members that the HTTP/2 class doesn't have (`_dump`, `_destroy`,
 * `_storeHeader` and the like, which would act on the shared session socket)
 * are covered with the HTTP/2 class's inherited ones, or with `undefined`,
 * so they act as on a plain `Http2ServerRequest`. Members Express defines
 * itself (`req.signal`) stay Express's.
 *
 * Upstream's take on this is PR #3730 (sogaani, after #3390), which gives the
 * app separate HTTP/2 request and response objects with the same methods.
 *
 * @private
 */

type Http2Module = typeof import('node:http2')

let http2: Http2Module | undefined

/** The prototype made for each app prototype, so it is made once. */
const made = new WeakMap<object, object>()

/**
 * Whether `req` comes from Node's HTTP/2 compatibility API: its class's
 * `httpVersionMajor` getter gives 2, where an HTTP/1 request's own property
 * is 1 (also on an HTTP/2 server with `allowHTTP1: true`).
 */

function isHttp2(req: { httpVersionMajor?: number }): boolean {
  return req.httpVersionMajor === 2
}

function requestPrototype(proto: object): object {
  const node = (http2 ??= require('node:http2') as Http2Module)
  const http = require('node:http') as typeof import('node:http')
  return prototypeFor(proto, node.Http2ServerRequest.prototype, [http.IncomingMessage.prototype])
}

function responsePrototype(proto: object): object {
  const node = (http2 ??= require('node:http2') as Http2Module)
  const http = require('node:http') as typeof import('node:http')
  return prototypeFor(proto, node.Http2ServerResponse.prototype, [
    http.ServerResponse.prototype,
    http.OutgoingMessage.prototype
  ])
}

/**
 * The prototype for HTTP/2 requests (or responses) of the app whose
 * prototype is `proto`: `http2Proto`'s own members over `proto`, with the
 * members of `http1Protos` that `http2Proto` lacks covered.
 */

function prototypeFor(proto: object, http2Proto: object, http1Protos: object[]): object {
  let layer = made.get(proto)
  if (layer !== undefined) return layer

  const own = Object.getOwnPropertyDescriptors(http2Proto)
  layer = Object.create(proto, own) as object
  const inherited = Object.getPrototypeOf(http2Proto) as object

  for (const http1Proto of http1Protos) {
    for (const key of Reflect.ownKeys(http1Proto)) {
      if (Object.hasOwn(own, key) || Object.hasOwn(layer, key) || definedBelow(proto, http1Proto, key)) continue
      Object.defineProperty(
        layer,
        key,
        find(inherited, key) ?? { configurable: true, enumerable: false, value: undefined, writable: true }
      )
    }
  }

  made.set(proto, layer)
  return layer
}

/** Whether a prototype from `from` down to (not including) `to` has `key`. */

function definedBelow(from: object, to: object, key: PropertyKey): boolean {
  for (let o: object | null = from; o !== null && o !== to; o = Object.getPrototypeOf(o) as object | null) {
    if (Object.hasOwn(o, key)) return true
  }
  return false
}

/** `key`'s descriptor on `from` or the first of its prototypes that has it. */

function find(from: object, key: PropertyKey): PropertyDescriptor | undefined {
  for (let o: object | null = from; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    const descriptor = Object.getOwnPropertyDescriptor(o, key)
    if (descriptor !== undefined) return descriptor
  }
  return undefined
}

export { isHttp2, requestPrototype, responsePrototype }
