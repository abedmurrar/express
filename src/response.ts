/*!
 * express
 * Copyright(c) 2009-2013 TJ Holowaychuk
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @private
 */

import { Buffer } from 'node:buffer'
import type { CreateHttpErrorModule } from './http-errors'
import type { ServerResponse } from 'node:http'
import type { CookieSerializeOptions } from './cookie'
import type { Application } from './application'
import type { OnFinished } from './on-finished'
import type { Request } from './request'
import type { SendFunction, SendStream } from './send'
import type { ETagFunction, OwnETagFunction } from './utils'

const contentDisposition = require('./content-disposition') as typeof import('./content-disposition')
const createError = require('./http-errors') as CreateHttpErrorModule
const encodeUrl = require('./encodeurl') as typeof import('./encodeurl')
const escapeHtml = require('./escape-html') as typeof import('./escape-html')
const http = require('node:http') as typeof import('node:http')
const isAnyArrayBuffer = (require('node:util') as typeof import('node:util')).types.isAnyArrayBuffer
// 6.x: native promises only, as the router waits for (MIGRATING-6.md)
const { isPromise } = require('./router/lib/promise') as typeof import('./router/lib/promise')
const onFinished = require('./on-finished') as OnFinished
const path = require('node:path') as typeof import('node:path')
const pathIsAbsolute = (require('node:path') as typeof import('node:path')).isAbsolute
const sign = (require('./cookie-signature') as typeof import('./cookie-signature')).sign
const normalizeType = (require('./utils') as typeof import('./utils')).normalizeType
const normalizeTypes = (require('./utils') as typeof import('./utils')).normalizeTypes
const setCharset = (require('./utils') as typeof import('./utils')).setCharset
const mimeContentType = (require('./utils') as typeof import('./utils')).mimeContentType
const { deprecate, remember } = require('./utils') as typeof import('./utils')
const { etag: strongETag, wetag: weakETag } = require('./utils') as typeof import('./utils')
const cookie = require('./cookie') as typeof import('./cookie')
const send = require('./send') as SendFunction
const { withCode } = require('./error-code') as typeof import('./error-code')
const extname = path.extname
const resolve = path.resolve
const basename = path.basename
const vary = require('./vary') as typeof import('./vary')
const { canSendWhole, sendRedirect, sendWhole } = require('./whole-response') as typeof import('./whole-response')

/**
 * Not in Express 5.3.0: whether the res.send(object) deprecation has
 * printed, so later calls skip building its message. It prints once per
 * process, as every deprecation does (utils.deprecate).
 * @private
 */

let warnedSendJson = false

/**
 * res.json(body), for res.send() given a value it sends as JSON, with a
 * deprecation (once per process): it keeps working (#2249). Not in Express
 * 5.3.0. A function of its own rather than a branch in res.send, which runs
 * on every response: code added to res.send changed how V8 optimized it
 * (0.1% to 0.3% more instructions per request in every scenario).
 * @private
 */

function sendJson(res: ExpressResponse, body: unknown): ExpressResponse {
  if (!warnedSendJson) {
    warnedSendJson = true
    deprecate('EXPRESS_DEP_SEND_JSON', 'res.send(' + typeof body + '): Use res.json(' + typeof body + ') instead')
  }
  return res.json(body)
}

/**
 * The Content-Type that res.type(), res.format(), res.json() and res.jsonp()
 * set: `type` with the charset its MIME type has, as Express 5's
 * res.set('Content-Type') added it. On 6.x, res.set itself sets the value as
 * given (#7145; MIGRATING-6.md). Every caller passes a type with a "/", for
 * which mime-types' contentType never gives false (it does only for an empty
 * value or an extension it can't look up): res.type looks an extension up
 * first, and res.format only sends a key that req.accepts picked, which
 * normalizeType has made a type. utils.mimeContentType remembers each value.
 * @private
 */

function contentTypeOf(type: string): string {
  return mimeContentType(type) as string
}

/** Node's own methods, which `ServerResponse` inherits: see res.send and typedByJson. @private */
const { end: nodeEnd, getHeader: nodeGetHeader, setHeader: nodeSetHeader } = http.OutgoingMessage.prototype

/** A header value, as `setHeader` takes it. */
export type HeaderValue = number | string | readonly string[]

/** The `next` function the router puts on `req`. */
export type NextFunction = (err?: unknown) => void

/** A `res.format` handler. */
export type FormatHandler = (req: Request, res: ExpressResponse, next: NextFunction) => void

/** The `res.sendFile` and `res.download` callback. */
export type SendFileCallback = (err?: NodeJS.ErrnoException) => void

/** The `res.render` and `app.render` callback. */
export type RenderCallback = (err: Error | null | undefined, html?: string) => void

/**
 * `res.sendFile` options. The ones response.ts reads are listed; the others
 * pass through to `send`.
 */
export interface SendFileOptions {
  root?: string
  headers?: Record<string, HeaderValue>
  etag?: boolean
  [option: string]: unknown
}

/**
 * `res.cookie` options: the `cookie` package's, plus `signed`, and `expires: 0`
 * for a Max-Age without Expires (#5150).
 */
export interface CookieOptions extends Omit<CookieSerializeOptions, 'expires'> {
  expires?: Date | 0 | undefined
  signed?: boolean | undefined
}

/** `res.render` options, which become the view's locals. */
export interface RenderOptions {
  _locals?: Record<string, unknown>
  [local: string]: unknown
}

/**
 * The Express response: Node's `ServerResponse` with the helpers below.
 * Parameters are as loose as the JavaScript accepts, and each method narrows
 * them the way the JavaScript does.
 */
export interface ExpressResponse extends ServerResponse<Request> {
  app: Application
  /** The request, set by the application. */
  req: Request
  locals: Record<string, unknown>
  status(code: unknown): this
  links(links: Record<string, string | string[]>): this
  send(body?: unknown): this
  json(obj?: unknown): this
  jsonp(obj?: unknown): this
  sendStatus(statusCode: number): this
  sendFile(path: unknown, options?: SendFileOptions | SendFileCallback, callback?: SendFileCallback): void
  download(
    path: string,
    filename?: string | SendFileOptions | SendFileCallback | null,
    options?: SendFileOptions | SendFileCallback | null,
    callback?: SendFileCallback
  ): void
  type(type: string): this
  contentType(type: string): this
  format(obj: Record<string, FormatHandler>): this
  attachment(filename?: string): this
  append(field: string, val: string | string[]): this
  header(field: string, val: unknown): this
  header(fields: Record<string, unknown>): this
  set(field: string, val: unknown): this
  set(fields: Record<string, unknown>): this
  get(field: string): number | string | string[] | undefined
  clearCookie(name: string, options?: CookieOptions): this
  cookie(name: string, value: unknown, options?: CookieOptions): this
  location(url: string | URL): this
  redirect(url: unknown): void
  redirect(status: unknown, url: unknown): void
  vary(field: string | string[]): this
  render(view: string, options?: RenderOptions | RenderCallback, callback?: RenderCallback): void
}

