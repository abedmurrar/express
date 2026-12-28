/*!
 * mime-types
 * Copyright(c) 2014 Jonathan Ong
 * Copyright(c) 2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 * @private
 */

import db = require('mime-db')
import path = require('path')
import mimeScore = require('./mimeScore')

// Taken when the module loads, as in 3.0.2
const extname = path.extname

/**
 * Module variables.
 * @private
 */

// Matches every string: after the spaces and the type, the next character is
// a `;`, a space or the end. So 3.0.2's `match &&` tests on its result can't
// be false, and are left out.
const EXTRACT_TYPE_REGEXP = /^\s*([^;\s]*)(?:;|\s|$)/
const TEXT_TYPE_REGEXP = /^text\//i

/**
 * The exports object. The functions read `lookup`, `charset`, `types` and
 * `extensions` from it when they are called, as 3.0.2's read them from
 * `exports`, so replacing one changes what the others use.
 * @private
 */

interface MimeTypes {
  charset: typeof charset
  charsets: { lookup: typeof charset }
  contentType: typeof contentType
  extension: typeof extension
  extensions: Record<string, string[]>
  lookup: typeof lookup
  types: Record<string, string>
  _extensionConflicts: [string, string | undefined, string][]
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = mimeTypes` alone, which tsc puts
 * at the end of index.js, with no `__esModule` marker, as in 3.0.2. Node's
 * `import` takes the names it lists from the `module.exports.charset =` and
 * following lines, as from 3.0.2's `exports.charset =` lines. At run time
 * they write to the first exports object; `mimeTypes` gets the same values,
 * in the same order. test/property.js checks both.
 * @public
 */

const mimeTypes = {} as MimeTypes
mimeTypes.charset = charset
mimeTypes.charsets = { lookup: charset }
mimeTypes.contentType = contentType
mimeTypes.extension = extension
mimeTypes.extensions = Object.create(null)
mimeTypes.lookup = lookup
mimeTypes.types = Object.create(null)
mimeTypes._extensionConflicts = []

module.exports.charset = mimeTypes.charset
module.exports.charsets = mimeTypes.charsets
module.exports.contentType = mimeTypes.contentType
module.exports.extension = mimeTypes.extension
module.exports.extensions = mimeTypes.extensions
module.exports.lookup = mimeTypes.lookup
module.exports.types = mimeTypes.types
module.exports._extensionConflicts = mimeTypes._extensionConflicts
export = mimeTypes

// Populate the extensions/types maps
populateMaps(mimeTypes.extensions, mimeTypes.types)

/**
 * Get the default charset for a MIME type.
 *
 * @param {string} type
 * @return {false|string}
 */

function charset(type: string): false | string {
  if (!type || typeof type !== 'string') {
    return false
  }

  // TODO: use media-typer
  const match = EXTRACT_TYPE_REGEXP.exec(type) as RegExpExecArray
  const mime = db[(match[1] as string).toLowerCase()]

  if (mime && mime.charset) {
    return mime.charset
  }

  // default text/* to utf-8
  if (TEXT_TYPE_REGEXP.test(match[1] as string)) {
    return 'UTF-8'
  }

  return false
}

/**
 * Create a full Content-Type header given a MIME type or extension.
 *
 * @param {string} str
 * @return {false|string}
 */

function contentType(str: string): false | string {
  // TODO: should this even be in this module?
  if (!str || typeof str !== 'string') {
    return false
  }

  let mime = str.indexOf('/') === -1 ? mimeTypes.lookup(str) : str

  if (!mime) {
    return false
  }

  // TODO: use content-type or other module
  if (mime.indexOf('charset') === -1) {
    const charset = mimeTypes.charset(mime)
    if (charset) mime += '; charset=' + charset.toLowerCase()
  }

  return mime
}

/**
 * Get the default extension for a MIME type.
 *
 * @param {string} type
 * @return {false|string}
 */

function extension(type: string): false | string {
  if (!type || typeof type !== 'string') {
    return false
  }

  // TODO: use media-typer
  const match = EXTRACT_TYPE_REGEXP.exec(type) as RegExpExecArray

  // get extensions
  const exts = mimeTypes.extensions[(match[1] as string).toLowerCase()]

  if (!exts || !exts.length) {
    return false
  }

  return exts[0] as string
}

/**
 * Lookup the MIME type for a file path/extension.
 *
 * @param {string} path
 * @return {false|string}
 */

function lookup(path: string): false | string {
  if (!path || typeof path !== 'string') {
    return false
  }

  // get the extension ("ext" or ".ext" or full path)
  const extension = extname('x.' + path)
    .toLowerCase()
    .slice(1)

  if (!extension) {
    return false
  }

  return mimeTypes.types[extension] || false
}

/**
 * Populate the extensions and types maps.
 * @private
 */

function populateMaps(extensions: Record<string, string[]>, types: Record<string, string>): void {
  Object.keys(db).forEach(function forEachMimeType(type) {
    const mime = db[type] as db.MimeEntry
    const exts = mime.extensions as string[] | undefined

    if (!exts || !exts.length) {
      return
    }

    // mime -> extensions
    extensions[type] = exts

    // extension -> mime
    for (let i = 0; i < exts.length; i++) {
      const extension = exts[i] as string
      types[extension] = _preferredType(extension, types[extension], type)

      // DELETE (eventually): Capture extension->type maps that change as a
      // result of switching to mime-score.  This is just to help make reviewing
      // PR #119 easier, and can be removed once that PR is approved.
      const legacyType = _preferredTypeLegacy(extension, types[extension], type)
      if (legacyType !== types[extension]) {
        mimeTypes._extensionConflicts.push([extension, legacyType, types[extension] as string])
      }
    }
  })
}

// Resolve type conflict using mime-score
function _preferredType(_ext: string, type0: string | undefined, type1: string): string {
  // The first type of an extension: 3.0.2 scores it too, against 0, which no
  // score is below. Nearly every extension has one type, and scoring them all
  // was most of the time this module took to load.
  if (!type0) return type1

  const score0 = mimeScore(type0, (db[type0] as db.MimeEntry).source)
  const score1 = type1 ? mimeScore(type1, (db[type1] as db.MimeEntry).source) : 0

  return (score0 > score1 ? type0 : type1) as string
}

// Resolve type conflict using pre-mime-score logic
function _preferredTypeLegacy(_ext: string, type0: string | undefined, type1: string): string | undefined {
  const SOURCE_RANK = ['nginx', 'apache', undefined, 'iana']

  const score0 = type0 ? SOURCE_RANK.indexOf((db[type0] as db.MimeEntry).source) : 0
  const score1 = type1 ? SOURCE_RANK.indexOf((db[type1] as db.MimeEntry).source) : 0

  // 3.0.2 has a test here that returns type0 when
  // `types[extension] !== 'application/octet-stream'` and score0 > score1
  // (or the scores are equal and `types[extension]` starts with
  // `application/`). But `extension` there is the module's extension()
  // function, not the extension being added (that is the first parameter),
  // so it reads types[String(extension)], which is undefined, and the test
  // is score0 > score1 alone, which the line below decides the same way. It
  // is left out; _extensionConflicts is 3.0.2's.
  return score0 > score1 ? type0 : type1
}
