'use strict'

/**
 * Module dependencies.
 *
 * Each file has a single `export =`, which tsc compiles to `module.exports =`,
 * and loads the others with `import x = require()`, which tsc compiles to
 * `const x = require()`. So the compiled files call each other directly, with
 * no interop helpers, and have no `__esModule` marker.
 * @private
 */

import parse = require('./parse')

export = {
  parse: parse
}