/**
 * The messages of the ERR_HTTP_HEADERS_SENT errors named below, as Node
 * threw them.
 * @private
 */

const headersSentMessages = new WeakMap<Error, string>()

/**
 * Names the Express method in Node's ERR_HTTP_HEADERS_SENT error, which
 * otherwise only says "Cannot set headers after they are sent to the client"
 * (expressjs/express#7560). Only the message changes: the error is the same
 * object, with the same class, code and stack frames, thrown from the same
 * place. Each method that can set a header calls this from a catch block,
 * so nothing runs unless something threw, and the outermost call wins: the
 * method the app called (res.json(), not the res.set() inside it). Any
 * other error is returned untouched.
 *
 * Not in Express 5.3.0.
 * @private
 */

function headersSent(err: unknown, method: string): unknown {
  const error = err as NodeJS.ErrnoException | null | undefined
  // Not `instanceof Error`: Jest runs Express in a context of its own, where
  // Node's errors aren't instances of `Error`.
  if (error?.code === 'ERR_HTTP_HEADERS_SENT') {
    const message = headersSentMessages.get(error) ?? error.message
    headersSentMessages.set(error, message)
    error.message = message + ': ' + method + ' was called after the response headers were sent'
  }
  return err
}

/**
 * The Content-Type for the `res.format` key `key`: its type and, not in
 * Express 5.3.0, which sent the type alone, its parameters, such as a
 * multipart boundary, as written, without `q`.
 *
 * This and `forwardRejection` are helpers to keep `res.format` under V8's
 * inlining limit (460 bytes of bytecode): over it, the route handler that
 * calls it no longer inlines it, and allocates the handlers object and its
 * functions on every request (+1.7% instructions per request on the `format`
 * count).
 * @private
 */

function formatType(key: string): string {
  const known = formatTypes.get(key)
  if (known !== undefined) return known
  const type = normalizeType(key)
  let contentType = type.value
  for (const name of Object.keys(type.params)) {
    contentType += '; ' + name + '=' + type.params[name]
  }
  return remember(formatTypes, key, contentType)
}

const formatTypes = new Map<string, string>()

/**
 * Pass `promise`'s rejection to `next`, as the router does for a handler's
 * returned promise. Also a helper so that `res.format` creates no closure
 * over `next`, which would make V8 allocate a context for it on every call.
 *
 * Not in Express 5.3.0.
 * @private
 */

function forwardRejection(promise: PromiseLike<unknown>, next: NextFunction): void {
  promise.then(undefined, function (err: unknown) {
    next(err || withCode(new Error('Rejected promise'), 'EXPRESS_ERR_REJECTED_PROMISE'))
  })
}

/**
 * Response prototype.
 * @public
 */

const res: ExpressResponse = Object.create(http.ServerResponse.prototype)

/**
 * Module exports.
 * @public
 */

module.exports = res

/**
 * Set the HTTP status code for the response.
 *
 * Expects an integer value between 100 and 999 inclusive.
 * Throws an error if the provided status code is not an integer or if it's outside the allowable range.
 *
 * @param {number} code - The HTTP status code to set.
 * @return {ServerResponse} - Returns itself for chaining methods.
 * @throws {TypeError} If `code` is not an integer.
 * @throws {RangeError} If `code` is outside the range 100 to 999.
 * @public
 */

res.status = function status(this: ExpressResponse, code: unknown) {
  // Check if the status code is not an integer
  if (!isInteger(code)) {
    throw withCode(
      new TypeError(`Invalid status code: ${JSON.stringify(code)}. Status code must be an integer.`),
      'EXPRESS_ERR_INVALID_STATUS_CODE'
    )
  }
  // Check if the status code is outside of Node's valid range
  if (code < 100 || code > 999) {
    throw withCode(
      new RangeError(
        `Invalid status code: ${JSON.stringify(code)}. Status code must be greater than 99 and less than 1000.`
      ),
      'EXPRESS_ERR_STATUS_CODE_OUT_OF_RANGE'
    )
  }

  this.statusCode = code
  return this
}

/**
 * Set Link header field with the given `links`.
 *
 * Examples:
 *
 *    res.links({
 *      next: 'http://api.example.com/users?page=2',
 *      last: 'http://api.example.com/users?page=5',
 *      pages: [
 *        'http://api.example.com/users?page=1',
 *        'http://api.example.com/users?page=2'
 *      ]
 *    });
 *
 * 6.x also takes an array of link objects, each with an `href` and any other
 * link parameters (upstream PR #2738 by leaves4j, #2575):
 *
 *    res.links([
 *      { href: 'http://api.example.com/users?page=2', rel: 'next', title: 'next chapter' },
 *      { href: 'http://api.example.com/users?page=5', rel: 'last' }
 *    ]);
 *
 * An entry without an `href` is left out.
 *
 * @param {Object|Array} links
 * @return {ServerResponse}
 * @public
 */

res.links = function (
  this: ExpressResponse,
  links: Record<string, string | string[]> | Array<Record<string, unknown>>
) {
  try {
    const values: string[] = []
    if (Array.isArray(links)) {
      links.forEach(function (link) {
        // Without a URL it is left out, as in the object form below
        if (link?.href != null) values.push(formatLink(link))
      })
    } else {
      Object.keys(links).forEach(function (rel) {
        const targets = links[rel]
        // Allow multiple links if links[rel] is an array. Not in Express 5.3.0:
        // a null or undefined URL is left out, where it sent `<undefined>`
        if (Array.isArray(targets)) {
          targets.forEach(function (target) {
            if (target != null) values.push(`<${target}>; rel="${rel}"`)
          })
        } else if (targets != null) {
          values.push(`<${targets}>; rel="${rel}"`)
        }
      })
    }

    // Nothing to add (an empty object or array, or only empty arrays): leave
    // the header as it is, rather than sending an empty Link or a trailing ", "
    if (values.length === 0) return this

    let link = this.get('Link') || ''
    if (link) link += ', '
    return this.set('Link', link + values.join(', '))
  } catch (err) {
    throw headersSent(err, 'res.links()')
  }
}

