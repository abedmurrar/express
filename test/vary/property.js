'use strict'

// The fork must behave exactly as vary 1.1.2 does. `reference` is the npm
// package itself, installed as vary-1.1.2. From abedmurrar/vary's
// test/property.js, on lib/vary.
//
// Each case is run twice, once with each module, on objects built afresh
// from the same spec, and observed; the two observations must be equal:
//
//   * Scripts of vary() calls on response-like objects (Proxies that log
//     every operation made on them, with getHeader() and setHeader() that
//     log each call, its `this` and its arguments). The existing Vary
//     header is random: none, strings with odd spacing, case, commas and
//     `*`, arrays, and other values (numbers, objects with a logged
//     toString()). So is each field: strings, comma lists, arrays,
//     invalid names, and values that aren't strings. Some responses lack
//     getHeader or setHeader, or have one that isn't a function, and some
//     aren't objects. Recorded: each call's error (class, name, message)
//     or its return value, every operation on the response, and the header
//     afterwards.
//   * vary.append() on random headers (strings and other values) and the
//     same random fields: the result (its type and value) or the error,
//     and every toString() call on the values.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/vary')
const reference = require('vary-1.1.2')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property, numRuns) {
  return fc.assert(property, { numRuns: numRuns, seed: SEED })
}

// --- describing values -------------------------------------------------------

// `labels` names the objects a case made, so that which object a value is,
// not only what it holds, is compared
function describeValue(value, labels) {
  if (value === null) return 'null'
  if (labels.has(value)) return labels.get(value)
  switch (typeof value) {
    case 'string':
      return 'string:' + JSON.stringify(value)
    case 'number':
      return Object.is(value, -0) ? 'number:-0' : 'number:' + String(value)
    case 'undefined':
    case 'bigint':
    case 'boolean':
    case 'symbol':
      return typeof value + ':' + String(value)
    case 'function':
      return 'function:' + value.name
  }
  if (value instanceof String) return 'String:' + JSON.stringify(value.valueOf())
  if (Array.isArray(value)) return value.map((item) => describeValue(item, labels))
  return 'object:' + Object.prototype.toString.call(value)
}

function describeError(err) {
  if (!(err instanceof Error)) return { thrown: describeValue(err, new Map()) }
  return { name: err.name, message: err.message, ctor: err.constructor.name }
}

// --- building values from specs ---------------------------------------------

// pieces of headers and fields: tokens in any case, `*`, separators, the
// whitespace 1.1.2's parser skips (only spaces) and what it doesn't
const PIECES = [
  'Accept',
  'accept',
  'ACCEPT',
  'AccepT',
  'Accept-Encoding',
  'accept-encoding',
  'Origin',
  'origin',
  'User-Agent',
  'X-Foo',
  "!#$%&'*+-.^_`|~",
  '0',
  '*',
  ',',
  ', ',
  ' ,',
  ' ',
  '  ',
  '\t',
  '\n',
  ':',
  ';',
  '=',
  '"',
  'é',
  '\u0080',
  '\u0000'
]

const pieceString = fc.array(fc.constantFrom(...PIECES), { maxLength: 8 }).map((p) => p.join(''))

// a comma list of tokens, with random spacing around the commas
const tokenList = fc
  .array(
    fc.record({
      token: fc.constantFrom(...PIECES.slice(0, 13)),
      before: fc.constantFrom('', '', ' ', '  ', '\t'),
      after: fc.constantFrom('', '', ' ', '  ')
    }),
    { minLength: 1, maxLength: 5 }
  )
  .map((items) => items.map((t) => t.before + t.token + t.after).join(','))

const stringSpec = fc.oneof(
  { weight: 4, arbitrary: pieceString },
  { weight: 4, arbitrary: tokenList },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 12 }) },
  { weight: 1, arbitrary: fc.constantFrom('', '*', ' * ', 'Accept, *', '*,*') }
)

// values that aren't strings, for a field, an array item or a header
const otherSpec = fc.oneof(
  fc.constantFrom(
    { kind: 'undefined' },
    { kind: 'null' },
    { kind: 'zero' },
    { kind: 'NaN' },
    { kind: 'number' },
    { kind: 'true' },
    { kind: 'false' },
    { kind: 'symbol' },
    { kind: 'object' },
    { kind: 'function' },
    { kind: 'emptyArray' }
  ),
  stringSpec.map((s) => ({ kind: 'String', s })),
  stringSpec.map((s) => ({ kind: 'toString', s }))
)

const itemSpec = fc.oneof(
  { weight: 6, arbitrary: stringSpec.map((s) => ({ kind: 'string', s })) },
  { weight: 1, arbitrary: otherSpec }
)

