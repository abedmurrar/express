'use strict'

// The fork must behave exactly as raw-body 3.0.2 does. `reference` is the
// npm package itself, installed as raw-body-3.0.2. From abedmurrar/raw-body's
// test/property.js, with Express's shared property settings, and Vitest's
// it(name, fn, timeout) in place of node:test's it(name, options, fn).
//
// Each case is run twice, once with each module, on streams and options
// built afresh from the same spec, and observed; the two observations must
// be equal:
//
//   * The call: getRawBody() with any stream value, options (missing, any
//     value, an encoding, a callback, or an object, read through a Proxy
//     that logs each property read), any callback (named, anonymous, none,
//     not a function), and the global Promise there, removed, or replaced
//     by a subclass. Options are random encodings (common ones, unknown
//     ones, non-strings, objects whose toString() returns one or throws),
//     limits (numbers, `bytes` strings, junk) and lengths (numbers, numeric
//     and non-numeric strings, '', booleans, arrays, objects whose
//     valueOf() and toString() log their calls, a Symbol, a BigInt).
//     Recorded: what getRawBody() returns or throws, every option read and
//     coercion, the async resources it makes while it runs, and each
//     callback call (the number of arguments, `this`, the error or body,
//     the AsyncLocalStorage store) or how the promise settles.
//   * Node.js Readables: chunks pushed before and after the call, ended,
//     consumed or destroyed before it, setEncoding(), piped to a Writable,
//     paused or resumed, and after the call pushes, ends, errors, aborts,
//     closes, pauses, resumes and turns of the event loop. Recorded as
//     well: every push() result, and afterwards the listeners left on the
//     stream and its destination, whether it flows, its pipes, and what the
//     destination got.
//   * EventEmitters (streams1) and legacy Streams (node:stream's Stream,
//     piped with its own pipe()), as Proxies that log every property read
//     and write: any `readable`, `_decoder`, `_readableState`, `pause` and
//     `unpipe`, listeners added before the call (named `ondata`, `cleanup`,
//     `onclose` or not, some re-emitting another event), and emits of any
//     event with any argument (Buffers, strings, Uint8Arrays, errors, other
//     values, nothing). Recorded as well: each emit()'s result or error,
//     each pre-added listener call, and afterwards the listeners left.
//   * Real HTTP requests on a raw socket: bodies sent whole or chunked,
//     with any length option, limit and encoding, and requests aborted part
//     way. Recorded: the callback call and the listeners left on the
//     request, whether it flows, and whether it completed.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it; PROPERTY_RUNS for the number of runs), so every run checks the same
// cases.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const asyncHooks = require('node:async_hooks')
const { Buffer } = require('node:buffer')
const { EventEmitter } = require('node:events')
const http = require('node:http')
const net = require('node:net')
const { Readable, Stream, Writable } = require('node:stream')
const fc = require('fast-check')
const Module = require('node:module')
const path = require('node:path')
const charset = require('../../lib/charset')
const fork = require('../../lib/raw-body')

// Express's raw-body decodes with lib/charset (TextDecoder) where 3.0.2 uses
// iconv-lite, so the reference is raw-body 3.0.2 loaded with iconv-lite
// replaced, for that load only, by the same decoding: the comparison covers
// everything raw-body does around the decoder. test/charset.js checks the
// decoding itself. The stand-in turns the encoding into a string once, with
// `'' + encoding` as iconv-lite does, and throws iconv-lite's message for a
// charset it doesn't have (iconv-lite turns an unknown one into a string a
// second time, for its message).
function loadReference() {
  const main = require.resolve('raw-body-3.0.2')
  const iconvPath = require.resolve('iconv-lite', { paths: [path.dirname(main)] })
  const saved = [require.cache[iconvPath], require.cache[main]]
  const iconv = new Module(iconvPath)
  iconv.filename = iconvPath
  iconv.loaded = true
  iconv.exports = {
    getDecoder(encoding) {
      const label = '' + encoding
      try {
        return charset.getDecoder(label)
      } catch {
        throw new Error('Encoding not recognized: ' + JSON.stringify(label))
      }
    }
  }
  require.cache[iconvPath] = iconv
  delete require.cache[main]
  try {
    return require('raw-body-3.0.2')
  } finally {
    for (const [id, module] of [
      [iconvPath, saved[0]],
      [main, saved[1]]
    ]) {
      if (module) require.cache[id] = module
      else delete require.cache[id]
    }
  }
}