/**
 * One link of res.links()'s array form: `<href>` and then each other own
 * property as a link parameter, in the object's order. A value is sent as a
 * quoted string, with `\` and `"` escaped (RFC 9110 section 5.6.4), except
 * for a name ending in `*` (such as `title*`), whose value is an RFC 8187
 * extended value and goes as it is (RFC 8288 section 3.4.1). A parameter whose
 * value is `undefined` is left out.
 * @private
 */

function formatLink(link: Record<string, unknown>): string {
  let value = `<${link.href}>`
  Object.keys(link).forEach(function (name) {
    const param = link[name]
    if (name === 'href' || param === undefined) return
    value += name.endsWith('*') ? `; ${name}=${param}` : `; ${name}="${String(param).replace(/[\\"]/g, '\\$&')}"`
  })
  return value
}

/**
 * 6.x: whether a Cache-Control response header has the `no-store` directive,
 * which tells caches not to keep the response, so res.send() doesn't spend a
 * hash on an ETag for it (upstream PR #6994 by Murat Kirazkaya). Directive
 * names compare case-insensitively (RFC 9111 section 5.2); the pattern is
 * fresh's for `no-cache`, so `no-store` inside another directive's value, as
 * in `private="x-no-store"`, doesn't count.
 * @private
 */

const NO_STORE_REGEXP = /(?:^|,)\s*?no-store\s*?(?:,|$)/i

function noStore(cacheControl: string | number | string[] | undefined): boolean {
  return cacheControl !== undefined && NO_STORE_REGEXP.test(String(cacheControl))
}

/**
 * The Content-Type of a string body for res.send: html when none is set, else
 * the type set with a utf-8 charset. As in Express 5.3.0, which has this in
 * res.send. Not in res.send, for V8: inlining res.type('html') there used up
 * the inlining budget of res.send (920 bytes of bytecode in all), so the ETag
 * functions, which run on every response, were left as calls. V8 doesn't
 * inline this function into res.send, and inlines those instead: 0.2% to
 * 0.3% fewer instructions per request for a handler that sends a string, for
 * one call more when the Content-Type is set already (res.json).
 * @private
 */

function textType(res: ExpressResponse): void {
  const type = res.get('Content-Type')

  // a value with no "/" isn't a media type and has no charset to set:
  // res.set keeps an unknown type such as "not-a-type" as given, and it
  // is sent as it is (setCharset would throw on it)
  if (typeof type === 'string') {
    if (type.indexOf('/') !== -1) res.set('Content-Type', setCharset(type, 'utf-8'))
  } else {
    res.type('html')
  }
}

/**
 * The response whose Content-Type res.json() has just set, charset included,
 * for the res.send() it calls next. Not in Express 5.3.0, where res.send()
 * reads the type back, adds the charset it has already, and sets the same
 * value again. Only for a response on which nothing replaced a method that
 * would see those calls (isPlain), so nothing can run in between either.
 * @private
 */

let typedByJson: ExpressResponse | undefined

function isPlain(response: ExpressResponse): boolean {
  return (
    response.send === plainSend &&
    response.set === plainSet &&
    response.get === plainGet &&
    response.setHeader === nodeSetHeader &&
    response.getHeader === nodeGetHeader
  )
}

/**
 * Send a string with every header at once, if this response allows it (see
 * whole-response.ts), and return whether it was sent. An app's own ETag function
 * gets a Buffer, from res.send().
 * @private
 */

function sentWhole(res: ExpressResponse, type: string, body: string): boolean {
  if (!canSendWhole(res) || !isPlain(res) || res.type !== plainType || res.status !== plainStatus) {
    return false
  }
  let tag = res.app.get('etag fn') as ETagFunction | undefined
  if (tag !== undefined && tag !== weakETag && tag !== strongETag) return false
  const method = res.req.method
  if ((method !== 'GET' && method !== 'HEAD' && method !== 'QUERY') || res.statusCode >= 300) tag = undefined
  sendWhole(res, type, body, tag)
  return true
}

/**
 * Send a response.
 *
 * Examples:
 *
 *     res.send(Buffer.from('wahoo'));
 *     res.send({ some: 'json' });
 *     res.send('<p>some html</p>');
 *
 * @param {string|number|boolean|object|Buffer} body
 * @public
 */

