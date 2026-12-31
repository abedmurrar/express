/*!
 * send
 * Copyright(c) 2012 TJ Holowaychuk
 * Copyright(c) 2014-2022 Douglas Christopher Wilson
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

const Buffer = (require('node:buffer') as typeof import('node:buffer')).Buffer
const createError = require('../http-errors') as CreateHttpErrorModule
const debug = (require('node:util') as typeof import('node:util')).debuglog('send')
const encodeUrl = require('../encodeurl') as typeof import('../encodeurl')
const escapeHtml = require('../escape-html') as typeof import('../escape-html')
const etag = require('../etag') as ETag
const fresh = require('../fresh') as Fresh
const fs = require('fs') as typeof import('fs')
const http = require('node:http') as typeof import('node:http')
const { breakOff } = require('../http2') as typeof import('../http2')
const mime = require('../mime-types') as typeof import('../mime-types')
const ms = require('ms') as typeof import('ms')
const onFinished = require('../on-finished') as OnFinished
const parseRange = require('../range-parser') as typeof import('../range-parser')
const path = require('path') as typeof import('path')
const { STATUS_CODES } = require('node:http') as typeof import('node:http')
const Stream = require('stream') as typeof import('stream')
const util = require('util') as typeof import('util')
const withCode = (require('../error-code') as typeof import('../error-code')).withCode

import type { CreateHttpErrorModule } from '../http-errors'
import type { EventEmitter } from 'node:events'
import type { Stats } from 'node:fs'
import type { IncomingMessage, OutgoingHttpHeader, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import type { Stream as NodeStream } from 'node:stream'
import type { Range, Ranges, Result as RangeResult } from '../range-parser'
import type { StringValue } from 'ms'
import type { ErrorCode } from '../error-code'
import type { ETag } from '../etag'
import type { Fresh } from '../fresh'
import type { OnFinished } from '../on-finished'

/** `fs.createReadStream()`'s options object (`@types/node` doesn't export its name). */
type ReadStreamOptions = Exclude<Parameters<typeof fs.createReadStream>[1], BufferEncoding | undefined>

/**
 * `send()` options. Every option is also passed on to `fs.createReadStream()`
 * (with `start` and `end` replaced by the range being sent), so its options
 * are accepted too.
 */
export interface SendOptions extends ReadStreamOptions {
  /** accept ranged requests and send Accept-Ranges, defaulting to true */
  acceptRanges?: boolean | undefined
  /** send Cache-Control, defaulting to true */
  cacheControl?: boolean | undefined
  /** how a path with a dotfile in it is treated, defaulting to "ignore" (a 404) */
  dotfiles?: 'allow' | 'deny' | 'ignore' | undefined
  /** the byte offset to stop at (inclusive) */
  end?: number | undefined
  /** send an ETag, defaulting to true */
  etag?: boolean | undefined
  /** extensions to try when a file without one is not found */
  extensions?: string | string[] | false | undefined
  /** add `immutable` to Cache-Control, defaulting to false */
  immutable?: boolean | undefined
  /** index files to try for a path ending in "/", defaulting to "index.html"; false turns it off */
  index?: string | string[] | false | undefined
  /** send Last-Modified, defaulting to true */
  lastModified?: boolean | undefined
  /** the Cache-Control max-age, in milliseconds or as an `ms` string, defaulting to 0 */
  maxAge?: number | string | undefined
  /** an alias of `maxAge` */
  maxage?: number | string | undefined
  /** the directory a relative path is served from */
  root?: string | undefined
  /** the byte offset to start at */
  start?: number | undefined
  [option: string]: unknown
}

/**
 * What `error()` is given with the status: the error that caused it, or (for
 * a 416) only the headers to send. An error's own `headers` are sent too.
 */
export type SendErrorDetails = { headers?: OutgoingHttpHeaders | undefined }

/**
 * The stream `send()` returns. Pipe it to the response; it emits `directory`,
 * `end`, `error`, `file`, `headers` and `stream` as it goes.
 */
