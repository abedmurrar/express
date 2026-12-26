// The fork must behave exactly as ipaddr.js 1.9.1 does. `reference` is the
// npm package itself, installed as ipaddr.js-1.9.1.
//
// Each case builds the arguments afresh from one spec for each module, calls
// both, and compares:
//
//   * the result, or the error thrown (its class and message). Addresses
//     are compared by class (the module's own IPv4 or IPv6), prototype and
//     own properties; arrays by entries, own property names and String();
//   * every property read from the arrays and range lists passed in, in
//     order (they are Proxies that log each get). The constructors keep the
//     arrays they are given, so later reads by the methods are logged too.
//
// Strings are built from the pieces the parsers read (decimal, octal and hex
// parts, `.`, `:`, `::`, zone indexes, `/` and prefix lengths) and random
// strings over them; values of other kinds (numbers, null, arrays, String
// objects) go in too. Every address that parses is put through every method,
// and matched against others with every listed prefix length.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/ipaddr.js's test/property.js, run with Vitest on
// lib/ipaddr.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import vm from 'node:vm'
import fc from 'fast-check'
import fork from '../../lib/ipaddr'
// @ts-expect-error 1.9.1's typings declare an ambient module "ipaddr.js", not a module file
import reference1_9_1 from 'ipaddr.js-1.9.1'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY } from '../property/support'

// What the fork gives: 1.9.1's results, except that the dotted part of a
// transitional IPv6 address is plain decimal, as for inet_pton(AF_INET6)
// (upstream's unreleased fix on its 2.x line, commit 97f20854). 1.9.1 read
// ::ffff:0x7f.0.0.1 as ::ffff:127.0.0.1 and ::ffff:0177.0.0.1 as
// ::ffff:177.0.0.1. So the reference is 1.9.1 with such an address, wherever
// a string goes in, replaced by one 1.9.1 rejects on the same path: the same
// text with its dots as "!", which no regex of 1.9.1's takes.
const V4_PART = '(0?\\d+|0x[a-f0-9]+)'
const V4_DECIMAL = '(0|[1-9]\\d*)'
const V6_PART = '(?:[0-9a-f]+::?)+'
const transitional = (part) =>
  new RegExp(
    '^((?:' + V6_PART + ')|(?:::)(?:' + V6_PART + ')?)' + [part, part, part, part].join('\\.') + '(%[0-9a-z]{1,})?$',
    'i'
  )
const TRANSITIONAL_1_9_1 = transitional(V4_PART)
const TRANSITIONAL_DECIMAL = transitional(V4_DECIMAL)

function notDecimal(address) {
  return TRANSITIONAL_1_9_1.test(address) && !TRANSITIONAL_DECIMAL.test(address)
}

function rejected(arg) {
  if (typeof arg !== 'string') return arg
  const slash = arg.lastIndexOf('/')
  const address = slash === -1 ? arg : arg.slice(0, slash)
  return notDecimal(address) ? address.replaceAll('.', '!') + arg.slice(address.length) : arg
}

function withDecimalParts(fn) {
  return function (...args) {
    return fn.apply(this, args.map(rejected))
  }
}

// the class itself, for instanceof and its prototype, with its parsers wrapped
function wrapClass(cls) {
  return new Proxy(cls, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver)
      return typeof value === 'function' && Object.hasOwn(target, key) ? withDecimalParts(value) : value
    }
  })
}

const reference = new Proxy(reference1_9_1, {
  get(target, key, receiver) {
    const value = Reflect.get(target, key, receiver)
    if (key === 'IPv4' || key === 'IPv6') return wrapClass(value)
    return typeof value === 'function' ? withDecimalParts(value) : value
  }
})

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// --- specs -------------------------------------------------------------------

