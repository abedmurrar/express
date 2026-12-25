// The fork must behave exactly as http-errors 2.0.1 does, for every input.
// `reference` is the npm package itself, installed as http-errors-2.0.1.
//
// Each case is a call (createError, a constructor such as NotFound with or
// without `new`, HttpError, or isHttpError) and a list of argument specs.
// The arguments are built twice from the spec, once for each module, and
// the call is observed: the value returned or the error thrown, described
// in full (see observeValue()), every deprecation depd emits, the arguments
// afterwards, and, for arguments wrapped in a Proxy, every operation the
// module made on them, in order. The two observations must be equal.
//
// From abedmurrar/http-errors's test/property.js, on lib/http-errors. On
// 6.x the copy warns through Express's DeprecationWarning instead of depd
// (test/fork-deprecations.ts checks it), so the deprecations are left out of
// the comparison, and the status codes come from Node's http.STATUS_CODES,
// which has the same codes as `statuses`.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import { STATUS_CODES as NODE_STATUS_CODES } from 'node:http'
import vm from 'node:vm'
import fc from 'fast-check'
import fork from '../../lib/http-errors'
import reference from 'http-errors-2.0.1'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY } from '../property/support'

function check(property) {
  fc.assert(property, { numRuns: PROPERTY.numRuns, seed: PROPERTY.seed })
}

// --- naming the objects an observation refers to ---------------------------

const BUILTINS = new Map(
  [
    'Object',
    'Function',
    'Array',
    'Date',
    'Error',
    'TypeError',
    'RangeError',
    'SyntaxError',
    'Symbol',
    'Promise',
    'BigInt'
  ].flatMap((name) => [
    [globalThis[name], name],
    [globalThis[name].prototype, name + '.prototype']
  ])
)

// every function a module exports, and its prototype, by export key: the
// same label for the fork's NotFound and for 2.0.1's
function exportLabels(lib) {
  const labels = new Map([[lib, 'createError']])
  const add = (value, label) => labels.set(value, labels.has(value) ? labels.get(value) + '|' + label : label)
  for (const key of Reflect.ownKeys(lib)) {
    const value = lib[key]
    if (typeof value === 'function') {
      add(value, 'createError.' + String(key))
      if (value.prototype) add(value.prototype, 'createError.' + String(key) + '.prototype')
    }
  }
  return labels
}
const LABELS = new Map([
  [fork, exportLabels(fork)],
  [reference, exportLabels(reference)]
])

const LIB_FILES = [require.resolve('../../lib/http-errors'), require.resolve('http-errors-2.0.1')]

// a stack with each module's own file and line numbers replaced, so that the
// frames, and the lines around them, can be compared
function normalizeStack(stack) {
  if (typeof stack !== 'string') return serialize(stack, null, 0)
  let out = stack
  for (const file of LIB_FILES) out = out.split(file).join('<http-errors>')
  return out.replace(/<http-errors>:\d+:\d+/g, '<http-errors>')
}

// a value as a string that names objects by what they are to the test: a
// built-in, an export, an argument (or a value inside one), or by contents
function serialize(value, ctx?, depth?) {
  switch (typeof value) {
    case 'undefined':
      return 'undefined'
    case 'number':
      return Object.is(value, -0) ? 'number:-0' : 'number:' + String(value)
    case 'string':
      return 'string:' + JSON.stringify(value)
    case 'boolean':
    case 'bigint':
      return typeof value + ':' + String(value)
    case 'symbol':
      return 'symbol:' + String(value.description)
  }
  if (value === null) return 'null'
  if (BUILTINS.has(value)) return BUILTINS.get(value)
  if (ctx) {
    const label = LABELS.get(ctx.lib).get(value)
    if (label) return label
    if (ctx.paths.has(value)) return ctx.paths.get(value)
    if (value === ctx.result) return '<result>'
  }
  if (typeof value === 'function') return 'function:' + safe(() => value.name) + '/' + safe(() => value.length)
  if (depth > 1) return 'object'
  return describeObject(value, ctx, depth + 1)
}

function safe(fn) {
  try {
    return fn()
  } catch (err) {
    return 'throws ' + err.name + ': ' + err.message
  }
}