const reference = loadReference()

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns
// a case that never settles fails the test instead of stalling the run
const TIMEOUT = { timeout: 120000 }

const NativePromise = global.Promise
class SubPromise extends NativePromise {}

function check(property, numRuns) {
  return fc.assert(property, { numRuns: numRuns, seed: SEED })
}

// ---------------------------------------------------------------------------
// specs

const STREAM_EVENTS = ['aborted', 'close', 'data', 'end', 'error', 'pause', 'resume', 'readable', 'unpipe', 'pipe']

const encodingArb = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(undefined, null, true, 'utf-8', 'utf8', 'latin1', 'utf-16', 'utf-16le') },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      false,
      '',
      0,
      1,
      'UTF-8',
      'iso-8859-1',
      'utf-16be',
      'utf-32',
      'utf-32le',
      'ucs2',
      'base64',
      'hex',
      'ascii',
      'binary',
      'win1252',
      'cp720',
      'shift_jis',
      'utf-7',
      'nope',
      'Encoding not recognized: '
    )
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom({ obj: 'utf8' }, { obj: 'throws' }, { obj: 'throws-string' }, { obj: 'empty' })
  }
)

const limitArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(undefined, null) },
  { weight: 6, arbitrary: fc.integer({ min: 0, max: 60 }) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 60 }).map(String) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -1,
      2.5,
      true,
      '1kb',
      '0.01kb',
      '10b',
      '20 B',
      '1.5kb',
      '1e1',
      '0x10',
      '-5',
      'abc',
      '',
      '  20  ',
      '1gb'
    )
  }
)

const lengthArb = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(undefined, null) },
  { weight: 6, arbitrary: fc.constantFrom('exact', 'exact-string', 'exact+1', 'exact-1') },
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 60 }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      -1,
      2.5,
      1e21,
      '2.5',
      '',
      ' ',
      ' 3 ',
      '0x10',
      '1e1',
      '5abc',
      'abc',
      true,
      false,
      'array-empty',
      'array-exact',
      'valueOf',
      'symbol',
      'bigint'
    )
  }
)

const optionsArb = fc.oneof(
  { weight: 2, arbitrary: fc.constant({ kind: 'none' }) },
  { weight: 1, arbitrary: fc.constant({ kind: 'undefined' }) },
  { weight: 1, arbitrary: fc.constantFrom(null, false, 0, '', true, 'utf-8', 'latin1', 'nope', 42).map(valueOption) },
  {
    weight: 10,
    arbitrary: fc.record(
      {
        kind: fc.constant('object'),
        proxy: fc.boolean(),
        encoding: encodingArb,
        limit: limitArb,
        length: lengthArb
      },
      { requiredKeys: ['kind', 'proxy'] }
    )
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'function' }) }
)

function valueOption(value) {
  return { kind: 'value', value: value }
}

const callbackArb = fc.oneof(
  { weight: 4, arbitrary: fc.constant('named') },
  { weight: 2, arbitrary: fc.constant('anonymous') },
  { weight: 3, arbitrary: fc.constant('none') },
  { weight: 1, arbitrary: fc.constantFrom('null', 'string', 'number') }
)

const promiseArb = fc.oneof(
  { weight: 8, arbitrary: fc.constant('native') },
  { weight: 1, arbitrary: fc.constantFrom('removed', 'subclass') }
)

const callArb = fc.record({
  options: optionsArb,
  callback: callbackArb,
  promise: promiseArb
})

// bytes, with whole and partial multi-byte sequences, and BOMs
const bytesArb = fc.oneof(
  { weight: 4, arbitrary: fc.uint8Array({ maxLength: 8 }).map((a) => Array.from(a)) },
  { weight: 4, arbitrary: fc.string({ unit: 'binary', maxLength: 4 }).map((s) => Array.from(Buffer.from(s))) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      [0xe2, 0x82],
      [0xac],
      [0xf0, 0x9f, 0x98],
      [0x80],
      [0xff, 0xfe],
      [0xfe, 0xff],
      [0xef, 0xbb, 0xbf],
      [0x00, 0x00, 0xfe, 0xff],
      [0x41, 0x00]
    )
  }
)

