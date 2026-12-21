'use strict'

// The fork must behave exactly as proxy-addr 2.0.8 does. `reference` is the
// npm package itself, installed as proxy-addr-2.0.8, on the npm forwarded and
// ipaddr.js; ours is on our copies of them (lib/forwarded, lib/ipaddr).
//
// Each case builds the arguments afresh from one spec for each module, calls
// both, and compares:
//
//   * the result or the error thrown (its class and message). A compiled
//     trust function is compared by its name and length and by what it
//     returns for every candidate address;
//   * every property read from the request and its headers and socket, in
//     order (they are Proxies that log each get), and every call of a trust
//     function passed in, with its arguments.
//
// Trust settings are built from range names (and names that are only on
// Object.prototype), IPv4, IPv6 and IPv4-mapped addresses, CIDR ranges with
// every kind of prefix, netmasks, and invalid entries, as one string or an
// array; values of other kinds go in too. Candidate addresses cover both
// families, mapped addresses, and strings that aren't addresses.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/proxy-addr's test/property.js, run with Vitest on
// lib/proxy-addr.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const fork = require('../../lib/proxy-addr')
const reference = require('proxy-addr-2.0.8')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const ADDRESSES = [
  '127.0.0.1',
  '10.0.0.1',
  '10.1.2.3',
  '172.16.5.5',
  '192.168.1.1',
  '169.254.1.1',
  '8.8.8.8',
  '0.0.0.0',
  '255.255.255.255',
  '::1',
  '::',
  'fe80::1',
  'fc00::1',
  '2001:db8::1',
  '::ffff:10.0.0.1',
  '::ffff:127.0.0.1',
  '::ffff:8.8.8.8',
  '::ffff:a00:1',
  '::ffff:0:0',
  '01.2.3.4',
  '0xa.0.0.1',
  'garbage',
  ''
]

const NAMES = ['loopback', 'linklocal', 'uniquelocal', '__proto__', 'constructor', 'toString', 'hasOwnProperty']

const RANGES = ['0', '1', '7', '8', '16', '24', '32', '33', '64', '96', '104', '127', '128', '129', '08', '', 'x', '-1']

const NETMASKS = [
  '255.0.0.0',
  '255.255.255.0',
  '255.255.0.255',
  '0.0.0.0',
  '255.255.255.255',
  '::ffff:255.0.0.0',
  'ffff::'
]

const ENTRIES = [
  ...NAMES,
  '127.0.0.1',
  '10.0.0.1',
  '::1',
  'fe80::',
  '::ffff:10.0.0.1',
  '::ffff:7f00:1',
  '10.0.0.0/8',
  '10.0.0.0/255.0.0.0',
  '::ffff:10.0.0.0/104',
  '::ffff:0:0/96',
  '::ffff:0:0/95',
  '::/0',
  '::/1',
  '2001:db8::/32',
  '10.0.0.0/8/8',
  '1.2.3',
  'x',
  ''
]

const entry = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(...ENTRIES) },
  {
    weight: 3,
    arbitrary: fc
      .tuple(fc.constantFrom('10.0.0.0', '127.0.0.1', '::1', 'fe80::', '::ffff:10.0.0.0'), fc.constantFrom(...RANGES))
      .map(([a, r]) => a + '/' + r)
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.constantFrom('10.0.0.0', '::1', '::ffff:10.0.0.0'), fc.constantFrom(...NETMASKS))
      .map(([a, m]) => a + '/' + m)
  },
  { weight: 1, arbitrary: fc.constantFrom(1, null, undefined, {}, ['loopback']) }
)

