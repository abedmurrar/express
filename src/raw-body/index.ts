/*!
 * raw-body
 * Copyright(c) 2013-2014 Jonathan Ong
 * Copyright(c) 2014-2022 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { CreateHttpErrorModule } from '../http-errors'
import type { Buffer } from 'node:buffer'
import type { EventEmitter } from 'node:events'

/**
 * A stream, as this module reads it: an EventEmitter (streams1), or a
 * Readable, whose state it checks for an encoding.
 * @private
 */
interface StreamLike extends EventEmitter {
  _decoder?: unknown
  _readableState?: { encoding?: unknown; decoder?: unknown } | null
  readable?: unknown
  pause?: unknown
  unpipe?: unknown
}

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
 * The body, while it is read: a string when decoding, the chunks when not,
 * and null once the listeners are removed.
 * @private
 */
type Body = string | Buffer[] | null

/**
 * The callback readStream() calls: with the error alone, or with null and
 * the body.
 * @private
 */
type ReadCallback = (...args: unknown[]) => void

/**
 * A decoder from Express's src/charset.ts, in place of iconv-lite's.
 * @private
 */
type Decoder = import('../charset').Decoder

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 *
 * 3.0.2 tried `require('async_hooks')` and fell back to `{}`; it is there
 * on every Node.js this fork runs on. AsyncResource is still read from the
 * module at each call, as 3.0.2 does.
 *
 * 3.0.2 uses the global Buffer; NodeBuffer is the same object, from
 * node:buffer.
 *
 * 3.0.2 also required `unpipe`; its function is ported as unpipe() below.
 * @private
 */

const asyncHooks = require('node:async_hooks') as typeof import('node:async_hooks')
const { Buffer: NodeBuffer } = require('node:buffer') as typeof import('node:buffer')
const bytes = require('../bytes') as typeof import('../bytes')
const createError = require('../http-errors') as CreateHttpErrorModule
// Express's TextDecoder-based decoding, in place of iconv-lite (see
// src/charset.ts and VENDORED.md)
const charset = require('../charset') as typeof import('../charset')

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
 * Get the decoder for a given encoding.
 *
 * @param {string} encoding
 * @private
 */

function getDecoder(encoding: unknown): Decoder | null {
  if (!encoding) return null

  // any value: made a string the way iconv-lite made one (`'' + encoding`),
  // so an error from its conversion is passed on, as in 3.0.2
  const label = '' + (encoding as string)

  try {
    return charset.getDecoder(label)
  } catch {
    // the encoding was not found
    throw createError(415, 'specified encoding unsupported', {
      encoding: encoding,
      type: 'encoding.unsupported'
    })
  }
}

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
    return readStream(readable, encoding, length, limit, wrap(done as ReadCallback))
  }

  return new Promise(function executor(resolve, reject) {
    readStream(readable, encoding, length, limit, function onRead(err: unknown, buf: unknown) {
      if (err) return reject(err)
      resolve(buf)
    })
  })
}

/**
 * Halt a stream.
 *
 * @param {Object} stream
 * @private
 */

function halt(stream: StreamLike): void {
  // unpipe everything from the stream
  unpipe(stream)

  // pause stream
  if (typeof stream.pause === 'function') {
    stream.pause()
  }
}

/**
 * Unpipe a stream from all its destinations.
 *
 * Ported from unpipe 1.0.0 (https://github.com/stream-utils/unpipe),
 * Copyright(c) 2015 Douglas Christopher Wilson, MIT Licensed. A stream
 * with an unpipe() method gets Node.js's own stream.unpipe(), with no
 * arguments. One without (an EventEmitter, or node:stream's legacy Stream,
 * whose pipe() Node.js 22+ still has) is unpiped as unpipe 1.0.0 does it:
 * if a 'data' listener is named `ondata`, as legacy pipe()'s is, each
 * 'close' listener named `cleanup` or `onclose` (legacy pipe()'s names) is
 * called on the stream, in order. Not ported, because getRawBody() has
 * already checked the stream is an object: the TypeError for no stream.
 *
 * @param {object} stream
 * @private
 */

function unpipe(stream: StreamLike): void {
  if (typeof stream.unpipe === 'function') {
    // new-style
    stream.unpipe()
    return
  }

  // Node.js 0.8 hack
  if (!hasPipeDataListeners(stream)) {
    return
  }

  const listeners = stream.listeners('close')

  for (let i = 0; i < listeners.length; i++) {
    // i < listeners.length
    const listener = listeners[i]!

    if (listener.name !== 'cleanup' && listener.name !== 'onclose') {
      continue
    }

    // invoke the listener
    listener.call(stream)
  }
}

/**
 * Determine if there are Node.js pipe-like data listeners.
 *
 * Ported from unpipe 1.0.0's hasPipeDataListeners().
 * @private
 */