const argArb = fc.oneof(
  { weight: 6, arbitrary: bytesArb.map((bytes) => ({ kind: 'bytes', bytes: bytes })) },
  { weight: 2, arbitrary: fc.constant({ kind: 'none' }) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 4 }).map((s) => ({ kind: 'string', value: s })) },
  { weight: 1, arbitrary: bytesArb.map((bytes) => ({ kind: 'uint8', bytes: bytes })) },
  { weight: 1, arbitrary: fc.constantFrom('boom', '').map((m) => ({ kind: 'error', message: m })) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(undefined, null, 0, 3, '', 'x', true).map((v) => ({ kind: 'value', value: v }))
  },
  { weight: 1, arbitrary: fc.nat({ max: 9 }).map((n) => ({ kind: 'lengthy', n: n })) }
)

const emitterEventArb = fc.oneof(
  { weight: 8, arbitrary: fc.constant('data') },
  { weight: 2, arbitrary: fc.constantFrom('end', 'error', 'aborted', 'close') },
  { weight: 1, arbitrary: fc.constant('other') }
)

const emitterStepArb = fc.oneof(
  { weight: 8, arbitrary: fc.record({ op: fc.constant('emit'), event: emitterEventArb, arg: argArb }) },
  { weight: 2, arbitrary: fc.constantFrom({ op: 'tick' }, { op: 'nextTick' }) }
)

const preListenerArb = fc.record({
  event: fc.constantFrom('data', 'close', 'end', 'error', 'aborted'),
  name: fc.constantFrom('ondata', 'cleanup', 'onclose', 'other'),
  // emit this event once, from the listener, before raw-body's runs
  relay: fc.option(fc.constantFrom('end', 'aborted', 'data', 'close', 'error'), { nil: undefined })
})

// usually the first value, sometimes one of the others
function mostly(common, ...rare) {
  return fc.oneof({ weight: 5, arbitrary: fc.constant(common) }, { weight: 1, arbitrary: fc.constantFrom(...rare) })
}

const emitterArb = fc.record({
  kind: fc.constantFrom('emitter', 'emitter', 'legacy'),
  readable: mostly('absent', true, false, 0, ''),
  decoder: mostly('absent', null, 'object'),
  state: mostly('absent', null, 'empty', 'encoding', 'decoder'),
  pause: fc.constantFrom('absent', 'function', 'value'),
  unpipe: mostly('absent', 'function', 'value'),
  // a legacy Stream piped with Stream.prototype.pipe
  dest: fc.constantFrom('none', 'writable', 'legacy'),
  listeners: fc.array(preListenerArb, { maxLength: 3 }),
  steps: fc.array(emitterStepArb, { maxLength: 8 }),
  end: mostly(true, false)
})

const readableStepArb = fc.oneof(
  { weight: 6, arbitrary: bytesArb.map((bytes) => ({ op: 'push', bytes: bytes })) },
  { weight: 3, arbitrary: fc.constantFrom({ op: 'tick' }, { op: 'nextTick' }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      { op: 'end' },
      { op: 'destroy' },
      { op: 'destroy-error' },
      { op: 'emit-error' },
      { op: 'emit-error-none' },
      { op: 'emit-aborted' },
      { op: 'emit-close' },
      { op: 'pause' },
      { op: 'resume' },
      { op: 'push-string' }
    )
  }
)

const readableArb = fc.record({
  kind: fc.constant('readable'),
  before: fc.array(bytesArb, { maxLength: 3 }),
  setup: mostly('none', 'ended', 'consumed', 'destroyed', 'encoding', 'resumed', 'paused'),
  dest: fc.constantFrom('none', 'none', 'writable', 'slow'),
  steps: fc.array(readableStepArb, { maxLength: 8 }),
  end: mostly(true, false)
})

const valueStreamArb = fc.record({
  kind: fc.constant('value'),
  value: fc.constantFrom('undefined', 'null', 'number', 'string', 'object', 'on-value', 'function')
})

const streamArb = fc.oneof(
  { weight: 5, arbitrary: readableArb },
  { weight: 5, arbitrary: emitterArb },
  { weight: 1, arbitrary: valueStreamArb }
)

// ---------------------------------------------------------------------------
// observation