const V4_PARTS = [
  '0',
  '1',
  '00',
  '01',
  '08',
  '010',
  '0377',
  '0400',
  '127',
  '192',
  '255',
  '256',
  '0x',
  '0x0',
  '0xff',
  '0XFF',
  '0x100',
  '0xg',
  '4294967295',
  '4294967296',
  '037777777777',
  '0xffffffff',
  '0x100000000',
  '-1',
  'a',
  ''
]

const V6_STRINGS = [
  '::',
  '::1',
  '1::',
  '::ffff:192.168.1.1',
  '::ffff:c0a8:101',
  '::FFFF:127.0.0.1',
  '::ffff:0.0.0.0',
  '::ffff:255.255.255.256',
  '::ffff:01.02.03.04',
  '::ffff:0x1.2.3.4',
  '::1.2.3.4',
  '1:2:3:4:5:6:1.2.3.4',
  '1:2:3:4:5:6:7:1.2.3.4',
  'fe80::1',
  'fe80::1%eth0',
  'fe80::1%1',
  'fe80::1%',
  'fe80::1%eth0%1',
  'fe80::1%ETH0',
  'fe80::1%Eth0',
  '::1.2.3.4%Z',
  '::1.2.3.4%z',
  '2001:db8::',
  '2001:db8:0:0:1:0:0:1',
  '2001:0db8:0000:0000:0001:0000:0000:0001',
  '2001:db8::1:0:0:1',
  '2002::',
  '64:ff9b::1.2.3.4',
  '::ffff:0:1.2.3.4',
  'fc00::',
  'ff02::1',
  '1:2:3:4:5:6:7:8',
  '1:2:3:4:5:6:7:8:9',
  '1:2:3:4:5:6:7::',
  '::2:3:4:5:6:7:8',
  '1::2::3',
  ':1',
  '1:',
  ':::',
  '10000::',
  'fffff::',
  'g::',
  '1:2:3:4:5:6:7',
  '0:0:0:0:0:0:0:0',
  '0:0:0:0:0:ffff:0:0',
  'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
  'ffff:ffff:ffff:ffff:0:0:0:0',
  'ffff:ff00::',
  'ffff:fffe::',
  'fff0::'
]

const V4_STRINGS = [
  '0.0.0.0',
  '127.0.0.1',
  '192.168.1.1',
  '10.0.0.1',
  '172.16.0.1',
  '100.64.0.1',
  '169.254.0.1',
  '224.0.0.1',
  '255.255.255.255',
  '192.0.2.1',
  '240.0.0.1',
  '255.255.255.0',
  '255.255.0.255',
  '255.128.0.0',
  '254.0.0.0',
  '0.255.0.0',
  '1.2.3',
  '1.2.3.4.5',
  '01.02.03.04',
  '0xc0.0xa8.1.1',
  '0xc0a80101',
  '3232235777',
  '030052000401',
  '1.2.3.04',
  ' 1.2.3.4',
  '1.2.3.4 '
]

const PREFIXES = [
  '0',
  '1',
  '7',
  '8',
  '9',
  '10',
  '12',
  '16',
  '24',
  '31',
  '32',
  '33',
  '48',
  '64',
  '96',
  '127',
  '128',
  '129'
]

const piece = fc.constantFrom(
  ...V4_PARTS,
  '.',
  ':',
  '::',
  'ffff',
  'fe80',
  'db8',
  '%',
  '%eth0',
  '/',
  '/24',
  '/128',
  ' ',
  'x',
  'X'
)

const dotted = fc.array(fc.constantFrom(...V4_PARTS), { minLength: 1, maxLength: 5 }).map((parts) => parts.join('.'))

const known = fc.constantFrom(...V4_STRINGS, ...V6_STRINGS)

const address = fc.oneof(
  { weight: 4, arbitrary: known },
  { weight: 3, arbitrary: dotted },
  { weight: 3, arbitrary: fc.array(piece, { maxLength: 10 }).map((a) => a.join('')) },
  { weight: 1, arbitrary: fc.string({ maxLength: 10 }) }
)