res.send = function send(this: ExpressResponse, body?: unknown) {
  try {
    if (typeof body === 'string' && typedByJson !== this && sentWhole(this, 'text/html; charset=utf-8', body))
      return this

    let chunk: unknown = body
    let encoding: BufferEncoding | undefined
    const req = this.req

    // settings
    const app = this.app

    switch (typeof chunk) {
      // string defaulting to html
      case 'string':
        encoding = 'utf8'
        if (typedByJson === this) typedByJson = undefined
        else textType(this)
        break
      case 'boolean':
      case 'number':
      case 'object':
        if (chunk === null) {
          chunk = ''
        } else if (ArrayBuffer.isView(chunk)) {
          if (!this.get('Content-Type')) {
            this.type('bin')
          }

          // send the view's own bytes: Buffer.from(view) copies one byte per
          // element (so a Uint16Array loses its high bytes) and gives nothing
          // for a DataView, and res.end() rejects views other than Uint8Array.
          // A Buffer over the same memory gives the exact byteOffset and
          // byteLength window, with or without an ETag. A view whose buffer was
          // transferred (detached) has no bytes and sends none, as before;
          // Buffer.from would throw on its buffer.
          if (!Buffer.isBuffer(chunk)) {
            chunk =
              chunk.byteLength === 0 ? Buffer.alloc(0) : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
          }
        } else if (isAnyArrayBuffer(chunk)) {
          // an ArrayBuffer or SharedArrayBuffer is binary data too, not an
          // object to send as JSON ({}). A detached one has no bytes.
          if (!this.get('Content-Type')) {
            this.type('bin')
          }

          chunk = chunk.byteLength === 0 ? Buffer.alloc(0) : Buffer.from(chunk)
        } else {
          // Not in Express 5.3.0: it keeps working, with a deprecation (#2249)
          return sendJson(this, chunk)
        }
        break
    }

    // determine if ETag should be generated (const, so that TypeScript narrows
    // etagFn through generateETag below). Not in Express 5.3.0: not for a 204,
    // 205 or 304, whose body is dropped below, so a conditional GET can't turn
    // a 204 or 205 into a 304 with the ETag of a body nobody received.
    // 6.x: only where a 304 can follow, which is what req.fresh allows: a 2xx
    // for GET, HEAD or QUERY. In the response to a request that changes
    // something, an ETag is the one of the resource's new state (RFC 9110,
    // section 8.8), not of this body
    const etagFn = app.get('etag fn') as ETagFunction | undefined
    const method = req.method
    const status = this.statusCode
    const generateETag =
      (method === 'GET' || method === 'HEAD' || method === 'QUERY') &&
      status >= 200 &&
      status < 300 &&
      status !== 204 &&
      status !== 205 &&
      !this.get('ETag') &&
      typeof etagFn === 'function' &&
      !noStore(this.getHeader('cache-control'))

    // chunk is a string or an ArrayBufferView here, or any other value that
    // passed the switch untouched (a function, symbol or bigint), which Buffer
    // rejects below exactly as in Express. The casts keep those reads and calls
    // as they were.
    let len: number | undefined
    if (chunk !== undefined) {
      if (Buffer.isBuffer(chunk)) {
        // get length of Buffer
        len = chunk.length
      } else if (
        typeof chunk === 'string' &&
        this.end === nodeEnd &&
        (!generateETag || etagFn === weakETag || etagFn === strongETag) &&
        (len = Buffer.byteLength(chunk)) === chunk.length
      ) {
        // Not in Express 5.3.0, which makes a Buffer of every body it hashes:
        // Node then sends the headers and the body as two pieces, and a string
        // together with the headers as one. As many bytes as characters means
        // ASCII, and as latin1 the headers and the body are the same bytes as
        // before (as utf8 a header such as "caf\u00e9" would not be). A res.end
        // that something replaced, and an app's own ETag function, get the
        // Buffer they always got.
        // 6.x: a body without an ETag too. Express 5 gives Node, or a replaced
        // res.end, a short one as a utf8 string, and Node then writes the
        // headers as utf8 with it.
        encoding = 'latin1'
      } else {
        // convert chunk to Buffer and calculate
        chunk = Buffer.from(chunk as string, encoding)
        encoding = undefined
        // TypeScript doesn't narrow an unknown variable on assignment
        len = (chunk as Buffer).length
      }

      // Because Content-Length and Transfer-Encoding can't be present in the response headers together,
      // Content-Length should be added only if there is no Transfer-Encoding header
      if (!this.get('Transfer-Encoding')) {
        this.set('Content-Length', len)
      }
    }

    // populate ETag
    // when generateETag is set, chunk is a Buffer or an ASCII string here, both
    // hashed as they are: no encoding, as before
    let etag: string
    if (generateETag && len !== undefined) {
      // latin1 is the ASCII string above: one of our own functions, which takes
      // the length counted there. An app's own gets the two arguments it always got
      if (
        (etag =
          encoding === 'latin1'
            ? (etagFn as OwnETagFunction)(chunk as string, undefined, len)
            : etagFn(chunk as string | Buffer, undefined))
      ) {
        this.set('ETag', etag)
      }
    }

    // freshness
    if (req.fresh) this.status(304)

    // strip irrelevant headers
    if (204 === this.statusCode || 304 === this.statusCode) {
      this.removeHeader('Content-Type')
      this.removeHeader('Content-Length')
      this.removeHeader('Transfer-Encoding')
      chunk = ''
    }

    // alter headers for 205
    if (this.statusCode === 205) {
      this.set('Content-Length', '0')
      this.removeHeader('Transfer-Encoding')
      chunk = ''
    }

    if (req.method === 'HEAD') {
      // skip body for HEAD
      this.end()
    } else {
      // respond (Node takes an undefined encoding; its typings only list a set one)
      this.end(chunk, encoding as BufferEncoding)
    }

    return this
  } catch (err) {
    throw headersSent(err, 'res.send()')
  }
}

/**
 * Send JSON response.
 *
 * Examples:
 *
 *     res.json(null);
 *     res.json({ user: 'tj' });
 *
 * @param {string|number|boolean|object} obj
 * @public
 */

res.json = function json(this: ExpressResponse, obj?: unknown) {
  try {
    const body = jsonText(this, obj)

    if (typeof body === 'string' && sentWhole(this, 'application/json; charset=utf-8', body)) return this

    // content-type
    if (!this.get('Content-Type')) {
      this.set('Content-Type', contentTypeOf('application/json'))
      if (typeof body === 'string' && isPlain(this)) typedByJson = this
    }

    return this.send(body)
  } catch (err) {
    throw headersSent(err, 'res.json()')
  }
}

/**
 * Send JSON response with JSONP callback support.
 *
 * Examples:
 *
 *     res.jsonp(null);
 *     res.jsonp({ user: 'tj' });
 *
 * @param {string|number|boolean|object} obj
 * @public
 */

res.jsonp = function jsonp(this: ExpressResponse, obj?: unknown) {
  try {
    const app = this.app
    let body = jsonText(this, obj)
    // the setting is used as a property key as it is
    let callback: unknown = (this.req.query as Record<string, unknown>)[app.get('jsonp callback name') as string]

    // content-type
    if (!this.get('Content-Type')) {
      this.set('X-Content-Type-Options', 'nosniff')
      this.set('Content-Type', contentTypeOf('application/json'))
    }

    // fixup callback
    if (Array.isArray(callback)) {
      callback = callback[0]
    }

    // restrict callback charset, before the check below, so a callback that
    // has no allowed characters gets plain JSON instead of broken JavaScript
    if (typeof callback === 'string') {
      callback = callback.replace(/[^\[\]\w$.]/g, '')
    }

    // jsonp
    if (typeof callback === 'string' && callback.length !== 0) {
      this.set('X-Content-Type-Options', 'nosniff')
      this.set('Content-Type', contentTypeOf('text/javascript'))

      if (body === undefined) {
        // empty argument
        body = ''
      } else {
        // replace chars not allowed in JavaScript that are in JSON. Express
        // 5.3.0 checked for a string here; JSON.stringify gives a string or
        // undefined, so it always was one
        body = body.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
      }

      // the /**/ is a specific security mitigation for "Rosetta Flash JSONP abuse"
      // the typeof check is just to reduce client error noise
      body = '/**/ typeof ' + callback + " === 'function' && " + callback + '(' + body + ');'
    }

    return this.send(body)
  } catch (err) {
    throw headersSent(err, 'res.jsonp()')
  }
}

/**
 * Send given HTTP status code.
 *
 * Sets the response status to `statusCode` and the body of the
 * response to the standard description from node's http.STATUS_CODES
 * or the statusCode number if no description.
 *
 * Examples:
 *
 *     res.sendStatus(200);
 *
 * @param {number} statusCode
 * @public
 */

res.sendStatus = function sendStatus(this: ExpressResponse, statusCode: number) {
  try {
    const body = http.STATUS_CODES[statusCode] || String(statusCode)

    this.status(statusCode)
    if (sentWhole(this, 'text/plain; charset=utf-8', body)) return this
    this.type('txt')

    return this.send(body)
  } catch (err) {
    throw headersSent(err, 'res.sendStatus()')
  }
}