// a `field`
const fieldSpec = fc.oneof(
  { weight: 4, arbitrary: stringSpec.map((s) => ({ kind: 'string', s })) },
  { weight: 3, arbitrary: fc.array(itemSpec, { maxLength: 5 }).map((items) => ({ kind: 'array', items })) },
  {
    weight: 2,
    arbitrary: fc
      .array(fc.constantFrom(...PIECES.slice(0, 13)), { maxLength: 5 })
      .map((items) => ({ kind: 'array', items: items.map((s) => ({ kind: 'string', s })) }))
  },
  { weight: 1, arbitrary: otherSpec }
)

// an existing Vary header, as getHeader() returns it; null for none at all
const headerSpec = fc.oneof(
  { weight: 2, arbitrary: fc.constant(null) },
  { weight: 5, arbitrary: stringSpec.map((s) => ({ kind: 'string', s })) },
  {
    weight: 2,
    arbitrary: fc
      .array(
        stringSpec.map((s) => ({ kind: 'string', s })),
        { maxLength: 4 }
      )
      .map((items) => ({ kind: 'array', items }))
  },
  { weight: 1, arbitrary: otherSpec }
)

function makeValue(spec, labels, log, name) {
  let value
  switch (spec.kind) {
    case 'string':
      return spec.s
    case 'undefined':
      return undefined
    case 'null':
      return null
    case 'zero':
      return 0
    case 'NaN':
      return Number.NaN
    case 'number':
      return 42
    case 'true':
      return true
    case 'false':
      return false
    case 'symbol':
      return Symbol.for('field')
    case 'object':
      value = { field: 'Accept' }
      break
    case 'function':
      value = function fieldFunction() {}
      break
    case 'emptyArray':
      value = []
      break
    case 'String':
      // a String object on purpose
      value = new String(spec.s)
      break
    case 'toString':
      value = {
        toString() {
          log.push('toString ' + name)
          return spec.s
        }
      }
      break
    case 'array':
      value = spec.items.map((item, i) => makeValue(item, labels, log, name + '[' + i + ']'))
      break
  }
  labels.set(value, name)
  return value
}

// --- scripts of vary() calls on response-like objects ----------------------

const TRAPS = ['get', 'set', 'has', 'defineProperty', 'deleteProperty', 'getOwnPropertyDescriptor', 'ownKeys']

const resSpec = fc.oneof(
  { weight: 12, arbitrary: fc.constant({ kind: 'response' }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      { kind: 'noGetHeader' },
      { kind: 'noSetHeader' },
      { kind: 'getHeaderNotFunction' },
      { kind: 'setHeaderNotFunction' },
      { kind: 'getHeaderThrows' },
      { kind: 'inherited' }
    )
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      { kind: 'undefined' },
      { kind: 'null' },
      { kind: 'zero' },
      { kind: 'emptyString' },
      { kind: 'string' },
      { kind: 'true' },
      { kind: 'emptyObject' }
    )
  }
)

const script = fc.record({
  res: resSpec,
  header: headerSpec,
  fields: fc.array(fieldSpec, { minLength: 1, maxLength: 5 })
})

function makeRes(spec, labels, log, state) {
  switch (spec.kind) {
    case 'undefined':
      return undefined
    case 'null':
      return null
    case 'zero':
      return 0
    case 'emptyString':
      return ''
    case 'string':
      return 'res'
    case 'true':
      return true
  }

  const target = {}
  const methods = {
    getHeader(...args) {
      log.push({
        call: 'getHeader',
        self: describeValue(this, labels),
        args: args.map((a) => describeValue(a, labels))
      })
      if (spec.kind === 'getHeaderThrows') throw new RangeError('getHeader failed')
      return state.header
    },
    setHeader(...args) {
      log.push({
        call: 'setHeader',
        self: describeValue(this, labels),
        args: args.map((a) => describeValue(a, labels))
      })
      state.header = args[1]
    }
  }
  switch (spec.kind) {
    case 'response':
    case 'getHeaderThrows':
      Object.assign(target, methods)
      break
    case 'noGetHeader':
      target.setHeader = methods.setHeader
      break
    case 'noSetHeader':
      target.getHeader = methods.getHeader
      break
    case 'getHeaderNotFunction':
      target.getHeader = 'getHeader'
      target.setHeader = methods.setHeader
      break
    case 'setHeaderNotFunction':
      target.getHeader = methods.getHeader
      target.setHeader = 1
      break
    case 'inherited':
      // the methods on the prototype, as ServerResponse has them
      Object.setPrototypeOf(target, methods)
      break
  }

  const handler = {}
  for (const trap of TRAPS) {
    handler[trap] = function (t, ...args) {
      log.push(trap + ' ' + (trap === 'ownKeys' ? '' : String(args[0])))
      return Reflect[trap](t, ...args)
    }
  }
  const res = new Proxy(target, handler)
  labels.set(res, 'res')
  return res
}