export interface SendStream extends NodeStream {
  options: SendOptions
  path: string
  req: IncomingMessage
  /** the response, set by `pipe()` */
  res: ServerResponse
  _acceptRanges: boolean
  _cacheControl: boolean
  _etag: boolean
  _dotfiles: 'allow' | 'deny' | 'ignore'
  _extensions: string[]
  _immutable: boolean
  _index: string[]
  _lastModified: boolean
  /** in milliseconds */
  _maxage: number
  _root: string | null
  /** set by `express.static()`: called for a missing file in place of an 'error' event */
  _onMissing: (() => void) | null
  error(status: number, err?: (Error & SendErrorDetails) | SendErrorDetails, code?: ErrorCode): void
  hasTrailingSlash(): boolean
  isConditionalGET(): string | undefined
  isPreconditionFailure(): boolean
  removeContentHeaderFields(): void
  notModified(): void
  headersAlreadySent(): void
  isCachable(): boolean
  onStatError(error: NodeJS.ErrnoException): void
  isFresh(): boolean
  isRangeFresh(): boolean
  redirect(path: string): void
  /**
   * Starts sending to `res` and returns it. Typed like `Stream`'s `pipe`, which
   * it overrides; `res` must be an HTTP response (`ServerResponse`).
   */
  pipe<T extends NodeJS.WritableStream>(res: T): T
  /**
   * `sizeUnknown` is set by `send` itself, once it has read the first byte of
   * a regular file that stats as 0 bytes: true when that file has content.
   */
  send(path: string, stat: Stats, sizeUnknown?: boolean): void
  sendFile(path: string): void
  sendIndex(path: string): void
  stream(path: string, options: SendOptions, length?: number): void
  type(path: string): void
  setHeader(path: string, stat: Stats): void
}

/** `send` itself: returns a `SendStream` for `req` and `path`. */
export type SendFunction = (req: IncomingMessage, path: string, options?: SendOptions) => SendStream

/** The `SendStream` constructor, which `send()` calls with `new`. */
interface SendStreamConstructor {
  new (req: IncomingMessage, path: string, options?: SendOptions): SendStream
  prototype: SendStream
}

/**
 * The constructor's view of `this`: `_maxage` holds the raw option until the
 * constructor converts it to milliseconds.
 */
type SendStreamInit = Omit<SendStream, '_maxage'> & { _maxage: number | string | undefined }

/**
 * Path function references.
 * @private
 */

const extname = path.extname
const join = path.join
const normalize = path.normalize
const resolve = path.resolve
const sep = path.sep

/**
 * Regular expression for identifying a bytes Range header.
 * @private
 */

const BYTES_RANGE_REGEXP = /^ *bytes=/

/**
 * The headers about the content, which a 304 doesn't have.
 * @private
 */

const CONTENT_HEADERS = ['Content-Encoding', 'Content-Language', 'Content-Length', 'Content-Range', 'Content-Type']
const nodeRemoveHeader = http.ServerResponse.prototype.removeHeader

/**
 * Maximum value allowed for the max age.
 * @private
 */

const MAX_MAXAGE = 60 * 60 * 24 * 365 * 1000 // 1 year

/**
 * Regular expression to match a path with a directory up component.
 * @private
 */

const UP_PATH_REGEXP = /(?:^|[\\/])\.\.(?:[\\/]|$)/

/**
 * Node's own `fs.stat()`, to tell when an app or a test has replaced it. It has
 * one parameter before the optional ones, and a replacement that takes a path
 * and a callback has two.
 * @private
 */

const nodeStat = fs.stat.length === 1 ? fs.stat : null

/**
 * Asks `fs.stat()` for no error when there is no file. `@types/node` has the
 * option for `fs.statSync()` only.
 * @private
 */

const NO_ERROR_IF_MISSING = { throwIfNoEntry: false } as { bigint?: false }

/**
 * Module exports.
 * @public
 */

module.exports = send

/**
 * Return a `SendStream` for `req` and `path`.
 *
 * @param {object} req
 * @param {string} path
 * @param {object} [options]
 * @return {SendStream}
 * @public
 */

function send(req: IncomingMessage, path: string, options?: SendOptions): SendStream {
  return new (SendStream as unknown as SendStreamConstructor)(req, path, options)
}

/**
 * Initialize a `SendStream` with the given `path`.
 *
 * @param {Request} req
 * @param {String} path
 * @param {object} [options]
 * @private
 */

