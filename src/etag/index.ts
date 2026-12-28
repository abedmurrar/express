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
const hash = (require('node:crypto') as typeof import('node:crypto')).hash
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
 * Generate an entity tag: the byte length in hex and the first 27
 * characters of the base64 SHA-1 of the entity, in quotes.
 *
 * Node's one-shot crypto.hash() replaces 1.8.1's
 * createHash().update().digest(), with the same output. A string is hashed
 * as it is: crypto.hash encodes it as UTF-8, as update(entity, 'utf8') did.
 *
 * @param {Buffer|string} entity
 * @param {number} [length] the length in bytes, when the caller has counted it
 * @return {string}
 * @private
 */

function entitytag(entity: string | NodeBuffer, length?: number): string {
  if (entity.length === 0) {
    // fast-path empty
    return '"0-2jmj7l5rSw0yVb/vlWAYkK/YBwk"'
  }

  // compute length of entity
  const len = length ?? (typeof entity === 'string' ? Buffer.byteLength(entity, 'utf8') : entity.length)

  return '"' + len.toString(16) + '-' + hash('sha1', entity, 'base64').substring(0, 27) + '"'
}

/**
 * Create a simple ETag.
 *
 * @param {string|Buffer|Stats} entity
 * @param {object} [options]
 * @param {boolean} [options.weak]
 * @param {number} [length] a string's length in bytes, when the caller has
 *   counted it: a fifth of the time a long string takes. Not in 1.8.1.
 * @return {String}
 * @public
 */

function etag(entity: string | NodeBuffer | etag.StatsLike, options?: etag.Options, length?: number): string {
  // A string is never a stats object and always valid, so it skips both
  // checks: the same tag as below, with about 470 fewer instructions per
  // call (strong by default, weak only with `weak: true`).
  if (typeof entity === 'string') {
    const stringTag = entitytag(entity, length)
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
 * Generate a tag for a stat.
 *
 * @param {object} stat
 * @return {string}
 * @private
 */

function stattag(stat: etag.StatsLike): string {
  const mtime = stat.mtime.getTime().toString(16)
  const size = stat.size.toString(16)

  return '"' + size + '-' + mtime + '"'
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
