// The fork must behave exactly as forwarded 0.2.0 does. `reference` is the
// npm package itself, installed as forwarded-0.2.0.
//
// Each case builds the request afresh from one spec for each module, calls
// both, and compares:
//
//   * the result (its entries) or the error thrown (its class and message);
//   * every property read from the request, its `headers`, `socket` and
//     `connection`, and from the header when it is an object, in order (they
//     are Proxies that log each get).
//
// The X-Forwarded-For header is built from the pieces the parser reads
// (addresses, spaces, tabs, commas) and random strings over them, or is a
// value of another kind: missing, empty, a number, an array, a String
// object. The request may be missing or falsy, have no headers, a socket
// with or without an address, or no socket and a `connection` (or none).
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/forwarded's test/property.js, run with Vitest on
// lib/forwarded.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import fc from 'fast-check'
import fork from '../../lib/forwarded'
import reference from 'forwarded-0.2.0'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY } from '../property/support'

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const piece = fc.constantFrom(
  '10.0.0.1',
  '192.168.0.10',
  '::1',
  '[::1]:80',
  'a',
  'unknown',
  ' ',
  '  ',
  '\t',
  ',',
  ', ',
  ' ,',
  ',,',
  '\u00a0',
  '\u2c20'
)
const pieces = fc.array(piece, { maxLength: 12 }).map((a) => a.join(''))

const headerValue = fc.oneof(
  { weight: 6, arbitrary: pieces },
  { weight: 2, arbitrary: fc.string({ maxLength: 12 }) },
  fc.constantFrom(
    { missing: true },
    { value: undefined },
    { value: null },
    { value: '' },
    { value: 0 },
    { value: 42 },
    { value: true },
    { value: ['10.0.0.1', '10.0.0.2'] },
    { value: [] },
    { string: '10.0.0.2, 10.0.0.1' },
    { string: '' }
  )
)

const socket = fc.oneof(
  fc.constantFrom('127.0.0.1', '::1', undefined, '').map((address) => ({ address })),
  fc.constantFrom({ none: true }, { falsy: null }, { falsy: 0 }, { falsy: '' })
)

const connection = fc.constantFrom({ address: '10.9.9.9' }, { address: undefined }, { none: true }, { falsy: null })

const request = fc.oneof(
  { weight: 8, arbitrary: fc.record({ header: headerValue, socket, connection }) },
  fc.constantFrom({ req: undefined }, { req: null }, { req: 0 }, { req: '' }, { req: false }, { noHeaders: true })
)

// --- building the arguments --------------------------------------------------

function logged(name, target, log) {
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(['get', name, typeof key === 'symbol' ? key.toString() : key])
      return Reflect.get(t, key, receiver)
    }
  })
}

function makeHeader(spec, log) {
  if (typeof spec === 'string') return spec
  if (Object.hasOwn(spec, 'string')) return logged('header', new String(spec.string), log)
  if (Array.isArray(spec.value)) return logged('header', spec.value.slice(), log)
  return spec.value
}

function makeAddressHolder(name, spec, log) {
  if (Object.hasOwn(spec, 'falsy')) return spec.falsy
  if (spec.none) return undefined
  const holder: Record<string, any> = {}
  if (spec.address !== undefined) holder.remoteAddress = spec.address
  return logged(name, holder, log)
}

function makeRequest(spec, log) {
  if (Object.hasOwn(spec, 'req')) return spec.req
  if (spec.noHeaders) return logged('req', { socket: { remoteAddress: '1.1.1.1' } }, log)
  const headers = {}
  if (typeof spec.header === 'string' || !spec.header.missing) {
    headers['x-forwarded-for'] = makeHeader(spec.header, log)
  }
  const req: Record<string, any> = { headers: logged('headers', headers, log) }
  const s = makeAddressHolder('socket', spec.socket, log)
  if (s !== undefined || !spec.socket.none) req.socket = s
  const c = makeAddressHolder('connection', spec.connection, log)
  if (c !== undefined || !spec.connection.none) req.connection = c
  return logged('req', req, log)
}

// --- running both ------------------------------------------------------------

function run(module, spec) {
  const log = []
  const req = makeRequest(spec, log)
  try {
    const result = module(req)
    return { log, result: [Object.getPrototypeOf(result) === Array.prototype, ...result] }
  } catch (err) {
    return { log, threw: err.constructor.name, message: err.message }
  }
}

// A tab is optional whitespace, as a space is (upstream's unreleased fix,
// upstream PR 49), where 0.2.0 kept it in the address. So for a header with
// tabs, the fork gives 0.2.0's result for the header with spaces in their
// place, with any tab inside an address kept as it is.
function same(spec) {
  const ours = run(fork, spec)
  if (typeof spec.header === 'string' && spec.header.includes('\t')) {
    const spaced = run(reference, { ...spec, header: spec.header.replaceAll('\t', ' ') })
    const untabbed = ours.result
      ? { ...ours, result: ours.result.map((x) => (typeof x === 'string' ? x.replaceAll('\t', ' ') : x)) }
      : ours
    assert.deepStrictEqual(untabbed, spaced)
    return
  }
  assert.deepStrictEqual(ours, run(reference, spec))
}

// --- the properties ----------------------------------------------------------

describe('forwarded(req)', () => {
  it('gives 0.2.0 results, errors and reads', () => {
    check(fc.property(request, (spec) => same(spec)))
  })

  // every header kind with every socket and connection, so each branch is
  // checked whatever PROPERTY_RUNS is
  it('reads every header, socket and connection kind as 0.2.0 does', () => {
    const headers = [
      '',
      '10.0.0.1',
      ' 10.0.0.2 ,  , 10.0.0.1 ',
      ',',
      '  ',
      'a,b,,c',
      '\t10.0.0.1\t',
      { missing: true },
      { value: undefined },
      { value: null },
      { value: 0 },
      { value: 42 },
      { value: true },
      { value: ['10.0.0.1', '10.0.0.2'] },
      { value: [] },
      { string: '10.0.0.2, 10.0.0.1' },
      { string: '' }
    ]
    const sockets = [{ address: '127.0.0.1' }, { address: undefined }, { none: true }, { falsy: null }, { falsy: 0 }]
    const connections = [{ address: '10.9.9.9' }, { address: undefined }, { none: true }, { falsy: null }]
    for (const header of headers) {
      for (const s of sockets) {
        for (const c of connections) same({ header, socket: s, connection: c })
      }
    }
    for (const req of [undefined, null, 0, '', false]) same({ req })
    same({ noHeaders: true })
  })
})

describe('module', () => {
  it('has 0.2.0 exports', () => {
    assert.strictEqual(typeof fork, 'function')
    assert.strictEqual(fork.name, reference.name)
    assert.strictEqual(fork.length, reference.length)
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    assert.strictEqual(fork.__esModule, reference.__esModule)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 0.2.0', () => {
    const script = [
      "import { pathToFileURL } from 'node:url'",
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          script,
          require.resolve('../../lib/forwarded'),
          require.resolve('forwarded-0.2.0')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