/**
 * Transfer the file at the given `path`.
 *
 * Automatically sets the _Content-Type_ response header field.
 * The callback `callback(err)` is invoked when the transfer is complete
 * or when an error occurs. Be sure to check `res.headersSent`
 * if you wish to attempt responding, as the header and some data
 * may have already been transferred.
 *
 * Options:
 *
 *   - `maxAge`   defaulting to 0 (can be string converted by `ms`)
 *   - `root`     root directory for relative filenames
 *   - `headers`  object of headers to serve with file
 *   - `dotfiles` `"ignore"` (404), `"allow"` to send them, or `"deny"` (403), defaulting to `"ignore"`
 *
 * Other options are passed along to `send`.
 *
 * Examples:
 *
 *  The following example illustrates how `res.sendFile()` may
 *  be used as an alternative for the `static()` middleware for
 *  dynamic situations. The code backing `res.sendFile()` is actually
 *  the same code, so HTTP cache support etc is identical.
 *
 *     app.get('/user/:uid/photos/:file', function(req, res){
 *       const uid = req.params.uid
 *         , file = req.params.file;
 *
 *       req.user.mayViewFilesFrom(uid, function(yes){
 *         if (yes) {
 *           res.sendFile('/uploads/' + uid + '/' + file);
 *         } else {
 *           res.status(403).send('Sorry! you can\'t see that.');
 *         }
 *       });
 *     });
 *
 * @public
 */

res.sendFile = function sendFile(
  this: ExpressResponse,
  path: unknown,
  options?: SendFileOptions | SendFileCallback,
  callback?: SendFileCallback
) {
  let done = callback
  const req = this.req
  const res = this
  const next = req.next
  // a function here is replaced with {} below, before opts is read
  let opts = (options || {}) as SendFileOptions

  if (!path) {
    throw withCode(new TypeError('path argument is required to res.sendFile'), 'EXPRESS_ERR_SENDFILE_PATH_REQUIRED')
  }

  if (typeof path !== 'string') {
    throw withCode(new TypeError('path must be a string to res.sendFile'), 'EXPRESS_ERR_SENDFILE_PATH_NOT_STRING')
  }

  // support function as second arg
  if (typeof options === 'function') {
    done = options
    opts = {}
  }

  // Express 5.3.0 throws a TypeError too, when it sets `etag` on it
  if (typeof opts !== 'object') {
    throw new TypeError('options must be an object to res.sendFile')
  }

  if (!opts.root && !pathIsAbsolute(path)) {
    throw withCode(
      new TypeError('path must be absolute or specify root to res.sendFile'),
      'EXPRESS_ERR_SENDFILE_PATH_NOT_ABSOLUTE'
    )
  }

  // create file stream
  const pathname = encodeURI(path)

  const file = send(req, pathname, opts)
  // wire application etag option to send, as the default: a per-call etag
  // option wins. Set on the stream, because the caller's object is left as it
  // is, and an object made from it (Object.create()) is of a new kind to V8 for
  // every request, for which each option that send reads takes the slow way
  if (opts.etag == null) file._etag = this.app.enabled('etag')

  // transfer
  sendfile(res, file, opts, function (err?: NodeJS.ErrnoException) {
    if (done) return done(err)
    if (err && err.code === 'EISDIR') return next()

    // next() all but write errors
    if (err && err.code !== 'ECONNABORTED' && err.syscall !== 'write') {
      next(err)
    }
  })
}

/**
 * Transfer the file at the given `path` as an attachment.
 *
 * Optionally providing an alternate attachment `filename`,
 * and optional callback `callback(err)`. The callback is invoked
 * when the data transfer is complete, or when an error has
 * occurred. Be sure to check `res.headersSent` if you plan to respond.
 *
 * Optionally providing an `options` object to use with `res.sendFile()`.
 * This function will set the `Content-Disposition` header, overriding
 * any `Content-Disposition` header passed as header options in order
 * to set the attachment and filename.
 *
 * This method uses `res.sendFile()`.
 *
 * @public
 */

res.download = function download(
  this: ExpressResponse,
  path: string,
  filename?: string | SendFileOptions | SendFileCallback | null,
  options?: SendFileOptions | SendFileCallback | null,
  callback?: SendFileCallback
) {
  let done = callback
  let name = filename
  // a function here is replaced with null below, before opts is read
  let opts = (options || null) as SendFileOptions | null

  // support function as second or third arg
  if (typeof filename === 'function') {
    done = filename
    name = null
    opts = null
  } else if (typeof options === 'function') {
    done = options
    opts = null
  }

  // support optional filename, where options may be in its place. Not in
  // Express 5.3.0: a null in the third place is no options, as undefined is
  if (typeof filename === 'object' && (typeof options === 'function' || options == null)) {
    name = null
    opts = filename
  }

  // set Content-Disposition when file is sent. name is a string here, or an
  // object or function when the arguments match no supported form, which
  // basename rejects exactly as in Express.
  const headers: Record<string, HeaderValue> = {
    'Content-Disposition': contentDisposition.create(basename((name || path) as string))
  }

  // merge user-provided headers
  if (opts && opts.headers) {
    const keys = Object.keys(opts.headers)
    // the `!`s: i is in bounds, and key is one of the object's own keys
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!
      if (key.toLowerCase() !== 'content-disposition') {
        headers[key] = opts.headers[key]!
      }
    }
  }

  // merge user-provided options
  opts = Object.create(opts) as SendFileOptions
  opts.headers = headers

  // Resolve the full path for sendFile. Not in Express 5.3.0: an empty path
  // stays empty, so sendFile throws for it, rather than resolving to the
  // working directory and passing the EISDIR to next()
  const fullPath = !opts.root && path ? resolve(path) : path

  // send file
  return this.sendFile(fullPath, opts, done)
}

/**
 * Set _Content-Type_ response header with `type` through `mime.contentType()`
 * when it does not contain "/", or set the Content-Type to `type` otherwise.
 * When no mapping is found through `mime.contentType()`, the type is set to
 * "application/octet-stream".
 *
 * Examples:
 *
 *     res.type('.html');
 *     res.type('html');
 *     res.type('json');
 *     res.type('application/json');
 *     res.type('png');
 *
 * @param {String} type
 * @return {ServerResponse} for chaining
 * @public
 */

res.contentType = res.type = function contentType(this: ExpressResponse, type: string) {
  try {
    // String(): a String object with a "/" is a type too, as on Express 5,
    // where res.set() made it a string; contentTypeOf() takes strings only
    const ct = type.indexOf('/') === -1 ? mimeContentType(type) || 'application/octet-stream' : String(type)

    return this.set('Content-Type', contentTypeOf(ct))
  } catch (err) {
    throw headersSent(err, 'res.type()')
  }
}