function describeValue(value) {
  if (Buffer.isBuffer(value)) return { buffer: value.toString('hex') }
  if (value instanceof Uint8Array) return { uint8: Buffer.from(value).toString('hex') }
  if (value instanceof Error) {
    const props = {}
    for (const key of Object.getOwnPropertyNames(value)) {
      if (key === 'stack') continue
      props[key] = describeValue(value[key])
    }
    return { error: value.name, ctor: value.constructor.name, proto: Object.getPrototypeOf(value).name, props: props }
  }
  if (typeof value === 'string') return { string: value }
  if (typeof value === 'symbol' || typeof value === 'bigint') return { [typeof value]: String(value) }
  if (typeof value === 'number' && Number.isNaN(value)) return { number: 'NaN' }
  if (value !== null && typeof value === 'object') return { object: Object.keys(value) }
  if (typeof value === 'function') return { function: value.name }
  return { [typeof value]: value }
}

function describeThis(value) {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  return typeof value
}

function listenerNames(emitter) {
  const out = {}
  for (const event of STREAM_EVENTS) {
    const names = emitter.listeners(event).map((fn) => fn.name)
    if (names.length) out[event] = names
  }
  return out
}

async function turn(n) {
  for (let i = 0; i < n; i++) {
    await new NativePromise((resolve) => setImmediate(resolve))
  }
}

function nextTick() {
  return new NativePromise((resolve) => process.nextTick(resolve))
}

const errorSummary = describeValue

// ---------------------------------------------------------------------------
// building a case

function materializeEncoding(encoding, log) {
  if (encoding && typeof encoding === 'object') {
    switch (encoding.obj) {
      case 'utf8':
        return {
          toString: function () {
            log.push('encoding.toString')
            return 'utf8'
          }
        }
      case 'throws':
        return {
          toString: function () {
            log.push('encoding.toString')
            throw new Error('encoding toString')
          }
        }
      case 'throws-string':
        return {
          toString: function () {
            log.push('encoding.toString')
            throw 'encoding toString'
          }
        }
      default:
        return {}
    }
  }
  return encoding
}

function materializeLength(length, bodyLength, log) {
  switch (length) {
    case 'exact':
      return bodyLength
    case 'exact-string':
      return String(bodyLength)
    case 'exact+1':
      return bodyLength + 1
    case 'exact-1':
      return bodyLength - 1
    case 'array-empty':
      return []
    case 'array-exact':
      return [bodyLength]
    case 'valueOf':
      return {
        valueOf: function () {
          log.push('length.valueOf')
          return bodyLength
        },
        toString: function () {
          log.push('length.toString')
          return String(bodyLength)
        }
      }
    case 'symbol':
      return Symbol('length')
    case 'bigint':
      return BigInt(bodyLength)
    default:
      return length
  }
}

function materializeOptions(spec, bodyLength, log) {
  switch (spec.kind) {
    case 'value':
      return spec.value
    case 'object': {
      const options = {}
      if ('encoding' in spec) options.encoding = materializeEncoding(spec.encoding, log)
      if ('limit' in spec) options.limit = spec.limit
      if ('length' in spec) options.length = materializeLength(spec.length, bodyLength, log)
      if (!spec.proxy) return options
      return new Proxy(options, {
        get: function (target, key, receiver) {
          log.push(`options.get ${String(key)}`)
          return Reflect.get(target, key, receiver)
        }
      })
    }
    default:
      return undefined
  }
}

function makeCallback(kind, record) {
  switch (kind) {
    case 'named':
      return function namedCallback(...args) {
        record(this, args)
      }
    case 'anonymous':
      return [
        function (...args) {
          record(this, args)
        }
      ][0]
    case 'null':
      return null
    case 'string':
      return 'callback'
    case 'number':
      return 1
    default:
      return undefined
  }
}

function chunkOf(arg) {
  switch (arg.kind) {
    case 'bytes':
      return Buffer.from(arg.bytes)
    case 'uint8':
      return new Uint8Array(arg.bytes)
    case 'string':
      return arg.value
    case 'error':
      return new Error(arg.message)
    case 'value':
      return arg.value
    case 'lengthy':
      return { length: arg.n }
    default:
      return undefined
  }
}

