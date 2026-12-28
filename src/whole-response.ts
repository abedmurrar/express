/*!
 * express
 * MIT Licensed
 */

'use strict'

/**
 * Sending a response with all its headers in one call. Not in Express 5.3.0.
 *
 * Node keeps every header given to `setHeader()` in an object with the names as
 * its keys, and reads that object back when it writes the headers. Headers given
 * to `writeHead()` as a list go straight to the text it sends. The bytes are the
 * same, for about a fifth less code per small request.
 */

import { Buffer } from 'node:buffer'
import type { ServerResponse } from 'node:http'
import type { ExpressResponse } from './response'

const http = require('node:http') as typeof import('node:http')

const { end, getHeader, getHeaderNames, getHeaders, hasHeader, setHeader, writeHead } = http.ServerResponse.prototype

/** The headers of a response sent with sendWhole(): a name, its value, the next name. */
const sentHeaders = Symbol('sentHeaders')

// @types/node has getRawHeaderNames on requests only
type SentResponse = ServerResponse & { [sentHeaders]: string[]; getRawHeaderNames(): string[] }

// An agent that wraps Node's methods before Express loads has to get every
// header as it always did. Its functions don't have the source of Node's; and
// where Node's own can't be recognized, nothing is sent this way.
const source = Function.prototype.toString
const nodesOwn =
  source.call(writeHead).includes('this._storeHeader(') &&
  source.call(end).includes('this._implicitHeader(') &&
  [getHeader, getHeaderNames, getHeaders, hasHeader, setHeader].every((method) =>
    source.call(method).includes('[kOutHeaders]')
  )

/**
 * Whether `res` can be sent with sendWhole(): a body goes with it, and nobody has
 * set a header or a status message, or has replaced a method that would see them.
 *
 * What rules out most responses comes first, so that they lose little time here:
 * an app that sends X-Powered-By has a header on each, and so do most others.
 */
export function canSendWhole(res: ExpressResponse): boolean {
  if (
    res.app.settings['x-powered-by'] === true ||
    !nodesOwn ||
    res.getHeaderNames !== getHeaderNames ||
    res.getHeaderNames().length !== 0
  ) {
    return false
  }
  const status = res.statusCode
  const { headers, method } = res.req
  return (
    status >= 200 &&
    status <= 999 &&
    status !== 204 &&
    status !== 205 &&
    status !== 304 &&
    method !== 'HEAD' &&
    // a request that may get a 304
    !headers['if-none-match'] &&
    !headers['if-modified-since'] &&
    res.statusMessage === undefined &&
    !res.headersSent &&
    res.setHeader === setHeader &&
    res.getHeader === getHeader &&
    res.getHeaders === getHeaders &&
    res.hasHeader === hasHeader &&
    res.writeHead === writeHead &&
    res.end === end
  )
}

/**
 * Send `body`, for a response that canSendWhole(), with the ETag `tag` makes of
 * it. Returns false, with nothing sent, if the app's own `req.fresh` says that the
 * client has this response already.
 */
export function sendWhole(
  res: ExpressResponse,
  type: string,
  body: string,
  tag: ((body: string | Buffer) => string) | undefined
): boolean {
  const length = Buffer.byteLength(body)
  // As many bytes as characters means ASCII, which Node writes together with the
  // headers. Other text is hashed as the bytes it's sent as.
  const ascii = length === body.length
  const chunk = ascii || tag === undefined ? body : Buffer.from(body)
  const headers = ['Content-Type', type, 'Content-Length', String(length)]
  if (tag !== undefined) headers.push('ETag', tag(chunk))

  // Node has no record of these headers, and req.fresh and loggers ask for them
  const sent = res as unknown as SentResponse
  sent[sentHeaders] = headers
  sent.getHeader = sentHeader
  sent.getHeaders = allSentHeaders
  sent.getHeaderNames = sentHeaderNames
  sent.getRawHeaderNames = sentRawHeaderNames
  sent.hasHeader = hasSentHeader

  if (res.req.fresh) {
    for (const name of ['getHeader', 'getHeaders', 'getHeaderNames', 'getRawHeaderNames', 'hasHeader'] as const) {
      delete (sent as Partial<SentResponse>)[name]
    }
    return false
  }

  res.writeHead(res.statusCode, headers)
  if (typeof chunk === 'string') res.end(chunk, ascii ? 'latin1' : 'utf8')
  else res.end(chunk)
  return true
}

function sentHeader(this: SentResponse, name: string): string | undefined {
  // Node's, which has no header here, refuses a name that isn't a string
  getHeader.call(this, name)
  return allSentHeaders.call(this)[name.toLowerCase()] as string | undefined
}

function hasSentHeader(this: SentResponse, name: string): boolean {
  hasHeader.call(this, name)
  return name.toLowerCase() in allSentHeaders.call(this)
}

function allSentHeaders(this: SentResponse): NodeJS.Dict<string> {
  const headers: NodeJS.Dict<string> = Object.create(null)
  const sent = this[sentHeaders]
  for (let i = 0; i < sent.length; i += 2) headers[(sent[i] as string).toLowerCase()] = sent[i + 1]
  return headers
}

function sentHeaderNames(this: SentResponse): string[] {
  return Object.keys(allSentHeaders.call(this))
}

function sentRawHeaderNames(this: SentResponse): string[] {
  return this[sentHeaders].filter((_, i) => i % 2 === 0)
}