function describeProperty(obj, key, ctx, depth) {
  const desc = Reflect.getOwnPropertyDescriptor(obj, key)
  const flags = (desc.enumerable ? 'e' : '-') + (desc.configurable ? 'c' : '-')
  if ('value' in desc) {
    const value = key === 'stack' ? normalizeStack(desc.value) : serialize(desc.value, ctx, depth)
    return String(key) + ' ' + flags + (desc.writable ? 'w' : '-') + ' = ' + value
  }
  return String(key) + ' ' + flags + ' get ' + serialize(desc.get, ctx, 2) + ' set ' + serialize(desc.set, ctx, 2)
}

// an object's own properties (order, attributes, values) and prototype
function describeObject(obj, ctx, depth) {
  return (
    Object.prototype.toString.call(obj) +
    ' proto ' +
    serialize(Reflect.getPrototypeOf(obj), ctx, 2) +
    ' extensible ' +
    Reflect.isExtensible(obj) +
    ' {' +
    Reflect.ownKeys(obj)
      .map((key) => describeProperty(obj, key, ctx, depth))
      .join('; ') +
    '}'
  )
}

const READS = ['name', 'message', 'status', 'statusCode', 'expose', 'headers', 'stack', 'constructor', 'id']

// all of the returned (or thrown) value that can be seen from outside
function observeValue(value, ctx) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return serialize(value, ctx, 0)
  }
  const lib = ctx.lib
  const chain = []
  for (let p = Reflect.getPrototypeOf(value); p !== null && chain.length < 10; p = Reflect.getPrototypeOf(p)) {
    chain.push(serialize(p, ctx, 2))
  }
  return {
    is: serialize(value, ctx, 2),
    own: describeObject(value, ctx, 1),
    chain: chain,
    reads: READS.map(
      (key) => key + ' = ' + safe(() => (key === 'stack' ? normalizeStack(value[key]) : serialize(value[key], ctx, 1)))
    ),
    instanceOf: Object.keys(lib)
      .filter(
        (key) =>
          typeof lib[key] === 'function' && key !== 'isHttpError' && safe(() => value instanceof lib[key]) === true
      )
      .concat(value instanceof Error ? ['Error'] : []),
    isHttpError: lib.isHttpError(value),
    // the other module's isHttpError: an HttpError from one module is one to
    // the other only by its duck type
    otherIsHttpError: (lib === fork ? reference : fork).isHttpError(value),
    isError: typeof (Error as any).isError === 'function' ? (Error as any).isError(value) : 'n/a',
    keys: safe(() => Object.keys(value).join(',')),
    string: safe(() => String(value)),
    json: safe(() => JSON.stringify(value))
  }
}

// --- building the arguments --------------------------------------------------

class SubError extends Error {}

const STATUS_CODES = Object.keys(NODE_STATUS_CODES).map(Number)
const ODD_NUMBERS = [
  0,
  -0,
  -1,
  1,
  99,
  100,
  200,
  299,
  300,
  399,
  400,
  419,
  420,
  499,
  500,
  512,
  599,
  600,
  999,
  1000,
  4000,
  5000,
  404.5,
  400.0001,
  499.999,
  599.9,
  4e2,
  1e21,
  -404,
  NaN,
  Infinity,
  -Infinity,
  Number.MAX_VALUE,
  Number.MIN_VALUE,
  2 ** 53
]
const statusNumber = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...STATUS_CODES) },
  { weight: 3, arbitrary: fc.constantFrom(...ODD_NUMBERS) },
  { weight: 2, arbitrary: fc.integer({ min: -10, max: 1100 }) },
  { weight: 1, arbitrary: fc.double({ min: 0, max: 1000 }) }
)
// what an error's own status or statusCode can be
const statusValue = fc.oneof(
  { weight: 6, arbitrary: statusNumber },
  {
    weight: 2,
    arbitrary: fc.constantFrom('404', '500', '', 'x', null, undefined, true, false, 404n, 'object', 'array')
  }
)
const message = fc.oneof(fc.constantFrom('', 'msg', 'Not Found', 'a\nb', ' '), fc.string({ maxLength: 8 }))
const NAMED = Object.keys(reference).filter((key) => key !== 'isHttpError')
const CONSTRUCTORS = NAMED.filter((key) => key !== 'HttpError')
const propKey = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      'id',
      'expose',
      'status',
      'statusCode',
      'headers',
      'message',
      'name',
      'stack',
      '__proto__',
      'constructor',
      'toString',
      '0',
      'code',
      'cause'
    )
  },
  { weight: 1, arbitrary: fc.string({ maxLength: 4 }) }
)
const propValue = fc.oneof(
  statusValue,
  message,
  fc.constantFrom('headers', 'object', 'proto-object', 'function', 'symbol')
)
const entries = fc.array(fc.tuple(propKey, propValue), { maxLength: 4 })