/**
 * Respond to the Acceptable formats using an `obj`
 * of mime-type callbacks.
 *
 * This method uses `req.accepts()`, which returns the
 * best match from the acceptable types ordered by
 * their quality values.
 * When "Accept" is not present the _first_ callback
 * is invoked, otherwise the first match is used. When
 * no match is performed the server responds with
 * 406 "Not Acceptable".
 *
 * Content-Type is set for you, however if you choose
 * you may alter this within the callback using `res.type()`
 * or `res.set('Content-Type', ...)`.
 *
 *    res.format({
 *      'text/plain': function(){
 *        res.send('hey');
 *      },
 *
 *      'text/html': function(){
 *        res.send('<p>hey</p>');
 *      },
 *
 *      'application/json': function () {
 *        res.send({ message: 'hey' });
 *      }
 *    });
 *
 * In addition to canonicalized MIME types you may
 * also use extnames mapped to these types:
 *
 *    res.format({
 *      text: function(){
 *        res.send('hey');
 *      },
 *
 *      html: function(){
 *        res.send('<p>hey</p>');
 *      },
 *
 *      json: function(){
 *        res.send({ message: 'hey' });
 *      }
 *    });
 *
 * By default Express passes an `Error`
 * with a `.status` of 406 to `next(err)`
 * if a match is not made. If you provide
 * a `.default` callback it will be invoked
 * instead.
 *
 * @param {Object} obj
 * @return {ServerResponse} for chaining
 * @public
 */

res.format = function (this: ExpressResponse, obj: Record<string, FormatHandler>) {
  const req = this.req
  const next = req.next

  const keys = Object.keys(obj).filter(function (v) {
    return v !== 'default'
  })

  // a non-empty list gives one type, or false
  const key = keys.length > 0 ? (req.accepts(keys) as string | false) : false

  // after another response, this is what throws ERR_HTTP_HEADERS_SENT; a
  // handler below that sends twice names its own method
  try {
    this.vary('Accept')
  } catch (err) {
    throw headersSent(err, 'res.format()')
  }

  let ret: unknown

  if (key) {
    this.set('Content-Type', contentTypeOf(formatType(key)))
    // key is one of obj's own keys, picked by req.accepts
    ret = obj[key]!(req, this, next)
  } else if (obj.default) {
    ret = obj.default(req, this, next)
  } else {
    next(
      withCode(
        createError(406, {
          types: normalizeTypes(keys).map(function (o) {
            return o.value
          })
        }),
        'EXPRESS_ERR_NOT_ACCEPTABLE'
      )
    )
  }

  // Not in Express 5.3.0, where the request hung and the rejection went
  // unhandled (upstream issue 7662): a callback's rejected promise goes to
  // next(err), as a route handler's does
  if (isPromise(ret)) {
    forwardRejection(ret, next)
  }

  return this
}

/**
 * Set _Content-Disposition_ header to _attachment_ with optional `filename`.
 *
 * @param {String} filename
 * @return {ServerResponse}
 * @public
 */

res.attachment = function attachment(this: ExpressResponse, filename?: string) {
  try {
    const name = filename !== undefined ? basename(filename) : undefined
    if (name) {
      this.type(extname(name))
    }

    this.set('Content-Disposition', contentDisposition.create(name))

    return this
  } catch (err) {
    throw headersSent(err, 'res.attachment()')
  }
}

/**
 * Append additional header `field` with value `val`.
 *
 * Example:
 *
 *    res.append('Link', ['<http://localhost/>', '<http://localhost:3000/>']);
 *    res.append('Set-Cookie', 'foo=bar; Path=/; HttpOnly');
 *    res.append('Warning', '199 Miscellaneous warning');
 *
 * @param {String} field
 * @param {String|Array} val
 * @return {ServerResponse} for chaining
 * @public
 */

res.append = function append(this: ExpressResponse, field: string, val: string | string[]) {
  try {
    const prev = this.get(field)
    let value: string | string[] | (string | number)[] = val

    // an existing empty value (or a number 0 set through res.setHeader) is
    // still a value: keep it
    if (prev !== undefined) {
      // concat the new and prev vals
      value = Array.isArray(prev) ? prev.concat(val) : Array.isArray(val) ? [prev].concat(val) : [prev, val]
    }

    return this.set(field, value)
  } catch (err) {
    throw headersSent(err, 'res.append()')
  }
}

/**
 * Set header `field` to `val`, or pass
 * an object of header fields.
 *
 * Examples:
 *
 *    res.set('Foo', ['bar', 'baz']);
 *    res.set('Accept', 'application/json');
 *    res.set({ Accept: 'text/plain', 'X-API-Key': 'tobi' });
 *
 * Aliased as `res.header()`.
 *
 * When the set header is "Content-Type", the type is expanded to include
 * the charset if not present using `mime.contentType()`.
 *
 * @param {String|Object} field
 * @param {String|Array} val
 * @return {ServerResponse} for chaining
 * @public
 */

res.set = res.header = function header(this: ExpressResponse, field: string | Record<string, unknown>, val?: unknown) {
  try {
    // TypeScript can't tie arguments.length to the parameter types, so the
    // casts below say which form each branch handles. A field of the other kind
    // behaves exactly as in Express (toLowerCase throws, or for-in walks it).
    if (arguments.length === 2) {
      let value: string | string[] = typeof val === 'string' ? val : Array.isArray(val) ? val.map(String) : String(val)

      // 6.x: Content-Type is set as given, with no file-extension lookup and
      // no charset added (#7145; MIGRATING-6.md); res.type() does those
      if ((!val || Array.isArray(value)) && (field as string).toLowerCase() === 'content-type') {
        if (val) {
          throw withCode(new TypeError('Content-Type cannot be set to an Array'), 'EXPRESS_ERR_CONTENT_TYPE_ARRAY')
        }
        // No type, such as a header another server didn't send, or the false
        // mime-types gives for an unknown extension: unset, so the methods that
        // send a body use their default, as in Express 5.3.0
        this.removeHeader(field as string)
        return this
      }

      this.setHeader(field as string, value)
    } else {
      for (const key in field as Record<string, unknown>) {
        this.set(key, (field as Record<string, unknown>)[key])
      }
    }
    return this
  } catch (err) {
    throw headersSent(err, 'res.set()')
  }
}

/**
 * Get value for header `field`.
 *
 * @param {String} field
 * @return {String|Number|String[]|undefined}
 * @public
 */

res.get = function (this: ExpressResponse, field: string) {
  return this.getHeader(field)
}

/**
 * Clear cookie `name`.
 *
 * @param {String} name
 * @param {Object} [options]
 * @return {ServerResponse} for chaining
 * @public
 */

