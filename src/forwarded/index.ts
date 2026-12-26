/*!
 * forwarded
 * Copyright(c) 2014-2017 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { IncomingMessage } from 'node:http'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = forwarded` alone, with no
 * `__esModule` marker, as in 0.2.0.
 * @public
 */

export = forwarded

/**
 * Get all addresses in the request, using the `X-Forwarded-For` header.
 *
 * The first entry is the socket address, which is `undefined` when the
 * socket has none (closed, say); `@types/forwarded`'s `string[]` is kept.
 * @public
 */

function forwarded(req: IncomingMessage): string[] {
  if (!req) {
    throw new TypeError('argument req is required')
  }

  // simple header parsing
  const proxyAddrs = parse((req.headers['x-forwarded-for'] || '') as string)
  const socketAddr = getSocketAddr(req) as string
  const addrs = [socketAddr].concat(proxyAddrs)

  // return all addresses
  return addrs
}

/**
 * Get the socket address for a request.
 *
 * As in 0.2.0, `req.socket` is read twice when it is set, and `req.connection`
 * only when it isn't.
 * @private
 */

function getSocketAddr(req: IncomingMessage): string | undefined {
  return req.socket ? req.socket.remoteAddress : req.connection.remoteAddress
}

/**
 * Parse the X-Forwarded-For header.
 *
 * The header is used as it is, as in 0.2.0: a header that isn't a string (an
 * array, say) is read with `length` and `charCodeAt`, which may throw.
 * @private
 */

function parse(header: string): string[] {
  let end = header.length
  const list: string[] = []
  let start = header.length

  // gather addresses, backwards
  for (let i = header.length - 1; i >= 0; i--) {
    switch (header.charCodeAt(i)) {
      case 0x20 /*   */:
      // Not in forwarded 0.2.0: HTAB is optional whitespace too (RFC 9110),
      // from jshttp/forwarded c46311fa (#49), unreleased
      case 0x09 /* \t */:
        if (start === end) {
          start = end = i
        }
        break
      case 0x2c /* , */:
        if (start !== end) {
          list.push(header.substring(start, end))
        }
        start = end = i
        break
      default:
        start = i
        break
    }
  }

  // final address
  if (start !== end) {
    list.push(header.substring(start, end))
  }

  return list
}
