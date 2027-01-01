/*!
 * finalhandler
 * Copyright(c) 2014-2022 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'

/**
 * Module dependencies.
 * @private
 */

const { Buffer } = require('node:buffer') as typeof import('node:buffer')
const debug = (require('node:util') as typeof import('node:util')).debuglog('finalhandler')
const http = require('node:http') as typeof import('node:http')
const { breakOff, isHttp2 } = require('../http2') as typeof import('../http2')
const encodeUrl = require('../encodeurl') as typeof import('../encodeurl')
const escapeHtml = require('../escape-html') as typeof import('../escape-html')
const onFinished = require('../on-finished') as typeof import('../on-finished')
const parseUrl = require('../parseurl') as typeof import('../parseurl')
const { STATUS_CODES } = http

/**
 * Module variables.
 * @private
 */

const isFinished = onFinished.isFinished

/**
 * Not in finalhandler 2.1.1: the connection-specific headers HTTP/2 forbids
 * (RFC 9113 section 8.2.2), with HTTP/1's upgrade request header, for which
 * Node throws when an HTTP/2 response is sent (`TE` unless it is "trailers",
 * which a response has no use for). `Connection` isn't one: Node drops it
 * with a warning when it is set, and `Transfer-Encoding` never goes with the
 * page, on HTTP/1 either.
 * @private
 */

const HTTP1_ONLY = ['Keep-Alive', 'Proxy-Connection', 'Upgrade', 'HTTP2-Settings', 'TE']

/**
 * An error, as this module reads it. 2.1.1 takes any value that is truthy
 * (a string, an object with a null prototype, ...) and reads these
 * properties from it, whatever their types.
 * @private
 */
interface ErrorLike {
  headers?: unknown
  stack?: unknown
  status?: unknown
  statusCode?: unknown
  toString?: unknown
}

/**
 * Create a minimal HTML document.
 *
 * `message` is usually a string, but 2.1.1 passes on whatever `err.stack`
 * or `err.toString()` gave, and escape-html makes a string of it.
 *
 * @param {string} message
 * @private
 */