function runScript(vary, spec) {
  const labels = new Map()
  const log = []
  const state = {}
  if (spec.header !== null) state.header = makeValue(spec.header, labels, log, 'header')
  const res = makeRes(spec.res, labels, log, state)

  const out = []
  spec.fields.forEach((fieldSpec, i) => {
    const field = makeValue(fieldSpec, labels, log, 'field' + i)
    log.length = 0
    let entry
    try {
      entry = { returned: describeValue(vary(res, field), labels) }
    } catch (err) {
      entry = { error: describeError(err) }
    }
    entry.log = log.slice()
    entry.header = describeValue(state.header, labels)
    out.push(entry)
  })
  return out
}

// --- vary.append() -----------------------------------------------------------

const appendHeaderSpec = fc.oneof(
  { weight: 8, arbitrary: stringSpec.map((s) => ({ kind: 'string', s })) },
  { weight: 1, arbitrary: otherSpec }
)

function runAppend(vary, headerSpec, fieldSpec) {
  const labels = new Map()
  const log = []
  const header = makeValue(headerSpec, labels, log, 'header')
  const field = makeValue(fieldSpec, labels, log, 'field')
  log.length = 0
  let entry
  try {
    const result = vary.append(header, field)
    entry = { type: typeof result, result: describeValue(result, labels) }
  } catch (err) {
    entry = { error: describeError(err) }
  }
  entry.log = log
  return entry
}

describe('property: vary() as vary 1.1.2', function () {
  it('the same errors, return values, response operations and headers, for random scripts', function () {
    check(
      fc.property(script, (spec) => {
        assert.deepStrictEqual(runScript(fork, spec), runScript(reference, spec))
      }),
      RUNS
    )
  })

  it('the same for every piece alone, as field and as header, and every kind of response', function () {
    const kinds = ['response', 'noGetHeader', 'noSetHeader', 'getHeaderNotFunction', 'setHeaderNotFunction']
    const values = [...PIECES, ...PIECES.map((p) => ' ' + p + ' ,Origin'), ...PIECES.map((p) => 'Accept,' + p)]
    for (const kind of kinds) {
      for (const s of values) {
        const spec = {
          res: { kind },
          header: { kind: 'string', s },
          fields: [
            { kind: 'string', s },
            { kind: 'array', items: [{ kind: 'string', s }] },
            { kind: 'string', s: 'Origin' }
          ]
        }
        assert.deepStrictEqual(runScript(fork, spec), runScript(reference, spec))
      }
    }
  })
})

describe('property: vary.append() as vary 1.1.2', function () {
  it('the same results, errors and toString() calls, for random headers and fields', function () {
    check(
      fc.property(appendHeaderSpec, fieldSpec, (header, field) => {
        assert.deepStrictEqual(runAppend(fork, header, field), runAppend(reference, header, field))
      }),
      RUNS
    )
  })

  it('the same for every pair of pieces, as header and as field, strings or not', function () {
    for (const header of ['', ...PIECES]) {
      for (const field of PIECES) {
        const h = { kind: 'string', s: header }
        for (const f of [
          { kind: 'string', s: field },
          { kind: 'string', s: header + ',' + field },
          { kind: 'array', items: [{ kind: 'string', s: field }, h] },
          { kind: 'String', s: field },
          { kind: 'toString', s: field },
          { kind: 'array', items: [{ kind: 'String', s: field }] },
          {
            kind: 'array',
            items: [
              { kind: 'String', s: header },
              { kind: 'String', s: field }
            ]
          },
          { kind: 'array', items: [{ kind: 'toString', s: field }] }
        ]) {
          assert.deepStrictEqual(runAppend(fork, h, f), runAppend(reference, h, f))
        }
      }
    }
  })
})

describe('property: the export object, as vary 1.1.2', function () {
  it('the same own properties, names and lengths', function () {
    const shape = (lib) => ({
      type: typeof lib,
      keys: Reflect.ownKeys(lib),
      name: lib.name,
      length: lib.length,
      append: [typeof lib.append, lib.append.name, lib.append.length, Reflect.ownKeys(lib.append)],
      descriptors: Reflect.ownKeys(lib).map((key) => {
        const { value, ...rest } = Object.getOwnPropertyDescriptor(lib, key)
        return [key, typeof value, rest]
      })
    })
    assert.deepStrictEqual(shape(fork), shape(reference))
  })
})

describe('property: what `import` sees, as vary 1.1.2', function () {
  // Node's own import, in a child process: the names it lists come from
  // cjs-module-lexer reading the compiled file, so an `__esModule` marker or
  // an export it can't see changes them
  it('the same names, and default is module.exports', function () {
    const script = [
      "import { createRequire } from 'node:module'",
      "import { pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b), same: a.default === require(ours) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script, require.resolve('../../lib/vary'), require.resolve('vary-1.1.2')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.ok(out.ours.includes('append'))
    assert.strictEqual(out.same, true)
  })
})
