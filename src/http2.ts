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
 * itself (`req.signal`) stay Express's, also where the HTTP/2 class has one of
 * that name (Node 27 adds `Http2ServerRequest#signal`).
 *
 * Upstream's take on this is PR #3730 (sogaani, after #3390), which gives the
 * app separate HTTP/2 request and response objects with the same methods.
 *
 * @private
 */

type Http2Module = typeof import('node:http2')

let http2: Http2Module | undefined

/**
 * The headers about an HTTP/1 connection, which HTTP/2's frames replace (RFC 9113
 * section 8.2.2). `Connection` is one too: Node drops it when it's set.
 */
const CONNECTION_HEADERS = new Set([
  'http2-settings',
  'keep-alive',
  'proxy-connection',
  'te',
  'transfer-encoding',
  'upgrade'
])

/** The prototype made for each app prototype, so it is made once. */
const made = new WeakMap<object, object>()

/**
 * Whether `req` comes from Node's HTTP/2 compatibility API. The version alone doesn't
 * tell: a client can write `GET / HTTP/2.0` to an HTTP/1 server, and Node gives 2 for
 * it. Only a request of HTTP/2 has a stream.
 */

function isHttp2(req: { httpVersionMajor?: number; stream?: unknown }): boolean {
  return req.httpVersionMajor === 2 && req.stream !== undefined
}

/**
 * Breaks off a response whose rest can't come, so the client sees that it isn't
 * whole. Over HTTP/1 that takes the end of the connection, by destroying
 * `http1`. An HTTP/2 stream that's destroyed without an error ends as a complete
 * one does (with NO_ERROR), so it's closed with INTERNAL_ERROR (RFC 9113
 * section 7). The other streams of the connection go on.
 */

function breakOff(req: { httpVersionMajor?: number }, res: object, http1: { destroy(): unknown }): void {
  if (isHttp2(req)) {
    ;(res as InstanceType<Http2Module['Http2ServerResponse']>).stream.close(2)
  } else {
    http1.destroy()
  }
}

function requestPrototype(proto: object): object {
  const node = (http2 ??= require('node:http2') as Http2Module)
  const http = require('node:http') as typeof import('node:http')
  const own = require('./request') as typeof import('./request')
  return prototypeFor(proto, own, node.Http2ServerRequest.prototype, [http.IncomingMessage.prototype])
}

function responsePrototype(proto: object): object {
  const node = (http2 ??= require('node:http2') as Http2Module)
  const http = require('node:http') as typeof import('node:http')
  const own = require('./response') as typeof import('./response')
  return prototypeFor(
    proto,
    own,
    node.Http2ServerResponse.prototype,
    [http.ServerResponse.prototype, http.OutgoingMessage.prototype],
    withoutConnectionHeaders
  )
}

/**
 * Lets `setHeader` and `appendHeader` drop the headers about the connection, as
 * Node drops `Connection`. It takes the others and throws for them when the
 * response is sent: a client got no answer to a HEAD request then, and for a
 * file or another stream that's piped, nothing caught it and the process ended.
 * An app that also runs on HTTP/1, or passes on the headers of another server,
 * sets them.
 */

function withoutConnectionHeaders(own: PropertyDescriptorMap): void {
  for (const method of ['setHeader', 'appendHeader']) {
    const descriptor = own[method] as PropertyDescriptor
    const node = descriptor.value as (this: unknown, name: string, value: unknown) => unknown
    descriptor.value = function (this: unknown, name: string, value: unknown) {
      if (typeof name === 'string' && CONNECTION_HEADERS.has(name.trim().toLowerCase())) return
      return node.call(this, name, value)
    }
  }
}

/**
 * The prototype for HTTP/2 requests (or responses) of the app whose
 * prototype is `proto`: `http2Proto`'s own members over `proto`, but for those
 * that `expressProto` defines, with the members of `http1Protos` that
 * `http2Proto` lacks covered. `change` can replace some of `http2Proto`'s.
 */

function prototypeFor(
  proto: object,
  expressProto: object,
  http2Proto: object,
  http1Protos: object[],
  change?: (own: PropertyDescriptorMap) => void
): object {
  let layer = made.get(proto)
  if (layer !== undefined) return layer

  const own: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(http2Proto)
  for (const key of Reflect.ownKeys(expressProto)) delete own[key]
  change?.(own)
  layer = Object.create(proto, own) as object
  const inherited = Object.getPrototypeOf(http2Proto) as object

  for (const http1Proto of http1Protos) {
    for (const key of Reflect.ownKeys(http1Proto)) {
      // skipped when the app's prototypes define it below the HTTP/1 class
      if (Object.hasOwn(own, key) || holder(proto, key) !== http1Proto) continue
      const from = holder(inherited, key)
      Object.defineProperty(
        layer,
        key,
        from !== undefined
          ? (Object.getOwnPropertyDescriptor(from, key) as PropertyDescriptor)
          : { configurable: true, enumerable: false, value: undefined, writable: true }
      )
    }
  }

  made.set(proto, layer)
  return layer
}

/** `from`, or the first of its prototypes, that has `key` of its own. */

function holder(from: object, key: PropertyKey): object | undefined {
  for (let o: object | null = from; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    if (Object.hasOwn(o, key)) return o
  }
  return undefined
}

export { breakOff, isHttp2, requestPrototype, responsePrototype }