function SendStream(this: SendStreamInit, req: IncomingMessage, path: string, options?: SendOptions) {
  Stream.call(this)

  const opts = options || {}

  this.options = opts
  this.path = path
  this.req = req

  this._acceptRanges = opts.acceptRanges !== undefined ? Boolean(opts.acceptRanges) : true

  this._cacheControl = opts.cacheControl !== undefined ? Boolean(opts.cacheControl) : true

  this._etag = opts.etag !== undefined ? Boolean(opts.etag) : true

  this._dotfiles = opts.dotfiles !== undefined ? opts.dotfiles : 'ignore'

  if (this._dotfiles !== 'ignore' && this._dotfiles !== 'allow' && this._dotfiles !== 'deny') {
    throw withCode(
      new TypeError('dotfiles option must be "allow", "deny", or "ignore"'),
      'EXPRESS_ERR_INVALID_DOTFILES_OPTION'
    )
  }

  this._extensions =
    opts.extensions !== undefined
      ? normalizeList(opts.extensions, 'extensions option', 'EXPRESS_ERR_INVALID_EXTENSIONS_OPTION')
      : []

  this._immutable = opts.immutable !== undefined ? Boolean(opts.immutable) : false

  this._index =
    opts.index !== undefined
      ? normalizeList(opts.index, 'index option', 'EXPRESS_ERR_INVALID_INDEX_OPTION')
      : ['index.html']

  this._lastModified = opts.lastModified !== undefined ? Boolean(opts.lastModified) : true

  this._maxage = opts.maxAge || opts.maxage
  this._maxage = typeof this._maxage === 'string' ? ms(this._maxage as StringValue) : Number(this._maxage)
  this._maxage = !isNaN(this._maxage) ? Math.min(Math.max(0, this._maxage), MAX_MAXAGE) : 0

  this._root = opts.root ? resolveRoot(opts.root) : null

  this._onMissing = null
}

// the last root that resolve() gave back unchanged
let resolvedRoot: string | undefined

/**
 * Resolve a root folder. `express.static()` passes the same resolved root for
 * every request, so the last one is remembered. Only a root that resolves to
 * itself is: any other depends on the working directory, which can change.
 *
 * @param {string} root
 * @return {string}
 * @private
 */

function resolveRoot(root: string): string {
  if (root === resolvedRoot) return root

  const resolved = resolve(root)
  if (resolved === root) resolvedRoot = root
  return resolved
}

/**
 * Inherits from `Stream`.
 */

util.inherits(SendStream, Stream)

/**
 * The prototype, typed (a function declaration's `prototype` is untyped).
 * @private
 */

const proto = SendStream.prototype as SendStream

/**
 * Emit error with `status`.
 *
 * @param {number} status
 * @param {Error} [err]
 * @param {string} [code]
 * @private
 */

proto.error = function error(status, err, code): boolean | void {
  // emit if listeners instead of responding
  if (hasListeners(this, 'error')) {
    return this.emit('error', createHttpError(status, err, code))
  }

  const res = this.res
  // every caller passes a standard status (400, 403, 404, 412, 416 or 500)
  const msg = STATUS_CODES[status]
  const doc = createHtmlDocument('Error', escapeHtml(msg))

  // clear existing headers
  clearHeaders(res)

  // add error headers
  if (err && err.headers) {
    setHeaders(res, err.headers)
  }

  // send basic response
  res.statusCode = status
  res.setHeader('Content-Type', 'text/html; charset=UTF-8')
  res.setHeader('Content-Length', Buffer.byteLength(doc))
  res.setHeader('Content-Security-Policy', "default-src 'none'")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(doc)
}

/**
 * Check if the pathname ends with "/".
 *
 * @return {boolean}
 * @private
 */

proto.hasTrailingSlash = function hasTrailingSlash() {
  return this.path[this.path.length - 1] === '/'
}

/**
 * Check if this is a conditional GET request.
 *
 * @return {Boolean}
 * @api private
 */

proto.isConditionalGET = function isConditionalGET() {
  return (
    this.req.headers['if-match'] ||
    this.req.headers['if-unmodified-since'] ||
    this.req.headers['if-none-match'] ||
    this.req.headers['if-modified-since']
  )
}

/**
 * Check if the request preconditions failed.
 *
 * @return {boolean}
 * @private
 */

proto.isPreconditionFailure = function isPreconditionFailure() {
  const req = this.req
  const res = this.res

  // if-match
  const match = req.headers['if-match']
  if (match) {
    // "*" matches any current representation, with or without an ETag. Not
    // in send 1.2.1, which failed it without one: pillarjs/send 4d246b34
    // (#317), unreleased upstream
    if (match === '*') {
      return false
    }

    const etag = res.getHeader('ETag')
    return (
      !etag ||
      parseTokenList(match).every(function (match) {
        return match !== etag && match !== 'W/' + etag && 'W/' + match !== etag
      })
    )
  }

  // if-unmodified-since
  const unmodifiedSince = parseHttpDate(req.headers['if-unmodified-since'])
  if (!isNaN(unmodifiedSince)) {
    const lastModified = parseHttpDate(res.getHeader('Last-Modified'))
    return isNaN(lastModified) || lastModified > unmodifiedSince
  }

  return false
}

/**
 * Strip various content header fields for a change in entity.
 *
 * @private
 */