res.clearCookie = function clearCookie(this: ExpressResponse, name: string, options?: CookieOptions) {
  try {
    // Force cookie expiration by setting expires to the past
    const opts = { path: '/', ...options, expires: new Date(1) }
    // ensure maxAge is not passed
    delete opts.maxAge
    // Not in Express 5.3.0: nor `signed`, so the cleared cookie is empty, and
    // clearing a signed cookie needs no cookie secret
    delete opts.signed

    return this.cookie(name, '', opts)
  } catch (err) {
    throw headersSent(err, 'res.clearCookie()')
  }
}

/**
 * Set cookie `name` to `value`, with the given `options`.
 *
 * Options:
 *
 *    - `maxAge`   max-age in milliseconds, converted to `expires`
 *    - `signed`   sign the cookie
 *    - `path`     defaults to "/"
 *
 * Examples:
 *
 *    // "Remember Me" for 15 minutes
 *    res.cookie('rememberme', '1', { expires: new Date(Date.now() + 900000), httpOnly: true });
 *
 *    // same as above
 *    res.cookie('rememberme', '1', { maxAge: 900000, httpOnly: true })
 *
 * @param {String} name
 * @param {String|Object} value
 * @param {Object} [options]
 * @return {ServerResponse} for chaining
 * @public
 */

res.cookie = function (this: ExpressResponse, name: string, value: unknown, options?: CookieOptions) {
  try {
    const opts = { ...options }
    const secret = this.req.secret
    const signed = opts.signed

    if (signed && !secret) {
      throw withCode(
        new Error('cookieParser("secret") required for signed cookies'),
        'EXPRESS_ERR_COOKIE_SECRET_REQUIRED'
      )
    }

    let val = typeof value === 'object' ? 'j:' + JSON.stringify(value) : String(value)

    if (signed) {
      // the check above threw when signed is set without a secret
      val = 's:' + sign(val, secret!)
    }

    if (opts.maxAge != null) {
      const maxAge = opts.maxAge - 0

      if (!isNaN(maxAge)) {
        // expires: 0 asks for Max-Age without Expires, so it is kept (cookie
        // leaves out a falsy expires)
        if (opts.expires !== 0) {
          opts.expires = new Date(Date.now() + maxAge)
        }
        opts.maxAge = Math.floor(maxAge / 1000)
      }
    } else {
      // 6.x: cookie 2.0.2 checks any maxAge but undefined, and a null one
      // meant no Max-Age, as it did in Express 5
      delete opts.maxAge
    }

    if (opts.path == null) {
      opts.path = '/'
    }

    this.append('Set-Cookie', cookie.serialize(name, String(val), opts as CookieSerializeOptions))

    return this
  } catch (err) {
    throw headersSent(err, 'res.cookie()')
  }
}

/**
 * Set the location header to `url`.
 *
 * Examples:
 *
 *    res.location('/foo/bar');
 *    res.location('http://example.com');
 *    res.location('../login');
 *
 * @param {String} url
 * @return {ServerResponse} for chaining
 * @public
 */

res.location = function location(this: ExpressResponse, url: string | URL) {
  try {
    // encodeUrl starts with String(url), so a URL works as in Express 5.3.0
    return this.set('Location', encodeUrl(url as string))
  } catch (err) {
    throw headersSent(err, 'res.location()')
  }
}

/**
 * The body of a redirect to `address`, an encoded URL.
 * @private
 */

function redirectBody(type: 'text' | 'html', message: string, address: string): string {
  const text = message + '. Redirecting to '
  if (type === 'text') return text + address
  return (
    '<!DOCTYPE html><head><title>' +
    message +
    '</title></head>' +
    '<body><p>' +
    text +
    escapeHtml(address) +
    '</p></body>'
  )
}

/**
 * Redirect with every header at once, if this response allows it (see
 * whole-response.ts and sentWhole), and return whether it did. Nothing that
 * res.redirect calls otherwise may be replaced.
 * @private
 */

function redirectedWhole(res: ExpressResponse, status: number, url: string, message: string): boolean {
  if (
    !canSendWhole(res, status) ||
    !isPlain(res) ||
    res.status !== plainStatus ||
    res.location !== plainLocation ||
    res.format !== plainFormat ||
    res.vary !== plainVary ||
    res.req.accepts !== plainAccepts
  ) {
    return false
  }
  const address = encodeUrl(url)
  const type = res.req.accepts(['text', 'html']) as 'text' | 'html' | false
  res.status(status)
  sendRedirect(
    res,
    address,
    type === false ? undefined : type === 'text' ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8',
    type === false ? '' : redirectBody(type, message, address)
  )
  return true
}

/**
 * Redirect to the given `url` with optional response `status`
 * defaulting to 302.
 *
 * Examples:
 *
 *    res.redirect('/foo/bar');
 *    res.redirect('http://example.com');
 *    res.redirect(301, 'http://example.com');
 *    res.redirect('../login'); // /blog/post/1 -> /blog/login
 *
 * @public
 */

res.redirect = function redirect(this: ExpressResponse, url: unknown) {
  try {
    let address: unknown = url
    // set by whichever format handler below runs
    let body!: string
    let status: unknown = 302

    // allow status / url
    if (arguments.length === 2) {
      status = arguments[0]
      address = arguments[1]
    }

    // 6.x: these throw where Express 5 printed a deprecation (upstream PR
    // #6404 by Sebastian Beltran; MIGRATING-6.md)
    if (!address) {
      throw withCode(new TypeError('url argument is required to res.redirect'), 'EXPRESS_ERR_REDIRECT_URL_REQUIRED')
    }

    if (typeof address !== 'string') {
      throw withCode(new TypeError('res.redirect: url must be a string'), 'EXPRESS_ERR_REDIRECT_URL_NOT_STRING')
    }

    if (typeof status !== 'number') {
      throw withCode(new TypeError('res.redirect: status must be a number'), 'EXPRESS_ERR_REDIRECT_STATUS_NOT_NUMBER')
    }

    // Not in Express 5.3.0, which set Location, Vary and Content-Type before
    // throwing for a bad status (upstream issue 7660): res.status throws for
    // it first, with the same error, and nothing is set
    if (!isInteger(status) || status < 100 || status > 999) this.status(status)

    // A status without a standard message is named by its number, as in
    // res.sendStatus
    const message = http.STATUS_CODES[status as number] || String(status)

    if (redirectedWhole(this, status as number, address, message)) return

    // Set location header
    address = this.location(address).get('Location')

    // Support text/{plain,html} by default
    this.format({
      text: function () {
        body = redirectBody('text', message, address as string)
      },

      html: function () {
        body = redirectBody('html', message, address as string)
      },

      default: function () {
        body = ''
      }
    })

    // Respond
    this.status(status)

    // Content-Length and Transfer-Encoding can't be sent together, as in res.send
    if (!this.get('Transfer-Encoding')) {
      this.set('Content-Length', Buffer.byteLength(body))
    }

    if (this.req.method === 'HEAD') {
      this.end()
    } else {
      this.end(body)
    }
  } catch (err) {
    throw headersSent(err, 'res.redirect()')
  }
}