const cidr = fc.oneof(
  fc.tuple(address, fc.constantFrom(...PREFIXES, '-1', '01', 'x', '', '8/8')).map(([a, p]) => a + '/' + p),
  address
)

const NOT_STRINGS = [undefined, null, 0, 1, 3232235777, true, {}]
const notString = fc.constantFrom(
  ...NOT_STRINGS.map((value) => ({ value })),
  { array: ['1.2.3.4'] },
  { boxed: '1.2.3.4' }
)

const BYTE_VALUES = [0, 1, 127, 128, 255, 256, -1, 0xffff, 0x10000, 1.5, Number.NaN, '1', '0x10', undefined, null]
const bytes = fc.oneof(
  fc.array(fc.constantFrom(...BYTE_VALUES), { maxLength: 17 }),
  fc.constantFrom(4, 8, 16).chain((n) => fc.array(fc.integer({ min: 0, max: 0xffff }), { minLength: n, maxLength: n }))
)

const BITS = [0, 1, 7, 8, 9, 16, 24, 31, 32, 33, 48, 64, 96, 127, 128, 129, -1, 1.5, Number.NaN, '8', null, undefined]

// --- building the arguments --------------------------------------------------

function logged(name, target, log) {
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(['get', name, typeof key === 'symbol' ? key.toString() : key])
      return Reflect.get(t, key, receiver)
    }
  })
}

function makeString(spec) {
  if (typeof spec === 'string') return spec
  if (Object.hasOwn(spec, 'array')) return spec.array.slice()
  if (Object.hasOwn(spec, 'boxed')) return new String(spec.boxed)
  return spec.value
}

// --- comparing ---------------------------------------------------------------

function show(value, module, seen = new Set()) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return { value }
  if (typeof value === 'function') return { function: value.name }
  if (seen.has(value)) return { cycle: true }
  seen.add(value)
  const own = () => Object.getOwnPropertyNames(value).map((k) => [k, show(value[k], module, seen)])
  if (value instanceof module.IPv4) {
    return { IPv4: own(), proto: Object.getPrototypeOf(value) === module.IPv4.prototype }
  }
  if (value instanceof module.IPv6) {
    return { IPv6: own(), proto: Object.getPrototypeOf(value) === module.IPv6.prototype }
  }
  if (Array.isArray(value)) return { array: own(), keys: Object.keys(value), string: String(value) }
  return { object: own(), proto: Object.getPrototypeOf(value) === Object.prototype }
}

function run(module, call) {
  const log = []
  try {
    const result = call(module, log)
    return { log, result: show(result, module) }
  } catch (err) {
    return { log, threw: err.constructor.name, message: err.message }
  }
}

function same(call) {
  assert.deepStrictEqual(run(fork, call), run(reference, call))
}

// the methods of each kind of address, as 1.9.1 has them
const IPV4_METHODS = [
  'kind',
  'toString',
  'toNormalizedString',
  'toByteArray',
  'range',
  'toIPv4MappedAddress',
  'prefixLengthFromSubnetMask'
]
const IPV6_METHODS = [
  'kind',
  'toString',
  'toRFC5952String',
  'toByteArray',
  'toNormalizedString',
  'toFixedLengthString',
  'range',
  'isIPv4MappedAddress',
  'toIPv4Address',
  'prefixLengthFromSubnetMask'
]

// every method of whatever `string` parses to, each from a fresh parse
function allMethods(string) {
  for (const method of [...IPV4_METHODS, ...IPV6_METHODS]) {
    same((m) => {
      const addr = m.parse(string)
      if (typeof addr[method] !== 'function') return 'no ' + method
      return addr[method]()
    })
  }
}

// --- the properties ----------------------------------------------------------