proto.removeContentHeaderFields = function removeContentHeaderFields() {
  const res = this.res

  // only those that are set: Node's removeHeader deletes the property of one
  // that isn't too, which costs much more than asking. Another one, as a mock in
  // a test has, is always called: there may be no hasHeader that goes with it
  for (const name of CONTENT_HEADERS) {
    if (res.removeHeader !== nodeRemoveHeader || res.hasHeader(name)) res.removeHeader(name)
  }
}

/**
 * End the response with `body`. Not in send 1.2.1: Node refuses some headers only
 * now, such as a `Trailer` next to a Content-Length. This runs inside a callback of
 * `fs`, where a throw would end the process, so it becomes an error, as for one of
 * a 'headers' listener.
 */

function end(stream: SendStream, body?: string): void {
  try {
    if (body === undefined) stream.res.end()
    else stream.res.end(body)
  } catch (err) {
    stream.error(500, err as Error)
  }
}

/**
 * Respond with 304 not modified.
 *
 * @api private
 */

proto.notModified = function notModified() {
  const res = this.res
  debug('not modified')
  this.removeContentHeaderFields()
  res.statusCode = 304

  // Not in send 1.2.1: Node refuses a Trailer here, which a response without a body
  // has no use for, and keeps the response without a body: a page for an error
  // would never arrive
  try {
    res.end()
  } catch {
    res.removeHeader('Trailer')
    end(this)
  }
}

/**
 * Raise error that headers already sent.
 *
 * @api private
 */

proto.headersAlreadySent = function headersAlreadySent() {
  const err = withCode(new Error("Can't set headers after they are sent."), 'EXPRESS_ERR_SEND_HEADERS_SENT')
  debug('headers already sent')
  this.error(500, err)
}

/**
 * Check if the request is cacheable, aka
 * responded with 2xx or 304 (see RFC 2616 section 14.2{5,6}).
 *
 * @return {Boolean}
 * @api private
 */

proto.isCachable = function isCachable() {
  const statusCode = this.res.statusCode
  return (statusCode >= 200 && statusCode < 300) || statusCode === 304
}

/**
 * Handle stat() error.
 *
 * @param {Error} error
 * @private
 */

proto.onStatError = function onStatError(error) {
  switch (error.code) {
    case 'ENAMETOOLONG':
    case 'ENOENT':
    case 'ENOTDIR':
      this.error(404, error)
      break
    default:
      this.error(500, error)
      break
  }
}

/**
 * Check if the cache is fresh.
 *
 * @return {Boolean}
 * @api private
 */

proto.isFresh = function isFresh() {
  return fresh(this.req.headers, {
    etag: this.res.getHeader('ETag'),
    'last-modified': this.res.getHeader('Last-Modified')
  })
}

/**
 * Check if the range is fresh.
 *
 * @return {Boolean}
 * @api private
 */

proto.isRangeFresh = function isRangeFresh() {
  const ifRange = this.req.headers['if-range']

  if (!ifRange) {
    return true
  }

  // if-range as etag
  if (ifRange.indexOf('"') !== -1) {
    const etag = this.res.getHeader('ETag')
    return Boolean(etag && ifRange.indexOf(etag as string) !== -1)
  }

  // if-range as modified date
  const lastModified = this.res.getHeader('Last-Modified')
  return parseHttpDate(lastModified) <= parseHttpDate(ifRange)
}

/**
 * Redirect to path.
 *
 * @param {string} path
 * @private
 */

proto.redirect = function redirect(path) {
  const res = this.res

  if (hasListeners(this, 'directory')) {
    this.emit('directory', res, path)
    return
  }

  if (this.hasTrailingSlash()) {
    this.error(403, undefined, 'EXPRESS_ERR_SEND_IS_DIRECTORY')
    return
  }

  const loc = encodeUrl(collapseLeadingSlashes(this.path + '/'))
  const doc = createHtmlDocument('Redirecting', 'Redirecting to ' + escapeHtml(loc))

  // redirect
  res.statusCode = 301
  res.setHeader('Content-Type', 'text/html; charset=UTF-8')
  if (!res.getHeader?.('Transfer-Encoding')) res.setHeader('Content-Length', Buffer.byteLength(doc))
  res.setHeader('Content-Security-Policy', "default-src 'none'")
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Location', loc)
  end(this, doc)
}

/**
 * Pipe to `res.
 *
 * @param {Stream} res
 * @return {Stream} res
 * @api public
 */