const trustSetting = fc.oneof(
  { weight: 3, arbitrary: entry },
  { weight: 4, arbitrary: fc.array(entry, { maxLength: 5 }).map((list) => ({ list })) },
  { weight: 1, arbitrary: fc.constantFrom(0, true, {}, '', [], { list: [] }) }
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

function makeTrust(spec) {
  if (spec !== null && typeof spec === 'object' && Object.hasOwn(spec, 'list')) return spec.list.slice()
  if (Array.isArray(spec)) return spec.slice()
  return spec
}

function makeRequest(spec, log) {
  const headers = {}
  if (spec.header !== undefined) headers['x-forwarded-for'] = spec.header
  return logged(
    'req',
    { headers: logged('headers', headers, log), socket: logged('socket', { remoteAddress: spec.socket }, log) },
    log
  )
}

// a trust function that logs its calls and trusts by a rule
function makeTrustFunction(rule, log) {
  return function trust(addr, i) {
    log.push(['trust', addr, i])
    switch (rule) {
      case 'all':
        return true
      case 'none':
        return false
      case 'ten':
        return /^10\./.test(addr)
      case 'first':
        return i === 0
      default:
        return 1
    }
  }
}

// --- comparing ---------------------------------------------------------------

function showTrust(trust) {
  return {
    name: trust.name,
    length: trust.length,
    results: ADDRESSES.map((addr, i) => trust(addr, i))
  }
}

function run(call) {
  return (module) => {
    const log = []
    try {
      const result = call(module, log)
      return { log, result: typeof result === 'function' ? showTrust(result) : result }
    } catch (err) {
      return { log, threw: err.constructor.name, message: err.message }
    }
  }
}

function same(call) {
  assert.deepStrictEqual(run(call)(fork), run(call)(reference))
}

// --- the properties ----------------------------------------------------------

const request = fc.record({
  socket: fc.constantFrom(...ADDRESSES.slice(0, 19), undefined),
  header: fc.option(
    fc.array(fc.constantFrom(...ADDRESSES), { maxLength: 5 }).map((a) => a.join(', ')),
    { nil: undefined }
  )
})

describe('compile(val)', () => {
  it('gives 2.0.8 trust functions and errors', () => {
    check(fc.property(trustSetting, (spec) => same((m) => m.compile(makeTrust(spec)))))
  })

  // every listed entry alone (one subnet) and with loopback (several), so
  // each family and mapping rule is checked whatever PROPERTY_RUNS is
  it('compiles every listed entry, range and netmask as 2.0.8 does', () => {
    const entries = [...ENTRIES]
    for (const a of ['10.0.0.0', '127.0.0.1', '::1', 'fe80::', '::ffff:10.0.0.0']) {
      for (const r of RANGES) entries.push(a + '/' + r)
    }
    for (const a of ['10.0.0.0', '::1', '::ffff:10.0.0.0']) {
      for (const mask of NETMASKS) entries.push(a + '/' + mask)
    }
    for (const e of entries) {
      same((m) => m.compile(e))
      same((m) => m.compile([e, 'loopback']))
      same((m) => m.compile(['::1', e]))
    }
    for (const v of [1, null, undefined, {}, true, 0, '', []]) {
      same((m) => m.compile(v))
      same((m) => m.compile([v]))
    }
  })
})

describe('compile(val) and its argument', () => {
  // 2.0.8 copies the array before splicing the range names in
  it('leaves the array it is given as it was', () => {
    for (const list of [['loopback'], ['uniquelocal', '10.0.0.1'], ['::1', 'linklocal', 'loopback']]) {
      same((m) => {
        const given = list.slice()
        m.compile(given)
        return given
      })
    }
  })
})

describe('proxyaddr(req, trust) and all(req, trust)', () => {
  it('give 2.0.8 results, reads and trust calls with a compiled setting', () => {
    check(
      fc.property(request, trustSetting, (req, spec) => {
        same((m, log) => m(makeRequest(req, log), makeTrust(spec)))
        same((m, log) => m.all(makeRequest(req, log), makeTrust(spec)))
      })
    )
  })

  it('give 2.0.8 results, reads and trust calls with a trust function', () => {
    check(
      fc.property(request, fc.constantFrom('all', 'none', 'ten', 'first', 'truthy'), (req, rule) => {
        same((m, log) => m(makeRequest(req, log), makeTrustFunction(rule, log)))
        same((m, log) => m.all(makeRequest(req, log), makeTrustFunction(rule, log)))
      })
    )
  })

  it('check their arguments as 2.0.8 does', () => {
    for (const req of [undefined, null, 0, '']) {
      same((m) => m(req, 'loopback'))
      same((m) => m.all(req, 'loopback'))
    }
    for (const trust of [undefined, null, 0, '', false]) {
      same((m, log) => m(makeRequest({ socket: '127.0.0.1', header: '10.0.0.1' }, log), trust))
      same((m, log) => m.all(makeRequest({ socket: '127.0.0.1', header: '10.0.0.1' }, log), trust))
    }
  })
})

describe('module', () => {
  it('has 2.0.8 exports', () => {
    assert.strictEqual(typeof fork, 'function')
    for (const [ours, theirs] of [
      [fork, reference],
      [fork.all, reference.all],
      [fork.compile, reference.compile]
    ]) {
      assert.strictEqual(ours.name, theirs.name)
      assert.strictEqual(ours.length, theirs.length)
    }
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    assert.deepStrictEqual(Object.getOwnPropertyNames(fork), Object.getOwnPropertyNames(reference))
    assert.strictEqual(fork.__esModule, reference.__esModule)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 2.0.8', () => {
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
          require.resolve('../../lib/proxy-addr'),
          require.resolve('proxy-addr-2.0.8')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
