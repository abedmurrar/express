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
import type { OwnETagFunction } from './utils'

const http = require('node:http') as typeof import('node:http')

const { end, getHeader, getHeaderNames, getHeaders, hasHeader, setHeader, writeHead } = http.ServerResponse.prototype

/** The headers of a response sent in one call: a name, its value, the next name. */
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
 * Whether `res` can be sent with sendWhole() or sendRedirect(), with `status`: it
 * is one that has a body, and nobody has set a header or a status message, or has
 * replaced a method that would see them.
 *
 * What rules out most responses comes first, so that they lose little time here.
 */
export function canSendWhole(res: ExpressResponse, status: number = res.statusCode): boolean {
  if (
    !nodesOwn ||
    // compared before one is called: a stand-in for a response may have its own
    res.setHeader !== setHeader ||
    res.getHeader !== getHeader ||
    res.getHeaderNames !== getHeaderNames ||
    res.getHeaders !== getHeaders ||
    res.hasHeader !== hasHeader ||
    res.writeHead !== writeHead ||
    res.end !== end ||
    res.getHeaderNames().length !== 0
  ) {
    return false
  }
  return (
    status >= 200 &&
    status <= 999 &&
    status !== 204 &&
    status !== 205 &&
    status !== 304 &&
    res.statusMessage === undefined &&
    !res.headersSent &&
    // Node sends nothing to a client that has left, and doesn't count the headers as
    // sent, so a second answer does nothing. writeHead() would make it throw
    !res.destroyed
  )
}

/**
 * Send `body`, for a response that canSendWhole(), with the ETag `tag` makes of
 * it, or a 304 without the body if `req.fresh` says that the client has it already.
 */
export function sendWhole(res: ExpressResponse, type: string, body: string, tag: OwnETagFunction | undefined): void {
  const length = Buffer.byteLength(body)
  const headers = ['Content-Type', type, 'Content-Length', String(length)]
  if (tag !== undefined) headers.push('ETag', tag(body, undefined, length))

  const sent = remember(res, headers)

  let fresh: boolean
  try {
    fresh = res.req.fresh
  } catch (err) {
    // an app's own; the error's response starts without these headers
    for (const name of ['getHeader', 'getHeaders', 'getHeaderNames', 'getRawHeaderNames', 'hasHeader'] as const) {
      delete (sent as Partial<SentResponse>)[name]
    }
    throw err
  }

  if (fresh) {
    sent[sentHeaders] = headers.slice(4)
    res.writeHead(304, sent[sentHeaders])
    res.end()
    return
  }

  write(res, headers, body, length)
}

/**
 * Send a redirect to `address`, an encoded URL, with `body`, for a response that
 * canSendWhole(). `type` is undefined for a client that takes none of the bodies.
 */
export function sendRedirect(res: ExpressResponse, address: string, type: string | undefined, body: string): void {
  const length = Buffer.byteLength(body)
  const headers = ['Location', address, 'Vary', 'Accept']
  if (type !== undefined) headers.push('Content-Type', type)
  headers.push('Content-Length', String(length))
  remember(res, headers)
  write(res, headers, body, length)
}

function write(res: ExpressResponse, headers: string[], body: string, length: number): void {
  res.writeHead(res.statusCode, headers)
  if (res.req.method === 'HEAD') {
    res.end()
    return
  }
  // as many bytes as characters means ASCII, which is the same in latin1
  res.end(body, length === body.length ? 'latin1' : 'utf8')
}

/** Node has no record of headers given to writeHead(), and req.fresh and loggers ask for them. */
function remember(res: ExpressResponse, headers: string[]): SentResponse {
  const sent = res as unknown as SentResponse
  sent[sentHeaders] = headers
  sent.getHeader = sentHeader
  sent.getHeaders = allSentHeaders
  sent.getHeaderNames = sentHeaderNames
  sent.getRawHeaderNames = sentRawHeaderNames
  sent.hasHeader = hasSentHeader
  return sent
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
