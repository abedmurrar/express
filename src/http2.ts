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

const { validateHeaderName, validateHeaderValue } = require('node:http') as typeof import('node:http')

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

/**
 * The names of common headers, as they're usually written and as HTTP/2 sends them.
 * Node makes a name lower-case each time it's used, which is a new string that V8 has
 * to look up among all it knows. A name that is lower-case already stays the same one.
 */
const LOWER_CASE = new Map(
  [
    'Accept-Ranges',
    'Access-Control-Allow-Origin',
    'Cache-Control',
    'Content-Encoding',
    'Content-Length',
    'Content-Security-Policy',
    'Content-Type',
    'ETag',
    'Last-Modified',
    'Location',
    'Set-Cookie',
    'Transfer-Encoding',
    'Vary',
    'X-Content-Type-Options'
  ].map((name) => [name, name.toLowerCase()])
)

type Http2Class = new (...args: any[]) => object
type Http2Stream = { session?: { server?: import('node:events').EventEmitter } }

/**
 * The class made for each app prototype, so it is made once. Its prototype is what
 * `app.handle()` gives a request that a server without the class has made.
 */
const made = new WeakMap<object, Http2Class>()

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

function requestClass(proto: object): Http2Class {
  const node = (http2 ??= require('node:http2') as Http2Module)
  const http = require('node:http') as typeof import('node:http')
  const own = require('./request') as typeof import('./request')
  const Class = class Http2ServerRequest extends node.Http2ServerRequest {}
  return classFor(Class, proto, own, node.Http2ServerRequest.prototype, [http.IncomingMessage.prototype], keepPeer)
}

function responseClass(proto: object): Http2Class {
  const node = (http2 ??= require('node:http2') as Http2Module)
  const http = require('node:http') as typeof import('node:http')
  const own = require('./response') as typeof import('./response')
  const Class = class Http2ServerResponse extends node.Http2ServerResponse {}
  return classFor(
    Class,
    proto,
    own,
    node.Http2ServerResponse.prototype,
    [http.ServerResponse.prototype, http.OutgoingMessage.prototype],
    asMiddlewareExpects
  )
}

/**
 * The `app.request` or `app.response` that `proto` was made from, when it was made
 * here, and else `proto` itself.
 */
function appPrototype(proto: object | null): object | null {
  const below = proto && (Object.getPrototypeOf(proto) as object | null)
  return below && made.get(below)?.prototype === proto ? below : proto
}

/** The prototype for the HTTP/2 requests of an app whose `request` is `proto`. */
function requestPrototype(proto: object): object {
  return (made.get(proto) ?? requestClass(proto)).prototype as object
}

/** The prototype for the HTTP/2 responses of an app whose `response` is `proto`. */
function responsePrototype(proto: object): object {
  return (made.get(proto) ?? responseClass(proto)).prototype as object
}

/**
 * Whether the server has a listener for requests that don't go to the app, which gets
 * Node's own then: the app's has getters that it can't assign to, such as `req.query`.
 */

function hasOtherListeners(stream: Http2Stream): boolean {
  const server = stream.session?.server
  return (
    server !== undefined &&
    (server.listenerCount('connect') > 0 ||
      server.listenerCount('checkContinue') > 0 ||
      server.listenerCount('checkExpectation') > 0)
  )
}

/**
 * The classes for an HTTP/2 server of `app`, which make `req` and `res` with its
 * prototypes, so app.handle() has none to change: see `app.serverOptions()`. They
 * load `node:http2` with the first request, when the server has loaded it already,
 * and not for an app without HTTP/2.
 */

function http2Classes(app: { request: object; response: object }) {
  const Request = function Http2ServerRequest(stream: Http2Stream, ...rest: unknown[]) {
    if (hasOtherListeners(stream)) return Reflect.construct(require('node:http2').Http2ServerRequest, arguments)
    return new (made.get(app.request) ?? requestClass(app.request))(stream, ...rest)
  }
  const Response = function Http2ServerResponse(stream: Http2Stream, ...rest: unknown[]) {
    return new (made.get(app.response) ?? responseClass(app.response))(stream, ...rest)
  }
  return {
    Http2ServerRequest: Request as unknown as Http2Module['Http2ServerRequest'],
    Http2ServerResponse: Response as unknown as Http2Module['Http2ServerResponse']
  }
}