describe('parsing', () => {
  it('gives 1.9.1 results and errors for every parser', () => {
    check(
      fc.property(address, (s) => {
        same((m) => m.isValid(s))
        same((m) => m.parse(s))
        same((m) => m.process(s))
        same((m) => m.IPv4.parser(s))
        same((m) => m.IPv4.isIPv4(s))
        same((m) => m.IPv4.isValid(s))
        same((m) => m.IPv4.isValidFourPartDecimal(s))
        same((m) => m.IPv4.parse(s))
        same((m) => m.IPv6.parser(s))
        same((m) => m.IPv6.isIPv6(s))
        same((m) => m.IPv6.isValid(s))
        same((m) => m.IPv6.parse(s))
      })
    )
  })

  it('gives 1.9.1 results and errors for CIDR ranges', () => {
    check(
      fc.property(cidr, (s) => {
        same((m) => m.parseCIDR(s))
        same((m) => m.IPv4.parseCIDR(s))
        same((m) => m.IPv6.parseCIDR(s))
        same((m) => m.IPv4.broadcastAddressFromCIDR(s))
        same((m) => m.IPv4.networkAddressFromCIDR(s))
      })
    )
  })

  it('throws as 1.9.1 does on values that are not strings', () => {
    check(
      fc.property(notString, (spec) => {
        for (const fn of [
          (m) => m.isValid(makeString(spec)),
          (m) => m.parse(makeString(spec)),
          (m) => m.process(makeString(spec)),
          (m) => m.parseCIDR(makeString(spec)),
          (m) => m.IPv4.parser(makeString(spec)),
          (m) => m.IPv4.isValid(makeString(spec)),
          (m) => m.IPv4.isValidFourPartDecimal(makeString(spec)),
          (m) => m.IPv4.parse(makeString(spec)),
          (m) => m.IPv4.parseCIDR(makeString(spec)),
          (m) => m.IPv4.broadcastAddressFromCIDR(makeString(spec)),
          (m) => m.IPv6.parser(makeString(spec)),
          (m) => m.IPv6.isValid(makeString(spec)),
          (m) => m.IPv6.parse(makeString(spec)),
          (m) => m.IPv6.parseCIDR(makeString(spec))
        ]) {
          same(fn)
        }
      })
    )
  })

  // every listed part in every place, so each parser branch is checked
  // whatever PROPERTY_RUNS is
  it('parses every listed part, address and prefix as 1.9.1 does', () => {
    const strings = [...V4_STRINGS, ...V6_STRINGS]
    for (const part of V4_PARTS) {
      const places = [part + '.1.1.1', '1.' + part + '.1.1', '1.1.' + part + '.1', '1.1.1.' + part]
      strings.push(part, ...places, ...places.map((p) => '::ffff:' + p), ...places.map((p) => '::' + p))
    }
    for (const s of strings) {
      same((m) => m.parse(s))
      same((m) => m.IPv4.parser(s))
      same((m) => m.IPv6.parser(s))
      same((m) => m.IPv4.isValidFourPartDecimal(s))
      for (const p of PREFIXES) {
        same((m) => m.parseCIDR(s + '/' + p))
        same((m) => m.IPv4.broadcastAddressFromCIDR(s + '/' + p))
        same((m) => m.IPv4.networkAddressFromCIDR(s + '/' + p))
      }
    }
  })
})