function bodyLengthOf(spec) {
  if (spec.kind === 'readable') {
    let n = 0
    for (const bytes of spec.before) n += bytes.length
    for (const step of spec.steps) if (step.op === 'push') n += step.bytes.length
    return n
  }
  if (spec.kind === 'value') return 0
  let n = 0
  for (const step of spec.steps) {
    if (step.op === 'emit' && step.event === 'data' && step.arg.kind === 'bytes') n += step.arg.bytes.length
  }
  return n
}

// a Proxy that logs every property read and write on the emitter
function logged(target, log) {
  return new Proxy(target, {
    get: function (t, key, receiver) {
      log.push(`stream.get ${String(key)}`)
      return Reflect.get(t, key, receiver)
    },
    set: function (t, key, value, receiver) {
      log.push(`stream.set ${String(key)}`)
      return Reflect.set(t, key, value, receiver)
    },
    deleteProperty: function (t, key) {
      log.push(`stream.delete ${String(key)}`)
      return Reflect.deleteProperty(t, key)
    }
  })
}

function makeWritable(log, name, slow) {
  const written = []
  const dest = new Writable({
    highWaterMark: slow ? 1 : 16384,
    write: function (chunk, encoding, cb) {
      written.push(Buffer.from(chunk).toString('hex'))
      if (slow) setImmediate(cb)
      else cb()
    }
  })
  dest.on('error', function destErrorListener(err) {
    log.push({ [`${name} error`]: errorSummary(err) })
  })
  return { dest: dest, written: written }
}

function makeLegacyDest(log) {
  const dest = new Stream()
  dest.writable = true
  dest.write = function (chunk) {
    log.push({ 'dest write': describeValue(chunk) })
    return true
  }
  dest.end = function () {
    log.push('dest end')
  }
  dest.destroy = function () {
    log.push('dest destroy')
  }
  return dest
}

function buildEmitter(spec, log) {
  const target = spec.kind === 'legacy' ? new Stream() : new EventEmitter()
  if (spec.readable !== 'absent') target.readable = spec.readable
  if (spec.decoder === 'object') target._decoder = {}
  else if (spec.decoder !== 'absent') target._decoder = spec.decoder
  switch (spec.state) {
    case 'absent':
      break
    case 'empty':
      target._readableState = {}
      break
    case 'encoding':
      target._readableState = { encoding: 'utf8' }
      break
    case 'decoder':
      target._readableState = { decoder: {} }
      break
    default:
      target._readableState = spec.state
  }
  if (spec.pause === 'function') {
    target.pause = function pause() {
      log.push('stream pause()')
    }
  } else if (spec.pause === 'value') {
    target.pause = 1
  }
  if (spec.unpipe === 'function') {
    target.unpipe = function unpipe(...args) {
      log.push(`stream unpipe(${args.length})`)
    }
  } else if (spec.unpipe === 'value') {
    target.unpipe = 1
  }

  const stream = logged(target, log)
  let dest = null
  if (spec.kind === 'legacy' && spec.dest !== 'none') {
    dest = spec.dest === 'legacy' ? makeLegacyDest(log) : makeWritable(log, 'dest', false).dest
    stream.pipe(dest)
  }

  for (const listener of spec.listeners) {
    let relayed = false
    const fn = function (...args) {
      log.push({ listener: listener.name, event: listener.event, args: args.length, this: this === stream })
      if (listener.relay && !relayed) {
        relayed = true
        try {
          log.push({ relay: listener.relay, result: stream.emit(listener.relay) })
        } catch (err) {
          log.push({ relay: listener.relay, threw: errorSummary(err) })
        }
      }
    }
    Object.defineProperty(fn, 'name', { value: listener.name })
    stream.on(listener.event, fn)
  }

  return { stream: stream, target: target, dest: dest }
}

function buildReadable(spec, log) {
  const stream = new Readable({ read: function () {} })
  stream.on('error', function testErrorListener(err) {
    log.push({ 'stream error': errorSummary(err) })
  })
  for (const bytes of spec.before) stream.push(Buffer.from(bytes))

  let dest = null
  let written = null
  if (spec.dest !== 'none') {
    const made = makeWritable(log, 'dest', spec.dest === 'slow')
    dest = made.dest
    written = made.written
    stream.pipe(dest)
  }

  return { stream: stream, dest: dest, written: written }
}

