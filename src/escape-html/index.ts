/*!
 * escape-html
 * Copyright(c) 2012-2013 TJ Holowaychuk
 * Copyright(c) 2015 Andreas Lubbe
 * Copyright(c) 2015 Tiancheng "Timothy" Gu
 * MIT Licensed
 */

'use strict'

/**
 * Module variables.
 * @private
 */

const matchHtmlRegExp = /["'&<>]/

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = escapeHtml` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 1.0.3 has none. Node's `import` lists `default` and
 * `module.exports`, as for 1.0.3; test/property.js checks it.
 * @public
 */

export = escapeHtml

/**
 * Escape special characters in the given string of text.
 *
 * Any value is taken, as in 1.0.3: `'' + string` turns it into a string
 * the way 1.0.3 does (an object's valueOf before its toString, and a
 * TypeError for a Symbol), so it stays, rather than String() or a
 * template literal, which differ for both.
 *
 * @param  {string} string The string to escape for inserting into HTML
 * @return {string}
 * @public
 */

function escapeHtml(string: unknown): string {
  const str = '' + string
  const match = matchHtmlRegExp.exec(str)

  if (!match) {
    return str
  }

  let escape: string
  let html = ''
  let index = 0
  let lastIndex = 0

  for (index = match.index; index < str.length; index++) {
    switch (str.charCodeAt(index)) {
      case 34: // "
        escape = '&quot;'
        break
      case 38: // &
        escape = '&amp;'
        break
      case 39: // '
        escape = '&#39;'
        break
      case 60: // <
        escape = '&lt;'
        break
      case 62: // >
        escape = '&gt;'
        break
      default:
        continue
    }

    if (lastIndex !== index) {
      html += str.substring(lastIndex, index)
    }

    lastIndex = index + 1
    html += escape
  }

  return lastIndex !== index ? html + str.substring(lastIndex, index) : html
}

/**
 * The type this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace escapeHtml {
  /** The `escapeHtml` function, as @types/escape-html declares it. */
  export type EscapeHtml = (text?: string | null) => string
}