proto.pipe = function pipe(res) {
  // root path
  const root = this._root

  // references
  this.res = res as unknown as ServerResponse

  // decode the path
  let path = decode(this.path)
  if (path === -1) {
    this.error(400, undefined, 'EXPRESS_ERR_SEND_INVALID_PATH')
    return res
  }

  // null byte(s)
  if (~path.indexOf('\0')) {
    this.error(400, undefined, 'EXPRESS_ERR_SEND_INVALID_PATH')
    return res
  }

  let hidden: boolean
  if (root !== null) {
    // normalize
    if (path) {
      path = normalize('.' + sep + path)
    }

    // malicious path
    if (UP_PATH_REGEXP.test(path)) {
      debug('malicious path "%s"', path)
      this.error(403, undefined, 'EXPRESS_ERR_SEND_MALICIOUS_PATH')
      return res
    }

    hidden = containsDotFile(path)

    // join from optional root dir (join normalizes)
    path = join(root, path)
  } else {
    // ".." is malicious without "root"
    if (UP_PATH_REGEXP.test(path)) {
      debug('malicious path "%s"', path)
      this.error(403, undefined, 'EXPRESS_ERR_SEND_MALICIOUS_PATH')
      return res
    }

    hidden = containsDotFile(normalize(path))

    // resolve the path
    path = resolve(path)
  }

  // dotfile handling
  if (hidden) {
    debug('%s dotfile "%s"', this._dotfiles, path)
    switch (this._dotfiles) {
      case 'allow':
        break
      case 'deny':
        this.error(403, undefined, 'EXPRESS_ERR_SEND_DOTFILE_DENIED')
        return res
      case 'ignore':
      default:
        this.error(404, undefined, 'EXPRESS_ERR_SEND_DOTFILE_IGNORED')
        return res
    }
  }

  // index file support
  if (this._index.length && this.hasTrailingSlash()) {
    this.sendIndex(path)
    return res
  }

  this.sendFile(path)
  return res
}

/**
 * Transfer `path`.
 *
 * @param {String} path
 * @api public
 */

proto.send = function sendPath(path, stat, sizeUnknown) {
  let len = stat.size
  const options = this.options
  const opts: SendOptions = {}
  const res = this.res
  const req = this.req
  let ranges: string | undefined | RangeResult | Ranges = req.headers.range
  let offset = options.start || 0

  // A regular file that stats as 0 bytes may still have content: Linux /proc
  // and /sys files report 0 and are made as they're read (express#4944).
  // Node's fs.readFile() reads such a file to EOF for the same reason. Its
  // first byte tells the two apart: an empty file is sent as before, and one
  // with content is streamed to EOF with no Content-Length and no ranges.
  if (sizeUnknown === undefined && len === 0 && stat.isFile()) {
    const self = this
    hasContent(path, function onprobe(err, content) {
      if (err) return self.onStatError(err)
      self.send(path, stat, content)
    })
    return
  }

  if (res.headersSent) {
    // impossible to send now
    this.headersAlreadySent()
    return
  }

  debug('pipe "%s"', path)

  // set header fields. A 'headers' listener can throw (res.sendFile's
  // `headers` option with a CR or LF in a value, or serve-static's
  // `setHeaders`). This runs inside an fs.stat callback, where a throw would
  // be an uncaught exception that ends the process, so it becomes an error
  // for the 'error' listeners (or a 500 response) instead.
  try {
    this.setHeader(path, stat)
  } catch (err) {
    this.error(500, err as Error)
    return
  }

  // conditional GET support
  if (this.isConditionalGET()) {
    if (this.isPreconditionFailure()) {
      // an error handler of the app can find it on the response
      this.type(path)
      this.error(412, undefined, 'EXPRESS_ERR_SEND_PRECONDITION_FAILED')
      return
    }

    if (this.isCachable() && this.isFresh()) {
      this.notModified()
      return
    }
  }

  // set content-type. Not in send 1.2.1, which sets it above: a 304 has none, and
  // taking a header away again makes Node's object of headers a slow one
  this.type(path)

  // adjust len to start/end options
  len = Math.max(0, len - offset)
  if (options.end !== undefined) {
    const bytes = options.end - offset + 1
    if (len > bytes) len = Math.max(0, bytes)
  }

  // Range support (a file of unknown size is always sent whole, as RFC 9110
  // section 14.2 allows)
  if (!sizeUnknown && this._acceptRanges && BYTES_RANGE_REGEXP.test(ranges as string)) {
    // parse
    ranges = parseRange(len, ranges as string, {
      combine: true
    })

    // If-Range support
    if (!this.isRangeFresh()) {
      debug('range stale')
      ranges = -2
    }

    // unsatisfiable
    if (ranges === -1) {
      debug('range unsatisfiable')

      // Content-Range
      res.setHeader('Content-Range', contentRange('bytes', len))

      // 416 Requested Range Not Satisfiable
      return this.error(
        416,
        {
          headers: { 'Content-Range': res.getHeader('Content-Range') }
        },
        'EXPRESS_ERR_SEND_RANGE_NOT_SATISFIABLE'
      )
    }

    // valid (syntactically invalid/multiple ranges are treated as a regular response)
    if (ranges !== -2 && ranges.length === 1) {
      debug('range %j', ranges)

      // Content-Range
      res.statusCode = 206
      res.setHeader('Content-Range', contentRange('bytes', len, ranges[0]))

      // adjust for requested range
      offset += (ranges[0] as Range).start
      len = (ranges[0] as Range).end - (ranges[0] as Range).start + 1
    }
  }

  // clone options
  for (const prop in options) {
    opts[prop] = options[prop]
  }

  // set read options
  opts.start = offset

  if (sizeUnknown) {
    // read to EOF (or to the end option); the body is chunked, or ends with
    // the connection
    res.removeHeader('Content-Length')
  } else {
    opts.end = Math.max(offset, offset + len - 1)

    // content-length. Not in send 1.2.1: a client refuses it next to a
    // Transfer-Encoding (RFC 9112 section 6.2), and res.send leaves it out too
    if (!res.getHeader('Transfer-Encoding')) res.setHeader('Content-Length', len)
  }

  // HEAD support
  if (req.method === 'HEAD') {
    end(this)
    return
  }

  this.stream(path, opts, sizeUnknown ? undefined : len)
}