const errorArg = fc.record(
  {
    kind: fc.constant('error'),
    ctor: fc.constantFrom('Error', 'TypeError', 'RangeError', 'SubError', 'OtherRealm', 'Named', 'NoMessage'),
    named: fc.constantFrom(...CONSTRUCTORS),
    message: message,
    status: statusValue,
    statusCode: statusValue,
    expose: fc.constantFrom(true, false, 0, 'yes', undefined),
    getter: fc.boolean(),
    extra: entries,
    frozen: fc.boolean(),
    traced: fc.boolean()
  },
  { requiredKeys: ['kind', 'ctor', 'named', 'message'] }
)
const propsArg = fc.record({
  kind: fc.constant('props'),
  shape: fc.constantFrom('plain', 'plain', 'plain', 'null', 'array', 'date', 'inherited', 'nullProto'),
  entries: entries,
  traced: fc.boolean()
})
const otherArg = fc.record({
  kind: fc.constant('other'),
  value: fc.constantFrom('undefined', 'true', 'false', 'function', 'symbol', 'bigint')
})
const arg = fc.oneof(
  { weight: 4, arbitrary: statusNumber.map((value) => ({ kind: 'number', value })) },
  { weight: 3, arbitrary: message.map((value) => ({ kind: 'string', value })) },
  { weight: 3, arbitrary: errorArg },
  { weight: 3, arbitrary: propsArg },
  { weight: 1, arbitrary: otherArg }
)
// createError's usual shape: [status], [message or error], [properties]
const usualArgs = fc
  .tuple(
    fc.option(
      statusNumber.map((value) => ({ kind: 'number', value })),
      { nil: undefined }
    ),
    fc.option(
      fc.oneof(
        message.map((value) => ({ kind: 'string', value })),
        errorArg
      ),
      { nil: undefined }
    ),
    fc.option(propsArg, { nil: undefined })
  )
  .map((list) => list.filter((a) => a !== undefined))
const anyArgs = fc.array(arg, { maxLength: 4 })
const createErrorCase = fc.record({
  target: fc.constant('createError'),
  asNew: fc.boolean(),
  args: fc.oneof(usualArgs, anyArgs)
})
const constructorCase = fc.record({
  target: fc.constantFrom(...NAMED, 'isHttpError'),
  asNew: fc.boolean(),
  args: fc.oneof(
    fc.constant([]),
    fc.tuple(message.map((value) => ({ kind: 'string', value }))),
    fc.array(arg, { maxLength: 2 })
  )
})

function build(spec, lib, i, ctx) {
  const path = 'arg' + i
  switch (spec.kind) {
    case 'number':
    case 'string':
      return spec.value
    case 'other':
      return {
        undefined: undefined,
        true: true,
        false: false,
        function: function argFunction() {},
        symbol: Symbol('arg'),
        bigint: 10n
      }[spec.value]
    case 'error':
      return buildError(spec, lib, path, ctx)
    case 'props':
      return buildProps(spec, path, ctx)
  }
  throw new Error('unknown spec ' + spec.kind)
}

function buildValue(value, path, ctx) {
  switch (value) {
    case 'object':
      return ctx.register({ nested: 1 }, path)
    case 'array':
      return ctx.register([1, 2], path)
    case 'headers':
      return ctx.register({ 'retry-after': '120' }, path)
    case 'proto-object':
      return ctx.register(Object.create(null), path)
    case 'function':
      return ctx.register(function propFunction() {}, path)
    case 'symbol':
      return Symbol(path)
  }
  return value
}

// own, enumerable, writable data properties, `__proto__` included
function assign(target, list, path, ctx) {
  for (const [key, value] of list) {
    Object.defineProperty(target, key, {
      value: buildValue(value, path + '.' + key, ctx),
      enumerable: true,
      writable: true,
      configurable: true
    })
  }
}