function createHtmlDocument(message: unknown): string {
  let body = escapeHtml(message as string)

  // replaceAll() with a string scans as slowly when nothing matches (about
  // 70 ns for a 404 message on Node 24) as when something does, and
  // includes() takes about 10 ns: most messages have no line break and no
  // double space
  if (body.includes('\n')) body = body.replaceAll('\n', '<br>')
  if (body.includes('  ')) body = body.replaceAll('  ', ' &nbsp;')

  return (
    '<!DOCTYPE html>\n' +
    '<html lang="en">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<title>Error</title>\n' +
    '</head>\n' +
    '<body>\n' +
    '<pre>' +
    body +
    '</pre>\n' +
    '</body>\n' +
    '</html>\n'
  )
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = finalhandler` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 2.1.1 has none. test/property.js checks the names
 * `import` lists.
 * @public
 */

export = finalhandler

/**
 * Create a function to handle the final response.
 *
 * `options` is typed `unknown` because 2.1.1 takes anything: a falsy value
 * is `{}`, and `env` and `onerror` are read from anything else.
 *
 * @param {Request} req
 * @param {Response} res
 * @param {Object} [options]
 * @return {Function}
 * @public
 */

function finalhandler(req: IncomingMessage, res: ServerResponse, options?: unknown): (err?: unknown) => void {
  const opts = (options || {}) as { env?: unknown; onerror?: unknown }

  // get environment
  const env = opts.env || process.env.NODE_ENV || 'development'

  // get error callback
  const onerror = opts.onerror as finalhandler.Options['onerror']

  return function (err?: unknown): void {
    let headers: OutgoingHttpHeaders | undefined
    let msg: unknown
    let status: number

    // ignore 404 on in-flight response
    if (!err && res.headersSent) {
      debug('cannot 404 after headers sent')
      return
    }

    // unhandled error
    if (err) {
      const error = err as ErrorLike

      // respect status code from error
      const errorStatus = getErrorStatusCode(error)

      if (errorStatus === undefined) {
        // fallback to status code on response
        status = getResponseStatusCode(res)
      } else {
        status = errorStatus

        // respect headers from error
        headers = getErrorHeaders(error)
      }

      // get error message
      msg = getErrorMessage(error, status, env)
    } else {
      // not found
      status = 404
      msg = 'Cannot ' + req.method + ' ' + encodeUrl(getResourceName(req) as string)
    }

    debug('default %s', status)

    // schedule onerror callback
    if (err && onerror) {
      setImmediate(onerror, err, req, res)
    }

    // cannot actually respond
    if (res.headersSent) {
      debug('cannot %d after headers sent', status)
      // Not in finalhandler 2.1.1: a response that was ended is left to finish.
      // Closing the connection cut what was still being sent of it, or the
      // next request on that connection
      if (req.socket && !res.writableEnded) {
        breakOff(req, res, req.socket)
      }
      return
    }

    // send response
    send(req, res, status, headers, msg)
  }
}

/**
 * Get headers from Error object.
 *
 * @param {Error} err
 * @return {object}
 * @private
 */

function getErrorHeaders(err: ErrorLike): OutgoingHttpHeaders | undefined {
  if (!err.headers || typeof err.headers !== 'object') {
    return undefined
  }

  return { ...err.headers } as OutgoingHttpHeaders
}

/**
 * Get message from Error object, fallback to status message.
 *
 * The message is `err.stack` or `err.toString()`'s result as it is, which
 * is usually a string but can be anything truthy.
 *
 * @param {Error} err
 * @param {number} status
 * @param {string} env
 * @return {string}
 * @private
 */

function getErrorMessage(err: ErrorLike, status: number, env: unknown): unknown {
  let msg: unknown

  if (env !== 'production') {
    // use err.stack, which typically includes err.message
    msg = err.stack

    // fallback to err.toString() when possible
    if (!msg && typeof err.toString === 'function') {
      msg = err.toString()
    }
  }

  // Not in finalhandler 2.1.1, which sent "undefined" for an error status with
  // no name, such as 499: pillarjs/finalhandler 55e9f2c9 (#170), unreleased
  return msg || STATUS_CODES[status] || String(status)
}

/**
 * Get status code from Error object.
 *
 * @param {Error} err
 * @return {number}
 * @private
 */

function getErrorStatusCode(err: ErrorLike): number | undefined {
  // check err.status
  if (typeof err.status === 'number' && err.status >= 400 && err.status < 600) {
    return err.status
  }

  // check err.statusCode
  if (typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600) {
    return err.statusCode
  }

  return undefined
}

/**
 * Get resource name for the request.
 *
 * This is typically just the original pathname of the request
 * but will fallback to "resource" is that cannot be determined.
 *
 * The pathname can be `null` (a URL of only a query), which encodeurl
 * makes the string "null", as in 2.1.1.
 *
 * @param {IncomingMessage} req
 * @return {string}
 * @private
 */

function getResourceName(req: IncomingMessage): string | null {
  try {
    return (parseUrl.original(req) as { pathname: string | null }).pathname
  } catch {
    return 'resource'
  }
}

/**
 * Get status code from response.
 *
 * `res.statusCode` is read as it is: an app can set it to anything.
 *
 * @param {OutgoingMessage} res
 * @return {number}
 * @private
 */

function getResponseStatusCode(res: ServerResponse): number {
  let status: unknown = res.statusCode

  // default status code to 500 if outside valid range, NaN included: Node throws for it
  if (typeof status !== 'number' || !(status >= 400 && status <= 599)) {
    status = 500
  }

  return status as number
}

const nodeRemoveHeader = http.ServerResponse.prototype.removeHeader

/**
 * Remove a header. Node's `removeHeader` deletes the property of one that isn't
 * set too, which costs much more than asking. Another one, as a mock in a test
 * has, is always called: there may be no `hasHeader` that goes with it.
 * @private
 */

function removeHeader(res: ServerResponse, name: string): void {
  if (res.removeHeader !== nodeRemoveHeader || res.hasHeader(name)) res.removeHeader(name)
}

/**
 * Send response.
 *
 * @param {IncomingMessage} req
 * @param {OutgoingMessage} res
 * @param {number} status
 * @param {object} headers
 * @param {string} message
 * @private
 */

function send(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  headers: OutgoingHttpHeaders | undefined,
  message: unknown
): void {
  function write(): void {
    // Not in finalhandler 2.1.1: something else answered while the request's
    // body was arriving (a timeout, or a second call of this handler).
    // Writing the page threw, where no handler catches it, which ends the
    // process. From upstream's open pillarjs/finalhandler#163, by hata6502
    if (res.headersSent) {
      debug('cannot %d after headers sent', status)
      return
    }

    // response body
    const body = createHtmlDocument(message)

    // response status
    res.statusCode = status

    if (req.httpVersionMajor < 2) {
      res.statusMessage = STATUS_CODES[status] as string
    }

    // remove any content headers. Not in finalhandler 2.1.1: over HTTP/2, where
    // removing one that isn't set costs as much, that's asked once for all. Most
    // 404s have no header yet. A response made by hand may not be able to tell
    const isNew = isHttp2(req) && res.getHeaderNames?.().length === 0
    if (!isNew) {
      removeHeader(res, 'Content-Encoding')
      removeHeader(res, 'Content-Language')
      removeHeader(res, 'Content-Range')
    }

    // response headers. Not in finalhandler 2.1.1: one that Node refuses (with
    // no value, or a line break in it) is left out. It threw here, where no
    // handler catches it, which ends the process
    for (const [key, value] of Object.entries(headers ?? {})) {
      try {
        res.setHeader(key, value as string)
      } catch (err) {
        debug('left out a header of the error: %s', err)
      }
    }

    // Not in finalhandler 2.1.1: the page is sent whole, with its length, so
    // what the app or the error set for a chunked response goes. Node throws
    // for a Trailer without chunks, and a client refuses a Content-Length
    // with a Transfer-Encoding (RFC 9112 section 6.2)
    if (!isNew || headers) {
      removeHeader(res, 'Trailer')
      removeHeader(res, 'Transfer-Encoding')

      // Not in finalhandler 2.1.1: on HTTP/2, an HTTP/1 header the app or the
      // error set would make Node throw when the page is sent, here where no
      // handler catches it, which ends the process
      if (isHttp2(req)) {
        for (const name of HTTP1_ONLY) res.removeHeader(name)
      }
    }

    // security headers
    res.setHeader('Content-Security-Policy', "default-src 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')

    // standard headers
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Content-Length', Buffer.byteLength(body, 'utf8'))

    if (req.method === 'HEAD') {
      res.end()
      return
    }

    res.end(body, 'utf8')
  }

  // Not in finalhandler 2.1.1: `readableEnded`. On a server with Node's
  // `optimizeEmptyRequests` (24.12), a request without a body starts out ended,
  // before `complete` is set, and never emits the 'end' that is waited for below
  if (isFinished(req) || req.readableEnded) {
    write()
    return
  }

  // unpipe everything from the request
  req.unpipe()

  // Not in finalhandler 2.1.1: when the whole request has arrived, write now
  // and read the rest after, where 2.1.1 writes in the request's 'end' event
  if (hasArrived(req)) {
    write()
    req.resume()
    return
  }

  // flush the request
  onFinished(req, write)
  req.resume()
}

/**
 * Whether nothing more of the request will arrive, though its end may not
 * have been read: a request without a body or one whose body the server has
 * received (`complete`). While the request handler runs, Node hasn't marked
 * even a request without a body `complete` yet, so the framing says it:
 * HTTP/1 has no body without `Transfer-Encoding` or a non-zero
 * `Content-Length` (RFC 9112 section 6.3), and on HTTP/2 the client ended
 * the stream with its headers (`endAfterHeaders`). Not in finalhandler 2.1.1.
 * @private
 */

function hasArrived(req: IncomingMessage): boolean {
  if (req.complete) return true
  if (isHttp2(req)) {
    return (req as unknown as { stream: { endAfterHeaders: boolean } }).stream.endAfterHeaders
  }
  const length = req.headers['content-length']
  return req.headers['transfer-encoding'] === undefined && (length === undefined || length === '0')
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted). The shape is that of @types/finalhandler 1.2.
 * @public
 */

declare namespace finalhandler {
  /** The options `finalhandler()` reads. */
  export interface Options {
    /** Used instead of `NODE_ENV`; in `production`, error pages show the status message only. */
    env?: string | undefined
    /** Called with the error, the request and the response, after the response is sent or not. */
    onerror?: ((err: any, req: IncomingMessage, res: ServerResponse) => void) | undefined
  }
  /** The `finalhandler` function. */
  export interface FinalHandler {
    (req: IncomingMessage, res: ServerResponse, options?: Options): (err?: any) => void
  }
}
