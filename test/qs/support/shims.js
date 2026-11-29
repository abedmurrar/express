'use strict'

// Built-in stand-ins for the small packages qs's tests require (all by
// Jordan Harband, MIT): each one keeps the package's check or values, so the
// tests skip and loop exactly as they do under the packages.

/* has-symbols: Symbol works and makes symbols */
function hasSymbols() {
  return typeof Symbol === 'function' && typeof Symbol('foo') === 'symbol'
}

/* has-bigints: BigInt works and makes bigints */
function hasBigInts() {
  return typeof BigInt === 'function' && typeof BigInt(42) === 'bigint'
}

/* has-proto: an object literal's `__proto__` sets its prototype */
function hasProto() {
  const test = { __proto__: null, foo: {} }
  return { __proto__: test }.foo === test.foo && !(test instanceof Object)
}

/* has-property-descriptors: Object.defineProperty works on plain objects */
function hasPropertyDescriptors() {
  try {
    Object.defineProperty({}, 'a', { value: 1 })
    return true
  } catch {
    return false
  }
}

/* has-override-mistake: assigning to a property that an object inherits as non-writable fails */
function hasOverrideMistake() {
  const proto = Object.defineProperty({}, 'x', { value: 1, writable: false })
  const obj = Object.create(proto)
  try {
    obj.x = 2
  } catch {
    return true
  }
  return obj.x === 1
}

/* for-each, on an array or an object's own keys */
function forEach(list, fn, thisArg) {
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i++) fn.call(thisArg, list[i], i, list)
  } else {
    Object.keys(list).forEach(function (key) {
      fn.call(thisArg, list[key], key, list)
    })
  }
}

// es-value-fixtures 1.7.1: the lists qs's tests use, with the same values in
// the same order.
const coercibleObject = {
  valueOf: function () {
    return 3
  },
  toString: function () {
    return 42
  }
}
const coercibleFnObject = {
  valueOf: function () {
    return function valueOfFn() {}
  },
  toString: function () {
    return 42
  }
}
const valueOfOnlyObject = {
  valueOf: function () {
    return 4
  },
  toString: function () {
    return {}
  }
}
const toStringOnlyObject = {
  valueOf: function () {
    return {}
  },
  toString: function () {
    return 7
  }
}
const objects = [{}, coercibleObject, coercibleFnObject, toStringOnlyObject, valueOfOnlyObject]
const nullPrimitives = [undefined, null]
const nonIntegerNumbers = [-1.3, 0.2, 1.8, 1 / 3]
const zeroes = [0, -0]
const infinities = [Infinity, -Infinity]
const numbers = zeroes.concat([42], infinities, nonIntegerNumbers)
const strings = ['', 'foo', 'a💩c']
const booleans = [true, false]
// intl-fallback-symbol: the symbol Intl.DateTimeFormat stores its legacy-constructed state under
const intlFallbackSymbol = Object.getOwnPropertySymbols(
  Intl.DateTimeFormat.call({ __proto__: Intl.DateTimeFormat.prototype })
).find(function (x) {
  const str = Symbol.prototype.toString.call(x)
  return str === 'Symbol(IntlLegacyConstructedSymbol)' || str === 'Symbol(IntlFallback)'
})
const symbols = [Symbol.iterator, Symbol(), Symbol('foo'), Symbol['for'](), Symbol['for']('registered!')].concat(
  intlFallbackSymbol || []
)
const bigints = [BigInt(42), BigInt(0)]
const nonNullPrimitives = [].concat(booleans, strings, numbers, symbols, bigints)

const values = {
  hasSymbols: hasSymbols(),
  nonStrings: [].concat(nullPrimitives, booleans, numbers, symbols, objects, bigints),
  nullPrimitives: nullPrimitives,
  primitives: [].concat(nullPrimitives, nonNullPrimitives)
}

module.exports = {
  forEach: forEach,
  hasBigInts: hasBigInts,
  hasOverrideMistake: hasOverrideMistake,
  hasPropertyDescriptors: hasPropertyDescriptors,
  hasProto: hasProto,
  hasSymbols: hasSymbols,
  values: values
}