function buildError(spec, lib, path, ctx) {
  let err
  switch (spec.ctor) {
    case 'Error':
      err = new Error(spec.message)
      break
    case 'TypeError':
      err = new TypeError(spec.message)
      break
    case 'RangeError':
      err = new RangeError(spec.message)
      break
    case 'SubError':
      err = new SubError(spec.message)
      break
    case 'NoMessage':
      err = new Error()
      break
    case 'OtherRealm':
      // not `instanceof Error` here, so createError takes it as properties
      err = vm.runInNewContext('new Error(m)', { m: spec.message })
      break
    case 'Named':
      // made by the module under test, as an app would
      err = new lib[spec.named](spec.message)
      break
  }
  for (const key of ['status', 'statusCode', 'expose']) {
    if (!(key in spec)) continue
    const value = buildValue(spec[key], path + '.' + key, ctx)
    if (spec.getter && key === 'status') {
      // a getter and no setter: assigning it throws in strict mode
      Object.defineProperty(err, key, { get: () => value, enumerable: false, configurable: true })
    } else {
      err[key] = value
    }
  }
  assign(err, spec.extra || [], path, ctx)
  if (spec.frozen) Object.freeze(err)
  ctx.register(err, path)
  return spec.traced ? ctx.trace(err, path) : err
}

function buildProps(spec, path, ctx) {
  let props
  switch (spec.shape) {
    case 'null':
      return null
    case 'plain':
      props = {}
      break
    case 'array':
      props = []
      break
    case 'date':
      props = new Date(0)
      break
    case 'nullProto':
      props = Object.create(null)
      break
    case 'inherited': {
      // for...in copies enumerable inherited properties too
      const proto = ctx.register({ inherited: 1, status: 404, expose: true }, path + '.<proto>')
      props = Object.create(proto)
      break
    }
  }
  assign(props, spec.entries, path, ctx)
  ctx.register(props, path)
  return spec.traced ? ctx.trace(props, path) : props
}

// --- calling and observing ---------------------------------------------------

const TRAPS = [
  'get',
  'set',
  'has',
  'defineProperty',
  'deleteProperty',
  'getOwnPropertyDescriptor',
  'ownKeys',
  'getPrototypeOf',
  'setPrototypeOf',
  'isExtensible',
  'preventExtensions'
]

function context(lib) {
  const ctx = {
    lib: lib,
    paths: new Map(),
    log: [],
    tracing: false,
    result: undefined,
    register(value, path) {
      if (!ctx.paths.has(value)) ctx.paths.set(value, path)
      return value
    },
    // a Proxy that logs each operation made while the module runs
    trace(target, path) {
      const handler = {}
      for (const trap of TRAPS) {
        handler[trap] = function (...a) {
          if (ctx.tracing) {
            const key = trap === 'ownKeys' || trap === 'getPrototypeOf' || trap === 'isExtensible' ? '' : String(a[1])
            const value = trap === 'set' ? ' = ' + serialize(a[2], ctx, 2) : ''
            ctx.log.push(path + ' ' + trap + ' ' + key + value)
          }
          return Reflect[trap](...a)
        }
      }
      const proxy = new Proxy(target, handler)
      ctx.paths.set(proxy, path + '<proxy>')
      return proxy
    }
  }
  return ctx
}

// One function per case, each in a file of its own: depd warns once per call
// site, so a new site for each case means each case can warn, as each place
// in an app that calls createError can.
let caseNumber = 0
function newCaller() {
  caseNumber++
  return vm.runInThisContext('(function (fn, args, asNew) { return asNew ? new fn(...args) : fn(...args) })', {
    filename: 'case-' + caseNumber + '.js'
  })
}

function observe(lib, spec, caller) {
  const ctx = context(lib)
  const args = spec.args.map((a, i) => build(a, lib, i, ctx))
  const fn = spec.target === 'createError' ? lib : lib[spec.target]
  const deprecations = []
  const onDeprecation = (err) => {
    deprecations.push(err.name + ' [' + err.namespace + '] ' + err.message + '\n' + normalizeStack(err.stack))
  }
  let outcome
  process.on('deprecation', onDeprecation)
  ctx.tracing = true
  try {
    ctx.result = caller(fn, args, spec.asNew)
    outcome = 'returns'
  } catch (err) {
    ctx.result = err
    outcome = 'throws'
  } finally {
    ctx.tracing = false
    process.off('deprecation', onDeprecation)
  }
  return {
    outcome: outcome,
    value: observeValue(ctx.result, ctx),
    deprecations: deprecations,
    operations: ctx.log,
    argsAfter: args.map((a) => (a !== null && typeof a === 'object' ? describeObject(a, ctx, 1) : serialize(a, ctx, 1)))
  }
}

function same(spec) {
  const caller = newCaller()
  const [ours, theirs]: any[] = [fork, reference].map((lib) => observe(lib, spec, caller))
  // 6.x: the copy warns through process.emitWarning, not depd
  assert.deepStrictEqual(ours.deprecations, [])
  delete ours.deprecations
  delete theirs.deprecations
  assert.deepStrictEqual(ours, theirs)
}