/**
 * Transfer file for `path`.
 *
 * @param {String} path
 * @api private
 */
proto.sendFile = function sendFile(path) {
  let i = 0
  const self = this

  debug('stat "%s"', path)
  // Not in send: an error for a missing file costs Node more than looking for
  // it. A function that replaced fs.stat gets the two arguments it always got.
  // Node.js before 24.15 doesn't know the option, and gives the error
  const onMissing = this._onMissing
  if (onMissing !== null && this._extensions.length === 0 && fs.stat === nodeStat) {
    fs.stat(path, NO_ERROR_IF_MISSING, function onstatOrMissing(err, stat: Stats | undefined) {
      if (!err && stat === undefined) onMissing()
      else onstat(err, stat as Stats)
    })
  } else {
    fs.stat(path, onstat)
  }

  function onstat(err: NodeJS.ErrnoException | null, stat: Stats) {
    const pathEndsWithSep = path[path.length - 1] === sep
    if (err && err.code === 'ENOENT' && !extname(path) && !pathEndsWithSep) {
      // not found, check extensions
      return nextExtension(err)
    }
    if (err) return self.onStatError(err)
    if (stat.isDirectory()) return self.redirect(path)
    if (pathEndsWithSep) return self.error(404, undefined, 'EXPRESS_ERR_SEND_NOT_FOUND')
    self.emit('file', path, stat)
    self.send(path, stat)
  }

  function nextExtension(err?: NodeJS.ErrnoException) {
    if (self._extensions.length <= i) {
      return err ? self.onStatError(err) : self.error(404, undefined, 'EXPRESS_ERR_SEND_NOT_FOUND')
    }

    const p = path + '.' + self._extensions[i++]

    debug('stat "%s"', p)
    fs.stat(p, function (err, stat) {
      if (err) return nextExtension(err)
      if (stat.isDirectory()) return nextExtension()
      self.emit('file', p, stat)
      self.send(p, stat)
    })
  }
}

/**
 * Transfer index for `path`.
 *
 * @param {String} path
 * @api private
 */
proto.sendIndex = function sendIndex(path) {
  let i = -1
  const self = this

  function nextIndex(err?: NodeJS.ErrnoException) {
    if (++i >= self._index.length) {
      if (err) return self.onStatError(err)
      return self.error(404, undefined, 'EXPRESS_ERR_SEND_NOT_FOUND')
    }

    const p = join(path, self._index[i] as string)

    debug('stat "%s"', p)
    fs.stat(p, function (err, stat) {
      if (err) return nextIndex(err)
      if (stat.isDirectory()) return nextIndex()
      self.emit('file', p, stat)
      self.send(p, stat)
    })
  }

  nextIndex()
}

/**
 * Stream `path` to the response.
 *
 * @param {String} path
 * @param {Object} options
 * @api private
 */

