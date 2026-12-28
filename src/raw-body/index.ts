/*!
 * raw-body
 * Copyright(c) 2013-2014 Jonathan Ong
 * Copyright(c) 2014-2022 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { Buffer } from 'node:buffer'

/**
 * The options, as this module reads them: any value, read for these three
 * properties, each passed on as it is.
 * @private
 */
interface OptionsLike {
  encoding?: unknown
  limit?: unknown
  length?: unknown
}

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 *
 * Reading the stream is in read-stream.ts, which our body-parser calls by
 * itself; in 3.0.2 it is all one file.
 * @private
 */

const bytes = require('../bytes') as typeof import('../bytes')
const { readStream, wrap } = require('./read-stream') as typeof import('./read-stream')

import type { ReadCallback, StreamLike } from './read-stream'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = getRawBody` alone. A file with an
 * ES `export` (even of types only) also gets tsc's `__esModule` marker,
 * which `import` then lists as a name; 3.0.2 has none.
 * @public
 */

export = getRawBody

/**
 * Get the raw body of a stream (typically HTTP).
 *
 * @param {object} stream
 * @param {object|string|function} [options]
 * @param {function} [callback]
 * @public
 */

function getRawBody(stream: unknown, options?: unknown, callback?: unknown): Promise<unknown> | undefined {
  let done = callback
  let opts = (options || {}) as OptionsLike

  // light validation
  if (stream === undefined) {
    throw new TypeError('argument stream is required')
  } else if (typeof stream !== 'object' || stream === null || typeof (stream as { on?: unknown }).on !== 'function') {
    throw new TypeError('argument stream must be a stream')
  }

  if (options === true || typeof options === 'string') {
    // short cut for encoding
    opts = {
      encoding: options
    }
  }

  if (typeof options === 'function') {
    done = options
    opts = {}
  }

  // validate callback is a function, if provided
  if (done !== undefined && typeof done !== 'function') {
    throw new TypeError('argument callback must be a function')
  }

  // require the callback without promises (read when called, as in 3.0.2,
  // so a global Promise removed afterwards is noticed)
  if (!done && !(global as { Promise?: unknown }).Promise) {
    throw new TypeError('argument callback is required')
  }

  // get encoding
  const encoding = opts.encoding !== true ? opts.encoding : 'utf-8'

  // convert the limit to an integer (bytes.parse() takes any value, and
  // returns null for what it can't parse)
  const limit = bytes.parse(opts.limit as string | number)

  // convert the expected length to an integer: isNaN() and parseInt() get
  // the option as it is, as in 3.0.2, so '' and true make NaN, and a
  // Symbol throws
  const length = opts.length != null && !isNaN(opts.length as number) ? parseInt(opts.length as string, 10) : null

  const readable = stream as StreamLike

  if (done) {
    // classic callback style
    const { name } = done as ReadCallback
    return readStream(readable, encoding, length, limit, wrap(done as ReadCallback, name || 'bound-anonymous-fn'))
  }

  return new Promise(function executor(resolve, reject) {
    readStream(readable, encoding, length, limit, function onRead(err: unknown, buf: unknown) {
      if (err) return reject(err)
      resolve(buf)
    })
  })
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace getRawBody {
  /** The encoding option: a charset TextDecoder has, or `true` for utf-8. */
  export type Encoding = string | true

  /** The options getRawBody() takes. */
  export interface Options {
    /**
     * The expected length of the stream.
     */
    length?: number | string | null
    /**
     * The byte limit of the body. This is the number of bytes or any string
     * format supported by `bytes`, for example `1000`, `'500kb'` or `'3mb'`.
     */
    limit?: number | string | null
    /**
     * The encoding to use to decode the body into a string. By default, a
     * `Buffer` instance will be returned when no encoding is specified. Most
     * likely, you want `utf-8`, so setting encoding to `true` will decode as
     * `utf-8`. You can use any charset Node.js's TextDecoder has.
     */
    encoding?: Encoding | null
  }

  /** The errors getRawBody() creates. */
  export interface RawBodyError extends Error {
    /**
     * The limit in bytes.
     */
    limit?: number
    /**
     * The expected length of the stream.
     */
    length?: number
    expected?: number
    /**
     * The received bytes.
     */
    received?: number
    /**
     * The encoding.
     */
    encoding?: string
    /**
     * The corresponding status code for the error.
     */
    status: number
    statusCode: number
    /**
     * The error type.
     */
    type: string
  }

  /** The `getRawBody` function, with 3.0.2's overloads. */
  export interface GetRawBody {
    (stream: NodeJS.ReadableStream, callback: (err: RawBodyError, body: Buffer) => void): void
    (
      stream: NodeJS.ReadableStream,
      options: (Options & { encoding: Encoding }) | Encoding,
      callback: (err: RawBodyError, body: string) => void
    ): void
    (stream: NodeJS.ReadableStream, options: Options, callback: (err: RawBodyError, body: Buffer) => void): void
    (stream: NodeJS.ReadableStream, options: (Options & { encoding: Encoding }) | Encoding): Promise<string>
    (stream: NodeJS.ReadableStream, options?: Options): Promise<Buffer>
  }
}