// --- the properties ----------------------------------------------------------

describe('property: the same as http-errors 2.0.1', function () {
  it('createError with random arguments', function () {
    check(fc.property(createErrorCase, same))
  })

  it('each constructor, HttpError and isHttpError, with and without new', function () {
    check(fc.property(constructorCase, same))
  })

  it('the exports: every constructor, its name, length, prototype chain and properties', function () {
    const surface = (lib) => {
      const ctx = context(lib)
      const describeFunction = (fn) => ({
        own: describeObject(fn, ctx, 1),
        prototype: fn.prototype ? describeObject(fn.prototype, ctx, 1) : 'none'
      })
      return {
        module: describeObject(lib, ctx, 1),
        exports: Reflect.ownKeys(lib).map((key) =>
          typeof lib[key] === 'function'
            ? [String(key), describeFunction(lib[key])]
            : [String(key), serialize(lib[key])]
        )
      }
    }
    assert.deepStrictEqual(surface(fork), surface(reference))
  })

  it('fixed cases', function () {
    const n = (value) => ({ kind: 'number', value })
    const s = (value) => ({ kind: 'string', value })
    const e = (fields) => ({ kind: 'error', ctor: 'Error', named: 'NotFound', message: 'boom', ...fields })
    const p = (entries, fields?) => ({ kind: 'props', shape: 'plain', entries, traced: false, ...fields })
    const cases = [
      [],
      [n(404)],
      [n(500), s('msg')],
      [n(400), e({})],
      [n(404), e({}), p([['expose', false]])],
      [n(300)],
      [n(399)],
      [n(499)],
      [n(599)],
      [n(600)],
      [n(200)],
      [n(0)],
      [n(-1)],
      [n(NaN)],
      [n(Infinity)],
      [n(-0)],
      [n(404.5)],
      [n(1e21)],
      [s('LOL')],
      [s('LOL'), n(404)],
      [p([['id', 1]])],
      [n(404), p([['status', 500]])],
      [n(404), p([['statusCode', 500]])],
      [n(404), p([['headers', 'headers']])],
      [n(404), p([['__proto__', 'object']])],
      [n(404), p([['__proto__', 'proto-object']])],
      [
        n(404),
        p([
          ['message', 'x'],
          ['name', 'y'],
          ['stack', 'z']
        ])
      ],
      [n(404), p([], { shape: 'inherited' })],
      [n(404), p([['id', 1]], { traced: true })],
      [e({ status: 404 })],
      [e({ statusCode: 503 })],
      [e({ status: 0, statusCode: 418 })],
      [e({ status: 404, statusCode: 503 })],
      [e({ status: -1 })],
      [e({ status: '404' })],
      [e({ status: 404, getter: true })],
      [e({ frozen: true })],
      [n(404), e({ frozen: true })],
      [e({ traced: true, status: 404 })],
      [n(404), e({ traced: true })],
      [e({ ctor: 'Named', named: 'NotFound' })],
      [n(404), e({ ctor: 'Named', named: 'NotFound' })],
      [n(500), e({ ctor: 'Named', named: 'NotFound' })],
      [e({ ctor: 'OtherRealm', extra: [['status', 404]] })],
      [e({ ctor: 'NoMessage' })],
      [{ kind: 'props', shape: 'null', entries: [], traced: false }],
      [{ kind: 'other', value: 'undefined' }],
      [n(404), { kind: 'other', value: 'function' }],
      [n(404), { kind: 'other', value: 'symbol' }],
      [n(404), { kind: 'other', value: 'bigint' }]
    ]
    for (const args of cases) {
      same({ target: 'createError', asNew: false, args })
      same({ target: 'createError', asNew: true, args })
    }
    const messages = [[], [s('x')], [n(123)], [{ kind: 'other', value: 'undefined' }], [p([])], [e({})]]
    for (const target of [...NAMED, 'isHttpError']) {
      for (const args of messages) {
        same({ target, asNew: false, args })
        same({ target, asNew: true, args })
      }
    }
    // a Symbol message: new Error() throws
    same({ target: 'NotFound', asNew: true, args: [{ kind: 'other', value: 'symbol' }] })
  })
})

describe('property: what `import` sees, as http-errors 2.0.1', function () {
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
        [
          '--input-type=module',
          '-e',
          script,
          require.resolve('../../lib/http-errors'),
          require.resolve('http-errors-2.0.1')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