describe('addresses', () => {
  it('give 1.9.1 results from every method', () => {
    check(fc.property(address, (s) => allMethods(s)))
  })

  it('give 1.9.1 results from every method on every listed address', () => {
    for (const s of [...V4_STRINGS, ...V6_STRINGS]) allMethods(s)
  })

  it('match as 1.9.1 does, with every prefix length and both forms', () => {
    const strings = [...V4_STRINGS, ...V6_STRINGS]
    for (const a of strings) {
      for (const b of ['0.0.0.0', '192.168.0.0', '10.1.2.3', '::', '::ffff:0:0', 'fe80::', '2001:db8::1', 'garbage']) {
        for (const bits of BITS) {
          same((m) => m.parse(a).match(m.parse(b), bits))
          same((m) => m.parse(a).match([m.parse(b), bits]))
        }
      }
    }
  })

  it('match duck-typed addresses as 1.9.1 does', () => {
    const others = [
      { kind: 'ipv4', octets: [1, 2] },
      { kind: 'ipv6', parts: [1, 2, 3] },
      { kind: 'ipv4', octets: [1, 2, 3, 4, 5] },
      { kind: 'other', octets: [1, 2, 3, 4] }
    ]
    for (const a of ['1.2.3.4', '::1']) {
      for (const o of others) {
        for (const bits of [0, 8, 64]) {
          same((m, log) => {
            const other = { kind: () => o.kind, octets: logged('octets', o.octets, log), parts: o.parts }
            return m.parse(a).match(other, bits)
          })
        }
      }
    }
  })

  it('convert with the byte arrays and parts they are given, as 1.9.1 does', () => {
    check(
      fc.property(bytes, (b) => {
        same((m, log) => m.fromByteArray(logged('bytes', b.slice(), log)))
        same((m, log) => new m.IPv4(logged('octets', b.slice(), log)))
        same((m, log) => new m.IPv6(logged('parts', b.slice(), log)))
        same((m, log) => new m.IPv6(logged('parts', b.slice(), log), 'eth0'))
        same((m, log) => {
          const addr = m.fromByteArray(logged('bytes', b.slice(), log))
          const methods = addr.kind() === 'ipv4' ? IPV4_METHODS : IPV6_METHODS
          return methods.map((method) => {
            // an octet given as a string such as '0x10' prints as it is, and
            // toIPv4MappedAddress() parses "::ffff:" and the address, which is
            // then not decimal: checked on its own below
            if (method === 'toIPv4MappedAddress' && notDecimal('::ffff:' + addr.toString())) return 'not decimal'
            try {
              return show(addr[method](), m)
            } catch (err) {
              return err.message
            }
          })
        })
        let addr
        try {
          addr = fork.fromByteArray(b.slice())
        } catch {
          return
        }
        if (addr.kind() === 'ipv4' && notDecimal('::ffff:' + addr.toString())) {
          assert.throws(() => addr.toIPv4MappedAddress(), TypeError)
        }
      })
    )
  })

  it('keep the arrays they are given, as 1.9.1 does', () => {
    same((m) => {
      const octets = [1, 2, 3, 4]
      const addr = new m.IPv4(octets)
      octets[0] = 300
      return [addr.octets === octets, addr.toString(), addr.toByteArray()]
    })
    same((m) => {
      const parts: (number | string)[] = [1, 2, 3, 4, 5, 6, 7, 8]
      const addr = new m.IPv6(parts)
      parts[7] = 'x'
      return [addr.parts === parts, addr.toNormalizedString()]
    })
  })

  it('take zone ids as 1.9.1 does', () => {
    for (const zone of [undefined, '', 'eth0', 0, 1, '%x', null]) {
      same((m) => new m.IPv6([0xfe80, 0, 0, 0, 0, 0, 0, 1], zone))
      same((m) => new m.IPv6([0xfe80, 0, 0, 0, 0, 0, 0, 1], zone).toString())
      same((m) => new m.IPv6([0xfe80, 0, 0, 0, 0, 0, 0, 1], zone).toFixedLengthString())
    }
  })
})