async function setupReadable(spec, built) {
  const stream = built.stream
  switch (spec.setup) {
    case 'ended':
      stream.push(null)
      break
    case 'consumed':
      stream.push(null)
      stream.resume()
      await turn(2)
      break
    case 'destroyed':
      stream.destroy()
      await turn(1)
      break
    case 'encoding':
      stream.setEncoding('utf8')
      break
    case 'resumed':
      stream.resume()
      break
    case 'paused':
      stream.pause()
      break
  }
}

function streamValue(value) {
  switch (value) {
    case 'undefined':
      return undefined
    case 'null':
      return null
    case 'number':
      return 42
    case 'string':
      return 'str'
    case 'object':
      return {}
    case 'on-value':
      return { on: 1 }
    default: {
      const fn = function () {}
      fn.on = function () {}
      return fn
    }
  }
}

// ---------------------------------------------------------------------------
// running a case

// the async resources made while getRawBody() runs; one hook for every
// case (making one per case slows Node.js 22 down as they add up)
let recording = null
asyncHooks
  .createHook({
    init: function (id, type) {
      if (recording) recording.push(type)
    }
  })
  .enable()

// one AsyncLocalStorage, with a new store for each case (on Node.js 22
// each instance stays enabled, and slows every later async operation)
const als = new asyncHooks.AsyncLocalStorage()

function call(getRawBody, stream, callSpec, bodyLength, log) {
  const store = { id: 'store' }

  function record(self, args) {
    log.push({
      callback: args.length,
      this: describeThis(self),
      store: als.getStore() === store,
      args: args.map(errorSummary)
    })
  }

  const options = materializeOptions(callSpec.options, bodyLength, log)
  const callback = makeCallback(callSpec.callback, record)
  const args = [stream]
  if (callSpec.options.kind === 'function') {
    args.push(makeCallback(callSpec.callback === 'anonymous' ? 'anonymous' : 'named', record))
    if (callSpec.callback !== 'none') args.push(callback)
  } else if (callSpec.options.kind !== 'none') {
    args.push(options)
    if (callSpec.callback !== 'none') args.push(callback)
  } else if (callSpec.callback !== 'none') {
    args.push(callback)
  }

  const resources = []

  let result
  if (callSpec.promise === 'removed') global.Promise = undefined
  if (callSpec.promise === 'subclass') global.Promise = SubPromise
  recording = resources
  try {
    result = als.run(store, function () {
      return { returned: getRawBody(...args) }
    })
  } catch (err) {
    result = { threw: errorSummary(err) }
  } finally {
    recording = null
    global.Promise = NativePromise
  }
  log.push({ resources: resources })

  if (result.threw) {
    log.push(result)
    return
  }
  const returned = result.returned
  if (returned && typeof returned.then === 'function') {
    log.push({ returned: returned.constructor.name })
    als.run(store, function () {
      returned.then(
        function (value) {
          log.push({ resolved: errorSummary(value), store: als.getStore() === store })
        },
        function (err) {
          log.push({ rejected: errorSummary(err), store: als.getStore() === store })
        }
      )
    })
  } else {
    log.push({ returned: describeValue(returned) })
  }
}

async function runEmitterSteps(spec, stream) {
  const log = []
  for (const step of spec.steps) {
    if (step.op === 'tick') {
      await turn(1)
      continue
    }
    if (step.op === 'nextTick') {
      await nextTick()
      continue
    }
    try {
      const arg = chunkOf(step.arg)
      const result = step.arg.kind === 'none' ? stream.emit(step.event) : stream.emit(step.event, arg)
      log.push({ emit: step.event, result: result })
    } catch (err) {
      log.push({ emit: step.event, threw: errorSummary(err) })
    }
  }
  return log
}