/** What `req.socket` says of the connection, read once for each. */
const kPeer = Symbol('express.peer')
const PEER = ['remoteAddress', 'remotePort', 'remoteFamily', 'localAddress', 'localPort', 'encrypted'] as const

type Session = { socket: import('node:tls').TLSSocket; [kPeer]?: PropertyDescriptorMap }
type Http2Request = {
  headers: import('node:http2').IncomingHttpHeaders
  stream: { session?: Session }
  [kPeer]?: PropertyDescriptorMap
}

/**
 * Prepares a request for the first app that gets it. Its host goes in `req.headers.host`
 * too, where `req.get('host')` and middleware look for it. An HTTP/2 client sends it as
 * `:authority`, which counts when there is a `Host` too (RFC 9113 section 8.3.1), so
 * nobody can read two hosts. And the address of the client stays for `keepPeer()`.
 */
function prepare(request: object): void {
  const req = request as Http2Request
  const { headers, stream } = req
  const authority = headers[':authority']
  if (authority) headers.host = authority
  const { session } = stream
  if (session) req[kPeer] = session[kPeer] ??= peerOf(session)
}

function peerOf({ socket }: Session): PropertyDescriptorMap {
  return Object.fromEntries(
    PEER.map((key) => [key, { configurable: true, enumerable: true, value: socket[key], writable: true }])
  )
}

/**
 * Lets `req.socket` keep the address of the client. Node takes the connection from a
 * stream before the response's `'finish'` and `'close'`, where a logger reads `req.ip`
 * and `req.protocol`: they were `undefined` and `http` there, also over TLS.
 */
function keepPeer(own: PropertyDescriptorMap): void {
  const socket = own.socket as PropertyDescriptor
  const node = socket.get as (this: unknown) => object
  socket.get = function (this: Http2Request) {
    const ofStream = node.call(this)
    const peer = this[kPeer]
    return this.stream.session || !peer ? ofStream : (Object.create(ofStream, peer) as object)
  }
}

/**
 * Makes Node's own checks of a header, which it makes over HTTP/1 only, and throws the
 * same errors. Over HTTP/2 it sends a line break in a value as it is, for a proxy that
 * speaks HTTP/1 with the client to make two headers of. A name that isn't allowed cut
 * the answer off, and ended the process when it was a trailer's.
 */
function checkHeader(name: unknown, value: unknown): void {
  // Node refuses another type itself
  if (typeof name !== 'string') return
  // over HTTP/2 a name can have spaces around it
  if (!LOWER_CASE.has(name)) validateHeaderName(name.trim())
  validateHeaderValue(name, value as string)
}

/** The same for an object of headers, a list of names and values, or a list of pairs. */
function checkHeaders(headers: unknown): void {
  if (typeof headers !== 'object' || headers === null) return
  const list = !Array.isArray(headers)
    ? Object.entries(headers).flat()
    : Array.isArray(headers[0])
      ? headers.flat()
      : headers
  for (let i = 1; i < list.length; i += 2) checkHeader(list[i - 1], list[i])
}

/**
 * Lets `setHeader` and `appendHeader` drop the headers about the connection, as
 * Node drops `Connection`. It takes the others and throws for them when the
 * response is sent: a client got no answer to a HEAD request then, and for a
 * file or another stream that's piped, nothing caught it and the process ended.
 * An app that also runs on HTTP/1, or passes on the headers of another server,
 * sets them.
 *
 * And adds `_implicitHeader()`, which sends the headers in Node's HTTP/1 response:
 * express-session calls it for every answer. `end(chunk)` doesn't call a `write()`
 * that middleware replaced, as in HTTP/1: one that keeps or counts the body in both
 * got the chunk twice.
 *
 * And has every header checked as over HTTP/1: see `checkHeader()`.
 */