describe('subnet masks', () => {
  // the octets and parts are kept, so they can be changed after the checks;
  // the mask tables are read with `in`, which sees inherited names
  it('read changed octets and parts as 1.9.1 does', () => {
    for (const value of ['constructor', 'toString', '__proto__', '255', 255.5, -0, null]) {
      for (const place of [0, 3]) {
        same((m) => {
          const addr = m.IPv4.parse('255.255.255.0')
          addr.octets[place] = value
          return addr.prefixLengthFromSubnetMask()
        })
        same((m) => {
          const addr = m.IPv6.parse('ffff:ffff::')
          addr.parts[place] = value
          return addr.prefixLengthFromSubnetMask()
        })
      }
    }
  })

  it('give 1.9.1 masks for every prefix length', () => {
    const prefixes = [-1, 0, 1, 7, 8, 9, 15, 16, 23, 24, 31, 32, 33, 8.5, '24', '0x10', ' 8', 'x', Number.NaN, null]
    for (let n = 0; n <= 32; n++) prefixes.push(n)
    for (const prefix of [...prefixes, undefined, true, Symbol('s')]) {
      same((m) => m.IPv4.subnetMaskFromPrefixLength(prefix))
    }
  })
})

describe('subnetMatch(address, rangeList, defaultName)', () => {
  it('gives 1.9.1 results and reads', () => {
    check(
      fc.property(
        known,
        fc.constantFrom(undefined, null, 'none', ''),
        fc.constantFrom('list', 'pair', 'empty', 'inherited', 'mixed'),
        (s, defaultName, shape) => {
          same((m, log) => {
            const addr = m.parse(s)
            const v4 = m.IPv4.parse('10.0.0.0')
            const v6 = m.IPv6.parse('fe80::')
            const lists = {
              list: { a: [[v4, 8]], b: [[v6, 10]] },
              pair: { a: [v4, 8], b: [v6, 10] },
              empty: { a: [] },
              mixed: {
                a: [
                  [v6, 10],
                  [v4, 8]
                ],
                b: [v4, 0]
              }
            }
            const rangeList =
              shape === 'inherited'
                ? Object.assign(Object.create({ inherited: [[v4, 0]] }), { own: [[v6, 128]] })
                : lists[shape]
            return m.subnetMatch(addr, logged('rangeList', rangeList, log), defaultName)
          })
        }
      )
    )
  })
})

describe('static methods', () => {
  // they use `this` (`this.parser`, `new this(...)`), as in 1.9.1, so a
  // subclass with its own parser gets its own results; IPv6.parse() checks
  // for `parts` being null, which 1.9.1's own parser never gives
  it('use this, as 1.9.1 does', () => {
    same((m) => m.IPv6.parse.call({ parser: () => ({ parts: null }) }, '::1'))
    same((m) => m.IPv6.parse.call({ parser: () => ({ parts: [1, 2], zoneId: 'z' }) }, '::1'))
    same((m) => {
      class Sub extends m.IPv6 {}
      Sub.parser = () => ({ parts: [0, 0, 0, 0, 0, 0, 0, 7], zoneId: undefined })
      const parsed = m.IPv6.parse.call(Sub, 'anything')
      return [parsed instanceof Sub, parsed.toString(), m.IPv6.isValid.call(Sub, 'anything')]
    })
    same((m) => {
      class Sub extends m.IPv4 {}
      Sub.parser = () => [9, 9, 9, 9]
      Sub.parse = m.IPv4.parse
      const parsed = m.IPv4.parseCIDR.call(Sub, 'x/8')
      return [parsed[0] instanceof Sub, String(parsed), m.IPv4.isIPv4.call(Sub, 'x'), m.IPv4.isValid.call(Sub, 'x')]
    })
    same((m) => m.process.call({ parse: () => m.IPv6.parse('::ffff:1.2.3.4') }, 'x'))
  })
})

describe('subnetMatch with arrays from another realm', () => {
  // 1.9.1 tells a pair from a list with `instanceof Array`, which an array
  // made in another realm (node:vm) fails
  it('reads them as 1.9.1 does', () => {
    for (const shape of ['pair', 'list']) {
      same((m) => {
        const subnet = m.IPv4.parse('10.0.0.0')
        const foreign = vm.runInNewContext('(a, b) => [a, b]')(subnet, 8)
        const rangeList = shape === 'pair' ? { a: foreign } : { a: vm.runInNewContext('(p) => [p]')(foreign) }
        return m.subnetMatch(m.IPv4.parse('10.1.2.3'), rangeList, 'none')
      })
    }
  })
})

