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

import stringify = require('./stringify')
import parse = require('./parse')
import formats = require('./formats')

export = {
  formats: formats,
  parse: parse,
  stringify: stringify
}