async function runCase(getRawBody, streamSpec, callSpec) {
  const log = []
  const bodyLength = bodyLengthOf(streamSpec)

  if (streamSpec.kind === 'value') {
    call(getRawBody, streamValue(streamSpec.value), callSpec, bodyLength, log)
    await turn(2)
    return log
  }

  if (streamSpec.kind === 'readable') {
    const built = buildReadable(streamSpec, log)
    const stream = built.stream
    await setupReadable(streamSpec, built)
    log.push('call')
    call(getRawBody, stream, callSpec, bodyLength, log)
    for (const step of streamSpec.steps) {
      try {
        switch (step.op) {
          case 'push':
            log.push({ push: stream.push(Buffer.from(step.bytes)) })
            break
          case 'push-string':
            log.push({ push: stream.push('str') })
            break
          case 'end':
            log.push({ end: stream.push(null) })
            break
          case 'tick':
            await turn(1)
            break
          case 'nextTick':
            await nextTick()
            break
          case 'destroy':
            stream.destroy()
            break
          case 'destroy-error':
            stream.destroy(new Error('destroyed'))
            break
          case 'emit-error':
            log.push({ emit: 'error', result: stream.emit('error', new Error('emitted')) })
            break
          case 'emit-error-none':
            log.push({ emit: 'error', result: stream.emit('error') })
            break
          case 'emit-aborted':
            log.push({ emit: 'aborted', result: stream.emit('aborted') })
            break
          case 'emit-close':
            log.push({ emit: 'close', result: stream.emit('close') })
            break
          case 'pause':
            stream.pause()
            break
          case 'resume':
            stream.resume()
            break
        }
      } catch (err) {
        log.push({ step: step.op, threw: errorSummary(err) })
      }
    }
    if (streamSpec.end) {
      try {
        log.push({ end: stream.push(null) })
      } catch (err) {
        log.push({ end: errorSummary(err) })
      }
    }
    await turn(3)
    log.push({
      after: listenerNames(stream),
      flowing: stream.readableFlowing,
      paused: stream.isPaused(),
      destroyed: stream.destroyed,
      ended: stream.readableEnded,
      pipes: stream._readableState.pipes.length,
      buffered: stream.readableLength,
      dest: built.dest && listenerNames(built.dest),
      written: built.written
    })
    // nothing of this case may run during the next one
    stream.destroy()
    if (built.dest) built.dest.destroy()
    await turn(3)
    return log
  }

  const built = buildEmitter(streamSpec, log)
  const stream = built.stream
  log.push('call')
  call(getRawBody, stream, callSpec, bodyLength, log)
  log.push(...(await runEmitterSteps(streamSpec, stream)))
  if (streamSpec.end) {
    try {
      log.push({ end: stream.emit('end') })
    } catch (err) {
      log.push({ end: errorSummary(err) })
    }
  }
  await turn(3)
  log.push({ after: listenerNames(built.target), dest: built.dest && listenerNames(built.dest) })
  return log
}

describe('the same as raw-body 3.0.2', function () {
  it('exports the same function', function () {
    function shape(fn) {
      const descriptors = Object.getOwnPropertyDescriptors(fn)
      return {
        type: typeof fn,
        keys: Reflect.ownKeys(fn).map(String),
        name: fn.name,
        length: fn.length,
        prototype: Object.getOwnPropertyNames(fn.prototype),
        writable: Object.keys(descriptors).filter((key) => descriptors[key].writable)
      }
    }
    assert.deepStrictEqual(shape(fork), shape(reference))
  })

  it(
    'on any stream, options and callback',
    async function () {
      await check(
        fc.asyncProperty(streamArb, callArb, async function (streamSpec, callSpec) {
          const expected = await runCase(reference, streamSpec, callSpec)
          const actual = await runCase(fork, streamSpec, callSpec)
          assert.deepStrictEqual(actual, expected)
        }),
        RUNS
      )
    },
    TIMEOUT.timeout
  )

  it(
    'on options alone, read through Proxies',
    async function () {
      // every option and coercion read, on an emitter that ends at once
      const streamSpec = {
        kind: 'emitter',
        readable: 'absent',
        decoder: 'absent',
        state: 'absent',
        pause: 'absent',
        unpipe: 'absent',
        dest: 'none',
        listeners: [],
        steps: [{ op: 'emit', event: 'data', arg: { kind: 'bytes', bytes: [0x61, 0xc3, 0xa9] } }],
        end: true
      }
      const proxiedArb = fc.record(
        {
          kind: fc.constant('object'),
          proxy: fc.constant(true),
          encoding: encodingArb,
          limit: limitArb,
          length: lengthArb
        },
        { requiredKeys: ['kind', 'proxy'] }
      )
      await check(
        fc.asyncProperty(proxiedArb, callbackArb, async function (options, callback) {
          const callSpec = { options: options, callback: callback, promise: 'native' }
          const expected = await runCase(reference, streamSpec, callSpec)
          const actual = await runCase(fork, streamSpec, callSpec)
          assert.deepStrictEqual(actual, expected)
        }),
        Math.ceil(RUNS / 3)
      )
    },
    TIMEOUT.timeout
  )
})

