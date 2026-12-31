/*!
 * serve-static
 * Copyright(c) 2010 Sencha Inc.
 * Copyright(c) 2011 TJ Holowaychuk
 * Copyright(c) 2014-2016 Douglas Christopher Wilson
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
const encodeUrl = require('../encodeurl') as typeof import('../encodeurl')
const escapeHtml = require('../escape-html') as typeof import('../escape-html')
const parseUrl = require('../parseurl') as typeof import('../parseurl')
const resolve = (require('path') as typeof import('path')).resolve
const send = require('../send') as SendFunction
const url = require('url') as typeof import('url')
const withCode = (require('../error-code') as typeof import('../error-code')).withCode

import type { Stats } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Url } from 'node:url'
import type { HttpError } from '../http-errors'
import type { SendFunction, SendOptions, SendStream } from '../send'

/**
 * `serveStatic()` options: its own three, plus every `send()` option, which
 * it passes on.
 */
export interface ServeStaticOptions extends SendOptions {
  /** next() on client errors (a 404 or a bad request) instead of next(err), defaulting to true */
  fallthrough?: boolean | undefined
  /** redirect a directory to its path with a trailing "/", defaulting to true */
  redirect?: boolean | undefined
  /** called as setHeaders(res, path, stat) before the headers are sent */
  setHeaders?: ((res: ServerResponse, path: string, stat: Stats) => unknown) | undefined
}

/** The middleware `serveStatic()` returns. */
export type ServeStaticHandler = (req: IncomingMessage, res: ServerResponse, next: (err?: HttpError) => void) => void

/** `serveStatic` itself. */
export type ServeStaticFunction = (root: string, options?: ServeStaticOptions) => ServeStaticHandler

/**
 * Module exports.
 * @public
 */

module.exports = createServeStatic

/**
 * The exported function keeps upstream's name, `serveStatic`. Its declaration
 * is named `createServeStatic` so the coverage report doesn't list two
 * functions called `serveStatic` (the middleware below keeps that name).
 * @private
 */

Object.defineProperty(createServeStatic, 'name', { value: 'serveStatic' })

/**
 * A path that isn't written the plain way: a letter, a digit or one of `-._~/\`
 * is encoded, or there is a `\`, an empty segment, or one that is `.` or `..`.
 * @private
 */

const DISGUISED = /%(?:2[DEF]|3\d|[46][1-9A-F]|[57][\dA]|5[CF]|7E)|\\|\/\/|\/\.\.?(?:\/|$)/i

/**
 * In place of `SendStream#send` for a disguised path: the file it leads to counts
 * as missing. Not in serve-static 2.2.1, where `/%61dmin/a.pdf` and `//admin/a.pdf`
 * gave the file of `/admin/a.pdf` past an `app.use('/admin', checkLogin)`, which is
 * compared with the path as it was written.
 * @private
 */

function notServed(this: SendStream): void {
  this.error(404, undefined, 'EXPRESS_ERR_SEND_NOT_FOUND')
}

/**
 * @param {string} root
 * @param {object} [options]
 * @return {function}
 * @public
 */