/**
 * Add `field` to Vary. If already present in the Vary set, then
 * this call is simply ignored.
 *
 * @param {Array|String} field
 * @return {ServerResponse} for chaining
 * @public
 */

res.vary = function (this: ExpressResponse, field: string | string[]) {
  try {
    vary(this, field)

    return this
  } catch (err) {
    throw headersSent(err, 'res.vary()')
  }
}

/**
 * Render `view` with the given `options` and optional callback `fn`.
 * Without a callback, Express sends the rendered HTML automatically.
 * With a callback, the caller is responsible for sending the response.
 *
 * Options:
 *
 *  - `cache`     boolean hinting to the engine it should cache
 *  - `filename`  filename of the view being rendered
 *
 * @public
 */

res.render = function render(
  this: ExpressResponse,
  view: string,
  options?: RenderOptions | RenderCallback,
  callback?: RenderCallback
) {
  const app = this.req.app
  let done = callback
  // a function here is replaced with {} below, before opts is read
  let opts = (options || {}) as RenderOptions
  const req = this.req
  const self = this

  // support callback function as second arg
  if (typeof options === 'function') {
    done = options
    opts = {}
  }

  // merge res.locals, into a copy: the caller's object may be shared between
  // requests (it would keep the last request's res.locals) or frozen (the
  // assignment would throw). app.render copies its own enumerable properties
  // either way, so the engine gets the same options.
  opts = { ...opts, _locals: self.locals }

  // default callback to respond. It runs from the engine's callback, which
  // View#render always defers, so nothing up the stack would catch a throw
  // from res.send (such as ERR_HTTP_HEADERS_SENT after another response was
  // sent): it goes to next(err) instead of ending the process.
  done =
    done ||
    function (err: Error | null | undefined, str?: string) {
      if (err) return req.next(err)
      try {
        self.send(str)
      } catch (sendErr) {
        req.next(headersSent(sendErr, 'res.render()'))
      }
    }

  // render
  app.render(view, opts, done)
}

// pipe the send file stream
function sendfile(res: ExpressResponse, file: SendStream, options: SendFileOptions, callback: SendFileCallback) {
  let done = false
  let streaming: boolean | undefined

  // request aborted
  function onaborted() {
    if (done) return
    done = true

    const err: NodeJS.ErrnoException = new Error('Request aborted')
    err.code = 'ECONNABORTED'
    callback(err)
  }

  // directory
  function ondirectory() {
    // guards a race (the response finished or aborted before the stat came
    // back) that a test cannot trigger deterministically
    /* c8 ignore next */
    if (done) return
    done = true

    const err: NodeJS.ErrnoException = new Error('EISDIR, read')
    err.code = 'EISDIR'
    callback(err)
  }

  // errors
  function onerror(err: NodeJS.ErrnoException) {
    if (done) return
    done = true
    callback(err)
  }

  // ended
  function onend() {
    if (done) return
    done = true
    callback()
  }

  // file
  function onfile() {
    streaming = false
  }

  // finished
  function onfinish(err: NodeJS.ErrnoException | null) {
    if (err && err.code === 'ECONNRESET') return onaborted()
    if (err) return onerror(err)
    if (done) return

    setImmediate(function () {
      if (streaming !== false && !done) {
        onaborted()
        return
      }

      if (done) return
      done = true
      callback()
    })
  }

  // streaming
  function onstream() {
    streaming = true
  }

  file.on('directory', ondirectory)
  file.on('end', onend)
  file.on('error', onerror)
  file.on('file', onfile)
  file.on('stream', onstream)
  onFinished(res, onfinish)

  if (options.headers) {
    // set headers on successful transfer
    file.on('headers', function headers(res: ServerResponse) {
      // the `!`s: headers was checked above, i is in bounds, and k is one of
      // the object's own keys
      const obj = options.headers!
      const keys = Object.keys(obj)

      for (let i = 0; i < keys.length; i++) {
        const k = keys[i]!
        res.setHeader(k, obj[k]!)
      }
    })
  }

  // pipe
  file.pipe(res)
}

/**
 * The JSON text res.json() and res.jsonp() send for `value`: the app's
 * `json serializer` called as `serializer(value, res)` when it is set
 * (#2422), or else JSON.stringify with `json replacer` and
 * `json spaces`; then `json escape`, either way.
 *
 * @param {ServerResponse} res
 * @param {*} value
 * @returns {string}
 * @private
 */

function jsonText(res: ExpressResponse, value: unknown): string | undefined {
  const app = res.app
  const serializer = app.get('json serializer') as ((value: unknown, res: ExpressResponse) => string) | undefined
  let json: string | undefined

  if (serializer) {
    json = serializer(value, res)
  } else {
    const replacer = app.get('json replacer')
    const spaces = app.get('json spaces')

    // v8 checks arguments.length for optimizing simple call
    // https://bugs.chromium.org/p/v8/issues/detail?id=4730
    // JSON.stringify takes any replacer and space at run time, ignoring the ones
    // it can't use; the casts only pick its overload.
    json =
      replacer || spaces
        ? JSON.stringify(value, replacer as (this: unknown, key: string, value: unknown) => unknown, spaces as string)
        : JSON.stringify(value)
  }

  // escape characters that can trigger HTML sniffing
  if (app.get('json escape') && typeof json === 'string') {
    json = json.replace(/[<>&]/g, function (c) {
      switch (c.charCodeAt(0)) {
        case 0x3c:
          return '\\u003c'
        case 0x3e:
          return '\\u003e'
        default:
          // the only character left: the regex matches <, > and &
          return '\\u0026'
      }
    })
  }

  return json
}

/**
 * `Number.isInteger` as a type guard.
 *
 * @param {*} value
 * @returns {boolean}
 * @private
 */

function isInteger(value: unknown): value is number {
  return Number.isInteger(value)
}

/** This file's own methods: see isPlain. @private */
const {
  format: plainFormat,
  get: plainGet,
  location: plainLocation,
  send: plainSend,
  set: plainSet,
  status: plainStatus,
  type: plainType,
  vary: plainVary
} = res
const { accepts: plainAccepts } = require('./request') as Request