function hasPipeDataListeners(stream: StreamLike): boolean {
  const listeners = stream.listeners('data')

  for (let i = 0; i < listeners.length; i++) {
    // i < listeners.length
    if (listeners[i]!.name === 'ondata') {
      return true
    }
  }

  return false
}

/**
 * Read the data from the stream.
 *
 * @param {object} stream
 * @param {string} encoding
 * @param {number} length
 * @param {number} limit
 * @param {function} callback
 * @public
 */

function readStream(
  stream: StreamLike,
  encoding: unknown,
  length: number | null,
  limit: number | null,
  callback: ReadCallback
): undefined {
  let complete = false
  let sync = true
  // declared here, as 3.0.2's `var` is: cleanup() sets it to null, and runs
  // on the early returns below too
  let buffer: Body | undefined

  // check the length and limit options.
  // note: we intentionally leave the stream paused,
  // so users should handle the stream themselves.
  if (limit !== null && length !== null && length > limit) {
    return done(
      createError(413, 'request entity too large', {
        expected: length,
        length: length,
        limit: limit,
        type: 'entity.too.large'
      })
    )
  }

  // streams1: assert request encoding is buffer.
  // streams2+: assert the stream encoding is buffer.
  //   stream._decoder: streams1
  //   state.encoding: streams2
  //   state.decoder: streams2, specifically < 0.10.6
  const state = stream._readableState
  if (stream._decoder || (state && (state.encoding || state.decoder))) {
    // developer error
    return done(
      createError(500, 'stream encoding should not be set', {
        type: 'stream.encoding.set'
      })
    )
  }

  if (typeof stream.readable !== 'undefined' && !stream.readable) {
    return done(
      createError(500, 'stream is not readable', {
        type: 'stream.not.readable'
      })
    )
  }

  let received = 0
  let decoder: Decoder | null

  try {
    decoder = getDecoder(encoding)
  } catch (err) {
    return done(err)
  }

  buffer = decoder ? '' : []

  // attach listeners
  stream.on('aborted', onAborted)
  stream.on('close', cleanup)
  stream.on('data', onData)
  stream.on('end', onEnd)
  stream.on('error', onEnd)

  // mark sync section complete
  sync = false

  // called with the error alone, or with null and the body; the callback
  // gets the same arguments (3.0.2 copies `arguments` into an array)
  function done(...args: [err: unknown, body?: unknown]): undefined {
    // mark complete
    complete = true

    if (sync) {
      process.nextTick(invokeCallback)
    } else {
      invokeCallback()
    }

    function invokeCallback(): void {
      cleanup()

      if (args[0]) {
        // halt the stream on error
        halt(stream)
      }

      callback.apply(null, args)
    }

    return undefined
  }

  function onAborted(): void {
    if (complete) return

    done(
      createError(400, 'request aborted', {
        code: 'ECONNABORTED',
        expected: length,
        length: length,
        received: received,
        type: 'request.aborted'
      })
    )
  }

  // buffer is null here only once cleanup() has run, if an emit() already
  // in progress still calls this listener: then, as in 3.0.2, a string
  // body becomes 'null' plus the text, and push() throws
  function onData(chunk: Buffer): void {
    if (complete) return

    received += chunk.length

    if (limit !== null && received > limit) {
      done(
        createError(413, 'request entity too large', {
          limit: limit,
          received: received,
          type: 'entity.too.large'
        })
      )
    } else if (decoder) {
      buffer = (buffer as string) + decoder.write(chunk)
    } else {
      ;(buffer as Buffer[]).push(chunk)
    }
  }

  function onEnd(err?: unknown): void {
    if (complete) return
    if (err) return done(err)

    if (length !== null && received !== length) {
      done(
        createError(400, 'request size did not match content length', {
          expected: length,
          length: length,
          received: received,
          type: 'request.size.invalid'
        })
      )
    } else {
      // buffer is null here only once cleanup() has run, as in onData()
      const string = decoder ? (buffer as string) + (decoder.end() || '') : NodeBuffer.concat(buffer as Buffer[])
      done(null, string)
    }
  }

  function cleanup(): void {
    buffer = null

    stream.removeListener('aborted', onAborted)
    stream.removeListener('data', onData)
    stream.removeListener('end', onEnd)
    stream.removeListener('error', onEnd)
    stream.removeListener('close', cleanup)
  }

  return undefined
}

/**
 * Wrap function with async resource.
 * AsyncResource.bind static method backported.
 *
 * 3.0.2 returned the function unwrapped where there is no AsyncResource or
 * no runInAsyncScope; every Node.js this fork runs on has both.
 * @private
 */

function wrap(fn: ReadCallback): ReadCallback {
  // create anonymous resource
  const res = new asyncHooks.AsyncResource(fn.name || 'bound-anonymous-fn')

  // return bound function
  return res.runInAsyncScope.bind(res, fn, null)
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