proto.stream = function stream(path, options, length = undefined) {
  const self = this
  const res = this.res

  // pipe
  const stream = fs.createReadStream(path, options)
  this.emit('stream', stream)
  if (length === 0) {
    // Not in send 1.2.1: `end` can't be before `start`, so one byte is read for a
    // body of 0 bytes. When an empty file had got its content by then, that byte
    // went out after the response, and the client couldn't read the next one on
    // the connection
    stream.resume().on('end', () => end(self))
  } else {
    stream.pipe(res)
  }

  // cleanup
  function cleanup() {
    stream.destroy()
  }

  // response finished, cleanup
  onFinished(res, cleanup)

  // error handling
  stream.on('error', function onerror(err) {
    // clean up stream early
    cleanup()

    // error
    self.onStatError(err)
  })

  // end
  stream.on('end', function onend() {
    // Not in send 1.2.1: the file has got shorter since its size was read, as when
    // it's replaced in place. The client would wait for the bytes that
    // Content-Length promised until the connection times out. A stream of another
    // class, from a replaced fs.createReadStream, may not count its bytes
    if (length !== undefined && stream.bytesRead < length && stream instanceof fs.ReadStream) {
      breakOff(self.req, res, res)
      if (hasListeners(self, 'error')) {
        const err = new Error(
          `The file ended after ${stream.bytesRead} of ${length} bytes: it changed while it was sent`
        )
        self.error(500, withCode(err, 'EXPRESS_ERR_SEND_FILE_CHANGED'))
      }
      return
    }
    self.emit('end')
  })
}

/**
 * Set content-type based on `path`
 * if it hasn't been explicitly set.
 *
 * @param {String} path
 * @api private
 */

proto.type = function type(path) {
  const res = this.res

  if (res.getHeader('Content-Type')) return

  const ext = extname(path)
  const type = types.get(ext) ?? remember(types, ext, mime.contentType(ext) || 'application/octet-stream')

  debug('content-type %s', type)
  res.setHeader('Content-Type', type)
}

/**
 * Set response header fields, most
 * fields may be pre-defined.
 *
 * @param {String} path
 * @param {Object} stat
 * @api private
 */

proto.setHeader = function setHeader(path, stat) {
  const res = this.res

  this.emit('headers', res, path, stat)

  if (this._acceptRanges && !res.getHeader('Accept-Ranges')) {
    debug('accept ranges')
    res.setHeader('Accept-Ranges', 'bytes')
  }

  if (this._cacheControl && !res.getHeader('Cache-Control')) {
    let cacheControl = 'public, max-age=' + Math.floor(this._maxage / 1000)

    if (this._immutable) {
      cacheControl += ', immutable'
    }

    debug('cache-control %s', cacheControl)
    res.setHeader('Cache-Control', cacheControl)
  }

  if (this._lastModified && !res.getHeader('Last-Modified')) {
    // remembered, as most requests are for the same few files, and V8 works out the
    // local time zone too, for a text that has GMT
    const time = stat.mtime.getTime()
    const modified = httpDates.get(time) ?? remember(httpDates, time, stat.mtime.toUTCString())
    debug('modified %s', modified)
    res.setHeader('Last-Modified', modified)
  }

  if (this._etag && !res.getHeader('ETag')) {
    const val = etag(stat)
    debug('etag %s', val)
    res.setHeader('ETag', val)
  }
}

/** The text of the last dates, by their time, and the last types, by file extension. */
const httpDates = new Map<number, string>()
const types = new Map<string, string>()

/**
 * Keep `value` for `key`. A full cache is emptied, so files can't grow it without
 * bound.
 *
 * @private
 */

function remember<K>(cache: Map<K, string>, key: K, value: string): string {
  if (cache.size >= 1000) cache.clear()
  cache.set(key, value)
  return value
}

/**
 * Clear all headers from a response.
 *
 * @param {object} res
 * @private
 */

function clearHeaders(res: ServerResponse): void {
  for (const header of res.getHeaderNames()) {
    res.removeHeader(header)
  }
}

/**
 * Collapse all leading slashes into a single slash
 *
 * @param {string} str
 * @private
 */
function collapseLeadingSlashes(str: string): string {
  let i = 0
  for (; i < str.length; i++) {
    if (str[i] !== '/') {
      break
    }
  }

  return i > 1 ? '/' + str.substr(i) : str
}

/**
 * Determine if a part of the path is a dotfile: a dot at its start, with more
 * after it. `send` splits the path into an array of its parts for this, which
 * V8 does outside its optimized code.
 *
 * @api private
 */