function asMiddlewareExpects(own: PropertyDescriptorMap): void {
  own._implicitHeader = {
    configurable: true,
    enumerable: false,
    writable: true,
    value: function _implicitHeader(this: import('node:http2').Http2ServerResponse) {
      if (!this.headersSent) this.writeHead(this.statusCode)
    }
  }
  const end = own.end as PropertyDescriptor
  const nodeEnd = end.value as (this: unknown, ...args: unknown[]) => unknown
  const nodeWrite = (own.write as PropertyDescriptor).value as (this: unknown, ...args: unknown[]) => unknown
  end.value = function (this: import('node:http2').Http2ServerResponse, ...args: unknown[]) {
    const [chunk, encoding] = args
    const replaced = this.write !== nodeWrite && chunk != null && typeof chunk !== 'function'
    if (!replaced || this.writableEnded || this.stream.destroyed) return nodeEnd.apply(this, args)
    // the two steps of Node's own end()
    nodeWrite.call(this, chunk, typeof encoding === 'function' ? undefined : encoding)
    return nodeEnd.call(
      this,
      args.find((arg) => typeof arg === 'function')
    )
  }
  for (const method of ['setHeader', 'appendHeader']) {
    const descriptor = own[method] as PropertyDescriptor
    const node = descriptor.value as (this: unknown, name: string, value: unknown) => unknown
    descriptor.value = function (this: unknown, name: string, value: unknown) {
      const lower = LOWER_CASE.get(name) ?? (typeof name === 'string' ? name.trim().toLowerCase() : name)
      if (CONNECTION_HEADERS.has(lower)) return
      checkHeader(name, value)
      return node.call(this, lower, value)
    }
  }
  const checks = {
    setTrailer: checkHeader,
    writeHead: (_status: unknown, message: unknown, headers: unknown) => checkHeaders(headers ?? message),
    // Node checks the link itself
    writeEarlyHints: (hints: object) => checkHeaders({ ...hints, link: '' })
  }
  for (const [method, check] of Object.entries(checks) as [string, (...args: unknown[]) => void][]) {
    const descriptor = own[method] as PropertyDescriptor
    const node = descriptor.value as (this: unknown, ...args: unknown[]) => unknown
    descriptor.value = function (this: unknown, ...args: unknown[]) {
      check(...args)
      return node.apply(this, args)
    }
  }
  for (const method of ['getHeader', 'hasHeader', 'removeHeader']) {
    const descriptor = own[method] as PropertyDescriptor
    const node = descriptor.value as (this: unknown, name: string) => unknown
    descriptor.value = function (this: unknown, name: string) {
      return node.call(this, LOWER_CASE.get(name) ?? name)
    }
  }
}

/**
 * Makes `Class` the class for HTTP/2 requests (or responses) of the app whose
 * prototype is `proto`. Its prototype has `http2Proto`'s own members over `proto`,
 * but for those that `expressProto` defines, with the members of `http1Protos` that
 * `http2Proto` lacks covered. `change` can replace some of `http2Proto`'s.
 */

function classFor(
  Class: Http2Class,
  proto: object,
  expressProto: object,
  http2Proto: object,
  http1Protos: object[],
  change?: (own: PropertyDescriptorMap) => void
): Http2Class {
  const own: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(http2Proto)
  for (const key of Reflect.ownKeys(expressProto)) delete own[key]
  change?.(own)
  const layer = Class.prototype as object
  Object.setPrototypeOf(layer, proto)
  Object.defineProperties(layer, own)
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

  made.set(proto, Class)
  return Class
}

/** `from`, or the first of its prototypes, that has `key` of its own. */

function holder(from: object, key: PropertyKey): object | undefined {
  for (let o: object | null = from; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    if (Object.hasOwn(o, key)) return o
  }
  return undefined
}

export { appPrototype, breakOff, http2Classes, isHttp2, prepare, requestPrototype, responsePrototype }