// ---------------------------------------------------------------------------
// real HTTP requests

describe('the same as raw-body 3.0.2 on HTTP requests', function () {
  let server
  let handler = null

  before(function (done) {
    server = http.createServer(function (req, res) {
      handler(req, res)
    })
    server.listen(0, '127.0.0.1', done)
  })

  after(function (done) {
    server.closeAllConnections()
    server.close(done)
  })

  const httpArb = fc.record({
    body: fc.uint8Array({ maxLength: 48 }).map((a) => Array.from(a)),
    framing: fc.constantFrom('length', 'length', 'chunked', 'abort'),
    chunks: fc.integer({ min: 1, max: 3 }),
    length: fc.constantFrom('header', 'header', 'none', 'exact', 'exact+1', 'exact-1'),
    limit: limitArb,
    encoding: fc.constantFrom(undefined, true, 'utf-8', 'latin1', 'utf-16le', 'nope')
  })

  function request(getRawBody, spec) {
    return new NativePromise(function (resolve) {
      const log = []
      const body = Buffer.from(spec.body)
      const sent = spec.framing === 'abort' ? body.subarray(0, Math.floor(body.length / 2)) : body
      let socket = null
      let payload

      handler = function (req, res) {
        const options = { limit: spec.limit, encoding: spec.encoding }
        if (spec.length === 'header') options.length = req.headers['content-length']
        else if (spec.length === 'exact') options.length = body.length
        else if (spec.length === 'exact+1') options.length = body.length + 1
        else if (spec.length === 'exact-1') options.length = body.length - 1

        let settled = false
        let finished = false
        getRawBody(req, options, function (err, value) {
          settled = true
          log.push({ callback: errorSummary(err), value: value === undefined ? 'undefined' : errorSummary(value) })
          finish()
        })

        if (spec.framing === 'abort') {
          // once the server has read what was sent, drop the connection
          const wait = function () {
            if (finished) return
            if (req.socket.bytesRead < payload.length) return setImmediate(wait)
            setImmediate(function () {
              setImmediate(function () {
                socket.destroy()
                setTimeout(function () {
                  if (!settled) finish()
                }, 20)
              })
            })
          }
          wait()
        }

        function finish() {
          if (finished) return
          finished = true
          setImmediate(function () {
            log.push({
              after: listenerNames(req),
              flowing: req.readableFlowing,
              complete: req.complete
            })
            if (!res.headersSent && !res.destroyed) res.end()
            socket.destroy()
            resolve(log)
          })
        }
      }

      const head = ['POST / HTTP/1.1', 'Host: localhost', 'Connection: close']
      let encoded
      if (spec.framing === 'chunked') {
        head.push('Transfer-Encoding: chunked')
        const parts = []
        const size = Math.ceil(body.length / spec.chunks) || 1
        for (let i = 0; i < body.length; i += size) {
          const part = body.subarray(i, i + size)
          parts.push(Buffer.from(`${part.length.toString(16)}\r\n`), part, Buffer.from('\r\n'))
        }
        parts.push(Buffer.from('0\r\n\r\n'))
        encoded = Buffer.concat(parts)
      } else {
        head.push(`Content-Length: ${body.length}`)
        encoded = sent
      }
      payload = Buffer.concat([Buffer.from(`${head.join('\r\n')}\r\n\r\n`), encoded])

      socket = net.connect(server.address().port, '127.0.0.1', function () {
        // one write, so the server reads it in one go
        socket.write(payload)
      })
      socket.on('error', function () {})
      socket.resume()
    })
  }

  it(
    'on any body, framing, length, limit and encoding',
    async function () {
      await check(
        fc.asyncProperty(httpArb, async function (spec) {
          const expected = await request(reference, spec)
          const actual = await request(fork, spec)
          assert.deepStrictEqual(actual, expected)
        }),
        Math.ceil(RUNS / 6)
      )
    },
    TIMEOUT.timeout
  )
})

describe('property: what `import` sees, as raw-body 3.0.2', function () {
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
        ['--input-type=module', '-e', script, require.resolve('../../lib/raw-body'), require.resolve('raw-body-3.0.2')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