function containsDotFile(path: string): boolean {
  for (let at = path.indexOf('.'); at !== -1; at = path.indexOf('.', at + 1)) {
    if ((at === 0 || path[at - 1] === sep) && at + 1 < path.length && path[at + 1] !== sep) return true
  }

  return false
}

/**
 * Create a Content-Range header.
 *
 * @param {string} type
 * @param {number} size
 * @param {array} [range]
 */

function contentRange(type: string, size: number, range?: Range): string {
  return type + ' ' + (range ? range.start + '-' + range.end : '*') + '/' + size
}

/**
 * Create a minimal HTML document.
 *
 * @param {string} title
 * @param {string} body
 * @private
 */

function createHtmlDocument(title: string, body: string): string {
  return (
    '<!DOCTYPE html>\n' +
    '<html lang="en">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<title>' +
    title +
    '</title>\n' +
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
 * Create a HttpError object from simple arguments.
 *
 * @param {number} status
 * @param {Error|object} err
 * @param {string} [code]
 * @private
 */

function createHttpError(status: number, err?: (Error & SendErrorDetails) | SendErrorDetails, code?: ErrorCode) {
  if (err instanceof Error) {
    return createError(status, err, { expose: false })
  }

  const httpError = err ? createError(status, err) : createError(status)
  return code === undefined ? httpError : withCode(httpError, code)
}

/**
 * decodeURIComponent.
 *
 * Allows V8 to only deoptimize this fn instead of all
 * of send().
 *
 * @param {String} path
 * @api private
 */

function decode(path: string): string | -1 {
  // not in `send`: a path with nothing encoded is the same decoded
  const text = String(path)
  if (!text.includes('%')) return text

  try {
    return decodeURIComponent(text)
  } catch {
    return -1
  }
}

/**
 * Read the first byte of the file at `path`, and call back with whether there
 * was one.
 *
 * @param {string} path
 * @param {function} callback
 * @private
 */

function hasContent(path: string, callback: (err: NodeJS.ErrnoException | null, content: boolean) => void): void {
  fs.open(path, 'r', function onopen(err, fd) {
    if (err) return callback(err, false)
    fs.read(fd, Buffer.alloc(1), 0, 1, 0, function onread(err, bytesRead) {
      // a failed close leaves nothing to undo, and the read's answer stands
      fs.close(fd, function onclose() {
        callback(err, bytesRead > 0)
      })
    })
  })
}

/**
 * Determine if emitter has listeners of a given type.
 *
 * The way to do this check is done three different ways in Node.js >= 0.10
 * so this consolidates them into a minimal set using instance methods.
 *
 * @param {EventEmitter} emitter
 * @param {string} type
 * @returns {boolean}
 * @private
 */

function hasListeners(emitter: EventEmitter, type: string): boolean {
  return emitter.listenerCount(type) > 0
}

/**
 * Normalize the index option into an array.
 *
 * @param {boolean|string|array} val
 * @param {string} name
 * @param {string} code
 * @private
 */

function normalizeList(val: string | string[] | false, name: string, code: ErrorCode): string[] {
  const list = ([] as string[]).concat(val || [])

  for (let i = 0; i < list.length; i++) {
    if (typeof list[i] !== 'string') {
      throw withCode(new TypeError(name + ' must be array of strings or false'), code)
    }
  }

  return list
}

/**
 * Parse an HTTP Date into a number.
 *
 * @param {string} date
 * @private
 */

function parseHttpDate(date: OutgoingHttpHeader | undefined): number {
  const timestamp = date && Date.parse(date as string)

  return typeof timestamp === 'number' ? timestamp : NaN
}

/**
 * Parse a HTTP token list.
 *
 * @param {string} str
 * @private
 */

function parseTokenList(str: string): string[] {
  let end = 0
  const list: string[] = []
  let start = 0

  // gather tokens
  for (let i = 0, len = str.length; i < len; i++) {
    switch (str.charCodeAt(i)) {
      case 0x20 /*   */:
        if (start === end) {
          start = end = i + 1
        }
        break
      case 0x2c /* , */:
        if (start !== end) {
          list.push(str.substring(start, end))
        }
        start = end = i + 1
        break
      default:
        end = i + 1
        break
    }
  }

  // final token
  if (start !== end) {
    list.push(str.substring(start, end))
  }

  return list
}

/**
 * Set an object of headers on a response.
 *
 * @param {object} res
 * @param {object} headers
 * @private
 */

function setHeaders(res: ServerResponse, headers: OutgoingHttpHeaders): void {
  const keys = Object.keys(headers)

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] as string
    res.setHeader(key, headers[key] as OutgoingHttpHeader)
  }
}