function createServeStatic(root: string, options?: ServeStaticOptions): ServeStaticHandler {
  if (!root) {
    throw withCode(new TypeError('root path required'), 'EXPRESS_ERR_STATIC_ROOT_REQUIRED')
  }

  if (typeof root !== 'string') {
    throw withCode(new TypeError('root path must be a string'), 'EXPRESS_ERR_STATIC_ROOT_NOT_STRING')
  }

  // copy options object
  const opts = Object.create(options || null) as ServeStaticOptions

  // fall-though
  const fallthrough = opts.fallthrough !== false

  // default redirect
  const redirect = opts.redirect !== false

  // headers listener
  const setHeaders = opts.setHeaders

  if (setHeaders && typeof setHeaders !== 'function') {
    throw withCode(new TypeError('option setHeaders must be function'), 'EXPRESS_ERR_STATIC_SET_HEADERS_NOT_FUNCTION')
  }

  // setup options for send
  opts.maxage = opts.maxage || opts.maxAge || 0
  opts.root = resolve(root)

  // construct directory listener
  const onDirectory = redirect ? createRedirectDirectoryListener() : createNotFoundDirectoryListener()

  return function serveStatic(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (fallthrough) {
        return next()
      }

      // method not allowed
      res.statusCode = 405
      res.setHeader('Allow', 'GET, HEAD')
      // not in serve-static 2.2.1: only without a Transfer-Encoding, as in send
      if (!res.getHeader?.('Transfer-Encoding')) res.setHeader('Content-Length', '0')
      res.end()
      return
    }

    let forwardError = !fallthrough
    let path = (parseUrl(req) as Url).pathname as string

    // make sure redirect occurs at mount. The original URL is parsed only
    // here, where it's read, not on every request
    if (path === '/' && ((parseUrl.original(req) as Url).pathname as string).substr(-1) !== '/') {
      path = ''
    }

    // create send stream
    const stream = send(req, path, opts)

    // add directory handler
    stream.on('directory', onDirectory)

    // add headers listener
    if (setHeaders) {
      stream.on('headers', setHeaders)
    }

    if (DISGUISED.test(path)) {
      stream.send = notServed
    } else if (fallthrough) {
      // add file listener for fallthrough
      stream.on('file', function onFile() {
        // once file is determined, always forward error
        forwardError = true
      })
      stream._onMissing = next
    }

    // forward errors
    stream.on('error', function error(err: HttpError) {
      if (forwardError || !(err.statusCode < 500)) {
        next(err)
        return
      }

      next()
    })

    // pipe
    stream.pipe(res)
  }
}

/**
 * Collapse all leading slashes into a single slash
 * @private
 */
function collapseLeadingSlashes(str: string): string {
  let i = 0
  for (; i < str.length; i++) {
    if (str.charCodeAt(i) !== 0x2f /* / */) {
      break
    }
  }

  return i > 1 ? '/' + str.substr(i) : str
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
 * Create a directory listener that just 404s.
 * @private
 */

function createNotFoundDirectoryListener() {
  return function notFound(this: SendStream) {
    this.error(404, undefined, 'EXPRESS_ERR_SEND_IS_DIRECTORY')
  }
}

/**
 * Create a directory listener that performs a redirect.
 * @private
 */

function createRedirectDirectoryListener() {
  return function redirect(this: SendStream, res: ServerResponse) {
    if (this.hasTrailingSlash()) {
      this.error(404, undefined, 'EXPRESS_ERR_SEND_IS_DIRECTORY')
      return
    }

    // Not in serve-static 2.2.1, where setHeader threw, out of the callback of
    // fs.stat, and ended the process: a timeout's answer, for example, is sent
    // while the disk is still looking. As send does for a file
    if (res.headersSent) {
      this.headersAlreadySent()
      return
    }

    // get original URL
    const originalUrl = parseUrl.original(this.req) as Url

    // append trailing slash, on a copy: parseurl keeps this object on the
    // request, for whoever parses the same URL next
    const redirectUrl = { ...originalUrl, pathname: collapseLeadingSlashes(originalUrl.pathname + '/') }

    // reformat the URL
    const loc = encodeUrl(url.format(redirectUrl))
    const doc = createHtmlDocument('Redirecting', 'Redirecting to ' + escapeHtml(loc))

    // send redirect response
    res.statusCode = 301
    res.setHeader('Content-Type', 'text/html; charset=UTF-8')
    // not in serve-static 2.2.1: only without a Transfer-Encoding, as in send
    if (!res.getHeader?.('Transfer-Encoding')) res.setHeader('Content-Length', Buffer.byteLength(doc))
    res.setHeader('Content-Security-Policy', "default-src 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Location', loc)

    // not in serve-static 2.2.1: as `end` in src/send, for a header that Node
    // refuses only now
    try {
      res.end(doc)
    } catch (err) {
      this.error(500, err as Error)
    }
  }
}
