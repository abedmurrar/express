'use strict'

// Helpers for the extended query parser's fast-path tests.

const path = require('node:path')

// The qs module that lib/utils.js loaded (the npm package, or a vendored
// copy), so a test can count the calls the extended parser makes to it.
function qsOfUtils() {
  const utils = require.cache[require.resolve('../../lib/utils.js')]
  const child = utils.children.find(function (m) {
    return path.basename(path.dirname(m.filename)) === 'qs' || /[\\/]qs[\\/]lib[\\/]index\.js$/.test(m.filename)
  })
  if (!child) throw new Error('lib/utils.js has not loaded qs')
  return child.exports
}

// Count calls to qs.parse until stop() is called, which returns the count.
function parserCalls() {
  const qs = qsOfUtils()
  const parse = qs.parse
  let count = 0
  qs.parse = function () {
    count++
    return parse.apply(this, arguments)
  }
  return {
    stop: function () {
      qs.parse = parse
      return count
    }
  }
}

// A value's structure, for comparing beyond assert.deepStrictEqual (which
// ignores key order): at every level, the prototype and the keys in order.
function shape(value) {
  if (value === null || typeof value !== 'object') return value
  const proto = Object.getPrototypeOf(value)
  return {
    prototype:
      proto === Object.prototype ? 'Object.prototype' : proto === Array.prototype ? 'Array.prototype' : String(proto),
    keys: Object.keys(value),
    values: Object.keys(value).map(function (k) {
      return shape(value[k])
    })
  }
}

// The options Express passes qs.parse. 6.x adds arrayLimit: 1000 (qs's
// default is 20), so a repeated key stays an array (#7147).
const QS_OPTIONS = Object.freeze({ allowPrototypes: true, arrayLimit: 1000 })

// The options Express 5.3.0 passes it
const QS_OPTIONS_5 = Object.freeze({ allowPrototypes: true })

module.exports = { parserCalls: parserCalls, shape: shape, QS_OPTIONS: QS_OPTIONS, QS_OPTIONS_5: QS_OPTIONS_5 }