describe('strict mode', () => {
  // 1.9.1 is sloppy-mode code; the fork is strict. They differ only here,
  // on misuse that already fails in 1.9.1, and on two function properties.
  it('throws a TypeError, as 1.9.1 does, for a static method called on its own', () => {
    for (const module of [fork, reference1_9_1]) {
      const { parse, parseCIDR } = module.IPv4
      const { process } = module
      assert.throws(() => parse('1.2.3.4'), TypeError)
      assert.throws(() => parseCIDR('1.2.3.4/8'), TypeError)
      assert.throws(() => process('1.2.3.4'), TypeError)
    }
    // isValid() catches the error, in both
    same((m) => {
      const { isValid } = m.IPv4
      return isValid('1.2.3.4')
    })
  })

  it('sets octets on the module for ipaddr.IPv4() without new, as 1.9.1 does', () => {
    same((m) => {
      const result = m.IPv4([1, 2, 3, 4])
      const octets = m.octets
      delete m.octets
      return [result, octets]
    })
  })

  it('throws a TypeError for a detached IPv4() without new, where 1.9.1 sets globalThis.octets', () => {
    const { IPv4: ours } = fork
    const { IPv4: theirs } = reference1_9_1
    assert.throws(() => ours([1, 2, 3, 4]), TypeError)
    assert.strictEqual(theirs([1, 2, 3, 4]), undefined)
    assert.deepStrictEqual(globalThis.octets, [1, 2, 3, 4])
    delete globalThis.octets
  })

  // 1.9.1's IPv4 and IPv6 have them on Node.js 22 and 24 (sloppy-mode
  // functions), not on 26
  it('has no own arguments and caller on IPv4 and IPv6', () => {
    for (const name of ['IPv4', 'IPv6']) {
      assert.ok(!Object.hasOwn(fork[name], 'arguments'))
      assert.ok(!Object.hasOwn(fork[name], 'caller'))
    }
  })
})

describe('module', () => {
  function shape(module) {
    // own arguments and caller: see 'strict mode'
    const describeObject = (o) =>
      Reflect.ownKeys(o)
        .filter((k) => typeof o !== 'function' || (k !== 'arguments' && k !== 'caller'))
        .map((k) => {
          const d = Object.getOwnPropertyDescriptor(o, k)
          const v = d.value
          return [
            String(k),
            d.enumerable,
            typeof v === 'function' ? ['function', v.name, v.length] : typeof v,
            d.writable,
            d.configurable
          ]
        })
    const forIn = (o) => {
      const keys = []
      for (const k in o) keys.push(k)
      return keys
    }
    return {
      module: describeObject(module),
      IPv4: describeObject(module.IPv4),
      IPv6: describeObject(module.IPv6),
      IPv4prototype: describeObject(module.IPv4.prototype),
      IPv6prototype: describeObject(module.IPv6.prototype),
      IPv4forIn: forIn(new module.IPv4([1, 2, 3, 4])),
      IPv6forIn: forIn(new module.IPv6([1, 2, 3, 4, 5, 6, 7, 8], 'z')),
      sharedIsIP: module.IPv4.isIPv4 === module.IPv6.isIPv6,
      IPv4ranges: show(module.IPv4.prototype.SpecialRanges, module),
      IPv6ranges: show(module.IPv6.prototype.SpecialRanges, module),
      esModule: module.__esModule
    }
  }

  it('has 1.9.1 exports, statics, prototypes and special ranges', () => {
    assert.deepStrictEqual(shape(fork), shape(reference1_9_1))
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 1.9.1', () => {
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
        ['--input-type=module', '-e', script, require.resolve('../../lib/ipaddr'), require.resolve('ipaddr.js-1.9.1')],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
