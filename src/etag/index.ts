/*!
 * etag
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
const crypto = require('node:crypto') as typeof import('node:crypto')
const createHash = crypto.createHash
const hash = crypto.hash
const Stats = (require('node:fs') as typeof import('node:fs')).Stats

import type { Buffer as NodeBuffer } from 'node:buffer'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = etag` alone. A file with an ES
 * `export` (even of types only) also gets tsc's `__esModule` marker, which
 * `import` then lists as a name; 1.8.1 has none.
 * @public
 */

export = etag

/**
 * Module variables.
 * @private
 */

const toString = Object.prototype.toString

/**
 * Above this many bytes, crypto.hash() is no faster than createHash(), and
 * etag 2.0.0 streams through createHash() instead. The same digest either way.
 * @private
 */

const ONESHOT_MAX_LENGTH = 100 * 1024

/**
 * Generate an entity tag in etag 2.0.0's format: the byte length in base 32,
 * `~`, and the base64url SHA-256 of the entity, in quotes (jshttp/etag#65).
 *
 * 6.x (MIGRATING-6.md): 1.8.1's tag was the length in hex, `-`, and the
 * first 27 characters of the base64 SHA-1. A string is hashed as UTF-8.
 *
 * @param {Buffer|string} entity
 * @return {string}
 * @private
 */

function entitytag(entity: string | NodeBuffer): string {
  if (entity.length === 0) {
    // the SHA-256 of nothing
    return '"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"'
  }

  // compute length of entity
  const len = typeof entity === 'string' ? Buffer.byteLength(entity, 'utf8') : entity.length
  const digest =
    len <= ONESHOT_MAX_LENGTH
      ? hash('sha256', entity, 'base64url')
      : createHash('sha256').update(entity).digest('base64url')

  return '"' + len.toString(32) + '~' + digest + '"'
}

/**
 * Create a simple ETag.
 *
 * @param {string|Buffer|Stats} entity
 * @param {object} [options]
 * @param {boolean} [options.weak]
 * @return {String}
 * @public
 */

function etag(entity: string | NodeBuffer | etag.StatsLike, options?: etag.Options): string {
  // A string is never a stats object and always valid, so it skips both
  // checks: the same tag as below, with about 470 fewer instructions per
  // call (strong by default, weak only with `weak: true`).
  if (typeof entity === 'string') {
    const stringTag = entitytag(entity)
    return options && typeof options.weak === 'boolean' && options.weak ? 'W/' + stringTag : stringTag
  }

  if (entity == null) {
    throw new TypeError('argument entity is required')
  }

  // support fs.Stats object
  const isStats = isstats(entity)
  const weak = options && typeof options.weak === 'boolean' ? options.weak : isStats

  // validate argument
  if (!isStats && !Buffer.isBuffer(entity)) {
    throw new TypeError('argument entity must be string, Buffer, or fs.Stats')
  }

  // generate entity tag
  const tag = isStats ? stattag(entity as etag.StatsLike) : entitytag(entity as NodeBuffer)

  return weak ? 'W/' + tag : tag
}

/**
 * Determine if object is a Stats object.
 *
 * @param {object} obj
 * @return {boolean}
 * @api private
 */

function isstats(obj: unknown): boolean {
  // genuine fs.Stats
  if (typeof Stats === 'function' && obj instanceof Stats) {
    return true
  }

  // quack quack
  if (!obj || typeof obj !== 'object') {
    return false
  }

  const o = obj as Record<string, unknown>

  return (
    'ctime' in o &&
    toString.call(o.ctime) === '[object Date]' &&
    'mtime' in o &&
    toString.call(o.mtime) === '[object Date]' &&
    'ino' in o &&
    typeof o.ino === 'number' &&
    'size' in o &&
    typeof o.size === 'number'
  )
}

/**
 * Generate a tag for a stat in etag 2.0.0's format: the size and the
 * modification time in milliseconds, both in base 32, with `~` between them.
 * 1.8.1 wrote both in hex with `-` between them.
 *
 * @param {object} stat
 * @return {string}
 * @private
 */

function stattag(stat: etag.StatsLike): string {
  const ms = stat.mtime.getTime()
  // as etag 2.0.0 writes it: through BigInt when the time is a safe integer
  const mtime = Number.isSafeInteger(ms) ? BigInt(ms).toString(32) : ms.toString(32)
  const size = stat.size.toString(32)

  return '"' + size + '~' + mtime + '"'
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace etag {
  /** Options for `etag()`. */
  export interface Options {
    /** A weak (`W/`) tag. The default is weak for stats and strong otherwise. */
    weak?: boolean | undefined
  }

  /** What `etag()` accepts as a stats object: an `fs.Stats`, or an object with its four fields. */
  export interface StatsLike {
    ctime: Date
    mtime: Date
    ino: number
    size: number
  }

  /** The type of the `etag` function this module exports. */
  export type ETag = (entity: string | NodeBuffer | StatsLike, options?: Options) => string
}
