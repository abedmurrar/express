// ipaddr.js 1.9.1 (whitequark/ipaddr.js, by whitequark and contributors,
// MIT), ported from its compiled lib/ipaddr.js to strict TypeScript.
//
// It keeps what a plain port would change, so results, errors and reads are
// 1.9.1's:
//
//   * methods are added to the prototypes and the module by assignment, so
//     they are enumerable and have no `name`, and the module and the
//     prototypes list their keys in 1.9.1's order;
//   * the static methods use `this` (`this.parser`, `new this(...)`), and
//     the instance methods look up `ipaddr.IPv4` and `ipaddr.IPv6` on the
//     module when called;
//   * the octets and parts arrays given to the constructors are kept, not
//     copied; values are not checked for type beyond 1.9.1's range checks;
//   * IPv6.parse() of a string that is not IPv6 throws the TypeError of
//     reading `parts` from null, IPv4.parser() throws (not returns null) on
//     a long value out of range, and an IPv4 part such as `0X1F` is read as
//     octal (`string[1] !== "x"`);
//   * `for...in` over the subnet list in subnetMatch(), `in` on the mask
//     tables, `parseInt` without a radix, and `match.apply`.
//
// 1.9.1 runs in sloppy mode; this runs in strict mode, which differs only on
// misuse that already fails, and on two function properties: a static
// method called on its own (`const { parse } = ipaddr.IPv4`) throws a
// TypeError in both, with another message; `IPv4([...])` called on its own
// without `new` throws a TypeError where 1.9.1 sets `globalThis.octets` and
// returns undefined; and IPv4 and IPv6 have no own `arguments` and `caller` (1.9.1's
// have them on Node.js 22 and 24).

'use strict'

// The address types, as `ipaddr.IPv4` and so on (the hand-written
// lib/ipaddr.js.d.ts gives the same names).
declare namespace ipaddr {
  export type IPv4Range =
    | 'unicast'
    | 'unspecified'
    | 'broadcast'
    | 'multicast'
    | 'linkLocal'
    | 'loopback'
    | 'carrierGradeNat'
    | 'private'
    | 'reserved'
  export type IPv6Range =
    | 'unicast'
    | 'unspecified'
    | 'linkLocal'
    | 'multicast'
    | 'loopback'
    | 'uniqueLocal'
    | 'ipv4Mapped'
    | 'rfc6145'
    | 'rfc6052'
    | '6to4'
    | 'teredo'
    | 'reserved'

  export interface RangeList<T> {
    [name: string]: [T, number] | [T, number][]
  }

  export interface IPv4 {
    octets: number[]
    kind(): 'ipv4'
    toString(): string
    toNormalizedString(): string
    toByteArray(): number[]
    match(other: IPv4, cidrRange: number): boolean
    match(mask: [IPv4, number]): boolean
    SpecialRanges: RangeList<IPv4>
    range(): IPv4Range
    toIPv4MappedAddress(): IPv6
    prefixLengthFromSubnetMask(): number | null
  }

  export interface IPv6 {
    parts: number[]
    zoneId?: string
    kind(): 'ipv6'
    toString(): string
    toRFC5952String(): string
    toByteArray(): number[]
    toNormalizedString(): string
    toFixedLengthString(): string
    match(other: IPv6, cidrRange: number): boolean
    match(mask: [IPv6, number]): boolean
    SpecialRanges: RangeList<IPv6>
    range(): IPv6Range
    isIPv4MappedAddress(): boolean
    toIPv4Address(): IPv4
    prefixLengthFromSubnetMask(): number | null
  }
}

type IPv4 = ipaddr.IPv4
type IPv6 = ipaddr.IPv6
type IPv4Range = ipaddr.IPv4Range
type IPv6Range = ipaddr.IPv6Range
type RangeList<T> = ipaddr.RangeList<T>

interface IPv4Constructor {
  new (octets: number[]): IPv4
  prototype: IPv4
  parser(string: string): number[] | null
  isIPv4(string: string): boolean
  isValid(string: string): boolean
  isValidFourPartDecimal(string: string): boolean
  parse(string: string): IPv4
  parseCIDR(string: string): [IPv4, number]
  subnetMaskFromPrefixLength(prefix: number): IPv4
  broadcastAddressFromCIDR(string: string): IPv4
  networkAddressFromCIDR(string: string): IPv4
}

interface IPv6Parts {
  parts: number[]
  zoneId: string | undefined
}

interface IPv6Constructor {
  new (parts: number[], zoneId?: string): IPv6
  prototype: IPv6
  parser(string: string): IPv6Parts | null
  isIPv6(string: string): boolean
  isValid(string: string): boolean
  parse(string: string): IPv6
  parseCIDR(string: string): [IPv6, number]
}

interface IPAddr {
  subnetMatch(address: IPv4, rangeList: RangeList<IPv4>, defaultName?: string): string
  subnetMatch(address: IPv6, rangeList: RangeList<IPv6>, defaultName?: string): string
  IPv4: IPv4Constructor
  IPv6: IPv6Constructor
  isValid(string: string): boolean
  parse(string: string): IPv4 | IPv6
  parseCIDR(string: string): [IPv4 | IPv6, number]
  fromByteArray(bytes: number[]): IPv4 | IPv6
  process(string: string): IPv4 | IPv6
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = ipaddr` alone, with no
 * `__esModule` marker, as in 1.9.1. The properties are added below, in
 * 1.9.1's order.
 * @public
 */

const ipaddr = {} as IPAddr
export = ipaddr

type Address = IPv4 | IPv6

function matchCIDR(first: number[], second: number[], partSize: number, cidrBits: number): boolean {
  if (first.length !== second.length) {
    throw new Error('ipaddr: cannot match CIDR for objects with different lengths')
  }
  let part = 0
  while (cidrBits > 0) {
    let shift = partSize - cidrBits
    if (shift < 0) {
      shift = 0
    }
    if ((first[part] as number) >> shift !== (second[part] as number) >> shift) {
      return false
    }
    cidrBits -= partSize
    part += 1
  }
  return true
}

ipaddr.subnetMatch = function (address: Address, rangeList: RangeList<Address>, defaultName?: string | null): string {
  if (defaultName == null) {
    defaultName = 'unicast'
  }
  // `for...in`, as in 1.9.1: inherited enumerable names are ranges too
  for (const rangeName in rangeList) {
    let rangeSubnets = rangeList[rangeName] as [Address, number][] | [Address, number]
    if (rangeSubnets[0] && !(rangeSubnets[0] instanceof Array)) {
      rangeSubnets = [rangeSubnets as [Address, number]]
    }
    const subnets = rangeSubnets as [Address, number][]
    for (let k = 0, len = subnets.length; k < len; k++) {
      const subnet = subnets[k] as [Address, number]
      if (address.kind() === subnet[0].kind()) {
        if ((address.match as (...args: unknown[]) => boolean).apply(address, subnet)) {
          return rangeName
        }
      }
    }
  }
  return defaultName
} as IPAddr['subnetMatch']

// --- IPv4 --------------------------------------------------------------------

const IPv4 = function IPv4(this: IPv4, octets: number[]) {
  if (octets.length !== 4) {
    throw new Error('ipaddr: ipv4 octet count should be 4')
  }
  for (let k = 0, len = octets.length; k < len; k++) {
    const octet = octets[k] as number
    if (!(0 <= octet && octet <= 255)) {
      throw new Error('ipaddr: ipv4 octet should fit in 8 bits')
    }
  }
  this.octets = octets
} as unknown as IPv4Constructor
ipaddr.IPv4 = IPv4

/**
 * Define the `toString` of `prototype`: once an app has frozen `Object.prototype`,
 * assigning it throws. ipaddr.js isn't in strict mode, and goes on without it.
 */
function setToString<T extends IPv4 | IPv6>(prototype: T, value: (this: T) => string): void {
  Object.defineProperty(prototype, 'toString', { value, writable: true, enumerable: true, configurable: true })
}

IPv4.prototype.kind = function () {
  return 'ipv4'
}

setToString(IPv4.prototype, function (this: IPv4) {
  return this.octets.join('.')
})

IPv4.prototype.toNormalizedString = function (this: IPv4) {
  return this.toString()
}

IPv4.prototype.toByteArray = function (this: IPv4) {
  return this.octets.slice(0)
}

IPv4.prototype.match = function (this: IPv4, other: IPv4 | [IPv4, number], cidrRange?: number) {
  if (cidrRange === undefined) {
    const ref = other as [IPv4, number]
    other = ref[0]
    cidrRange = ref[1]
  }
  if ((other as IPv4).kind() !== 'ipv4') {
    throw new Error('ipaddr: cannot match ipv4 address with non-ipv4 one')
  }
  return matchCIDR(this.octets, (other as IPv4).octets, 8, cidrRange)
}

IPv4.prototype.SpecialRanges = {
  unspecified: [[new IPv4([0, 0, 0, 0]), 8]],
  broadcast: [[new IPv4([255, 255, 255, 255]), 32]],
  multicast: [[new IPv4([224, 0, 0, 0]), 4]],
  linkLocal: [[new IPv4([169, 254, 0, 0]), 16]],
  loopback: [[new IPv4([127, 0, 0, 0]), 8]],
  carrierGradeNat: [[new IPv4([100, 64, 0, 0]), 10]],
  private: [
    [new IPv4([10, 0, 0, 0]), 8],
    [new IPv4([172, 16, 0, 0]), 12],
    [new IPv4([192, 168, 0, 0]), 16]
  ],
  reserved: [
    [new IPv4([192, 0, 0, 0]), 24],
    [new IPv4([192, 0, 2, 0]), 24],
    [new IPv4([192, 88, 99, 0]), 24],
    [new IPv4([198, 51, 100, 0]), 24],
    [new IPv4([203, 0, 113, 0]), 24],
    [new IPv4([240, 0, 0, 0]), 4]
  ]
}

IPv4.prototype.range = function (this: IPv4) {
  return ipaddr.subnetMatch(this, this.SpecialRanges) as IPv4Range
}

IPv4.prototype.toIPv4MappedAddress = function (this: IPv4) {
  return ipaddr.IPv6.parse('::ffff:' + this.toString())
}

IPv4.prototype.prefixLengthFromSubnetMask = function (this: IPv4) {
  const zerotable: Record<number, number> = {
    0: 8,
    128: 7,
    192: 6,
    224: 5,
    240: 4,
    248: 3,
    252: 2,
    254: 1,
    255: 0
  }
  let cidr = 0
  let stop = false
  for (let i = 3; i >= 0; i--) {
    const octet = this.octets[i] as number
    // `in`, as in 1.9.1: the key is a string, and inherited names count
    if (octet in zerotable) {
      const zeros = zerotable[octet] as number
      if (stop && zeros !== 0) {
        return null
      }
      if (zeros !== 8) {
        stop = true
      }
      cidr += zeros
    } else {
      return null
    }
  }
  return 32 - cidr
}

const ipv4Part = '(0?\\d+|0x[a-f0-9]+)'

const ipv4Regexes = {
  fourOctet: new RegExp('^' + ipv4Part + '\\.' + ipv4Part + '\\.' + ipv4Part + '\\.' + ipv4Part + '$', 'i'),
  longValue: new RegExp('^' + ipv4Part + '$', 'i')
}

IPv4.parser = function (string: string) {
  const parseIntAuto = function (string: string) {
    if (string[0] === '0' && string[1] !== 'x') {
      return parseInt(string, 8)
    } else {
      return parseInt(string)
    }
  }
  let match: RegExpMatchArray | null
  if ((match = string.match(ipv4Regexes.fourOctet))) {
    const ref = match.slice(1, 6)
    const results: number[] = []
    for (let k = 0, len = ref.length; k < len; k++) {
      results.push(parseIntAuto(ref[k] as string))
    }
    return results
  } else if ((match = string.match(ipv4Regexes.longValue))) {
    const value = parseIntAuto(match[1] as string)
    if (value > 0xffffffff || value < 0) {
      throw new Error('ipaddr: address outside defined range')
    }
    const results: number[] = []
    for (let shift = 0; shift <= 24; shift += 8) {
      results.push((value >> shift) & 0xff)
    }
    return results.reverse()
  } else {
    return null
  }
}

// --- IPv6 --------------------------------------------------------------------

const IPv6 = function IPv6(this: IPv6, parts: number[], zoneId?: string) {
  if (parts.length === 16) {
    this.parts = []
    for (let i = 0; i <= 14; i += 2) {
      this.parts.push(((parts[i] as number) << 8) | (parts[i + 1] as number))
    }
  } else if (parts.length === 8) {
    this.parts = parts
  } else {
    throw new Error('ipaddr: ipv6 part count should be 8 or 16')
  }
  const ref = this.parts
  for (let l = 0, len = ref.length; l < len; l++) {
    const part = ref[l] as number
    if (!(0 <= part && part <= 0xffff)) {
      throw new Error('ipaddr: ipv6 part should fit in 16 bits')
    }
  }
  if (zoneId) {
    this.zoneId = zoneId
  }
} as unknown as IPv6Constructor
ipaddr.IPv6 = IPv6

IPv6.prototype.kind = function () {
  return 'ipv6'
}

setToString(IPv6.prototype, function (this: IPv6) {
  return this.toNormalizedString().replace(/((^|:)(0(:|$))+)/, '::')
})

IPv6.prototype.toRFC5952String = function (this: IPv6) {
  const regex = /((^|:)(0(:|$)){2,})/g
  const string = this.toNormalizedString()
  let bestMatchIndex = 0
  let bestMatchLength = -1
  let match: RegExpExecArray | null
  while ((match = regex.exec(string))) {
    if (match[0].length > bestMatchLength) {
      bestMatchIndex = match.index
      bestMatchLength = match[0].length
    }
  }
  if (bestMatchLength < 0) {
    return string
  }
  return string.substring(0, bestMatchIndex) + '::' + string.substring(bestMatchIndex + bestMatchLength)
}

IPv6.prototype.toByteArray = function (this: IPv6) {
  const bytes: number[] = []
  const ref = this.parts
  for (let k = 0, len = ref.length; k < len; k++) {
    const part = ref[k] as number
    bytes.push(part >> 8)
    bytes.push(part & 0xff)
  }
  return bytes
}

IPv6.prototype.toNormalizedString = function (this: IPv6) {
  const ref = this.parts
  const results: string[] = []
  for (let k = 0, len = ref.length; k < len; k++) {
    results.push((ref[k] as number).toString(16))
  }
  const addr = results.join(':')
  let suffix = ''
  if (this.zoneId) {
    suffix = '%' + this.zoneId
  }
  return addr + suffix
}

IPv6.prototype.toFixedLengthString = function (this: IPv6) {
  const ref = this.parts
  const results: string[] = []
  for (let k = 0, len = ref.length; k < len; k++) {
    results.push((ref[k] as number).toString(16).padStart(4, '0'))
  }
  const addr = results.join(':')
  let suffix = ''
  if (this.zoneId) {
    suffix = '%' + this.zoneId
  }
  return addr + suffix
}

IPv6.prototype.match = function (this: IPv6, other: IPv6 | [IPv6, number], cidrRange?: number) {
  if (cidrRange === undefined) {
    const ref = other as [IPv6, number]
    other = ref[0]
    cidrRange = ref[1]
  }
  if ((other as IPv6).kind() !== 'ipv6') {
    throw new Error('ipaddr: cannot match ipv6 address with non-ipv6 one')
  }
  return matchCIDR(this.parts, (other as IPv6).parts, 16, cidrRange)
}

IPv6.prototype.SpecialRanges = {
  unspecified: [new IPv6([0, 0, 0, 0, 0, 0, 0, 0]), 128],
  linkLocal: [new IPv6([0xfe80, 0, 0, 0, 0, 0, 0, 0]), 10],
  multicast: [new IPv6([0xff00, 0, 0, 0, 0, 0, 0, 0]), 8],
  loopback: [new IPv6([0, 0, 0, 0, 0, 0, 0, 1]), 128],
  uniqueLocal: [new IPv6([0xfc00, 0, 0, 0, 0, 0, 0, 0]), 7],
  ipv4Mapped: [new IPv6([0, 0, 0, 0, 0, 0xffff, 0, 0]), 96],
  rfc6145: [new IPv6([0, 0, 0, 0, 0xffff, 0, 0, 0]), 96],
  rfc6052: [new IPv6([0x64, 0xff9b, 0, 0, 0, 0, 0, 0]), 96],
  '6to4': [new IPv6([0x2002, 0, 0, 0, 0, 0, 0, 0]), 16],
  teredo: [new IPv6([0x2001, 0, 0, 0, 0, 0, 0, 0]), 32],
  reserved: [[new IPv6([0x2001, 0xdb8, 0, 0, 0, 0, 0, 0]), 32]]
}

IPv6.prototype.range = function (this: IPv6) {
  return ipaddr.subnetMatch(this, this.SpecialRanges) as IPv6Range
}

IPv6.prototype.isIPv4MappedAddress = function (this: IPv6) {
  return this.range() === 'ipv4Mapped'
}

IPv6.prototype.toIPv4Address = function (this: IPv6) {
  if (!this.isIPv4MappedAddress()) {
    throw new Error('ipaddr: trying to convert a generic ipv6 address to ipv4')
  }
  const ref = this.parts.slice(-2)
  const high = ref[0] as number
  const low = ref[1] as number
  return new ipaddr.IPv4([high >> 8, high & 0xff, low >> 8, low & 0xff])
}

IPv6.prototype.prefixLengthFromSubnetMask = function (this: IPv6) {
  const zerotable: Record<number, number> = {
    0: 16,
    32768: 15,
    49152: 14,
    57344: 13,
    61440: 12,
    63488: 11,
    64512: 10,
    65024: 9,
    65280: 8,
    65408: 7,
    65472: 6,
    65504: 5,
    65520: 4,
    65528: 3,
    65532: 2,
    65534: 1,
    65535: 0
  }
  let cidr = 0
  let stop = false
  for (let i = 7; i >= 0; i--) {
    const part = this.parts[i] as number
    if (part in zerotable) {
      const zeros = zerotable[part] as number
      if (stop && zeros !== 0) {
        return null
      }
      if (zeros !== 16) {
        stop = true
      }
      cidr += zeros
    } else {
      return null
    }
  }
  return 128 - cidr
}

const ipv6Part = '(?:[0-9a-f]+::?)+'

const zoneIndex = '%[0-9a-z]{1,}'

// Not in ipaddr.js 1.9.1: like inet_pton(AF_INET6), the dotted part of a
// transitional address is plain decimal, without the octal and hexadecimal
// forms IPv4 addresses accept. From whitequark/ipaddr.js 97f20854,
// unreleased, on its 2.x line.
const ipv4DecimalPart = '(0|[1-9]\\d*)'

const ipv6Regexes = {
  zoneIndex: new RegExp(zoneIndex, 'i'),
  native: new RegExp('^(::)?(' + ipv6Part + ')?([0-9a-f]+)?(::)?(' + zoneIndex + ')?$', 'i'),
  transitional: new RegExp(
    '^((?:' +
      ipv6Part +
      ')|(?:::)(?:' +
      ipv6Part +
      ')?)' +
      (ipv4DecimalPart + '\\.' + ipv4DecimalPart + '\\.' + ipv4DecimalPart + '\\.' + ipv4DecimalPart) +
      ('(' + zoneIndex + ')?$'),
    'i'
  )
}

function expandIPv6(string: string, parts: number): IPv6Parts | null {
  if (string.indexOf('::') !== string.lastIndexOf('::')) {
    return null
  }
  let zoneId = (string.match(ipv6Regexes.zoneIndex) || [])[0]
  if (zoneId) {
    zoneId = zoneId.substring(1)
    string = string.replace(/%.+$/, '')
  }
  let colonCount = 0
  let lastColon = -1
  while ((lastColon = string.indexOf(':', lastColon + 1)) >= 0) {
    colonCount++
  }
  if (string.substr(0, 2) === '::') {
    colonCount--
  }
  if (string.substr(-2, 2) === '::') {
    colonCount--
  }
  if (colonCount > parts) {
    return null
  }
  let replacementCount = parts - colonCount
  let replacement = ':'
  while (replacementCount--) {
    replacement += '0:'
  }
  string = string.replace('::', replacement)
  if (string[0] === ':') {
    string = string.slice(1)
  }
  if (string[string.length - 1] === ':') {
    string = string.slice(0, -1)
  }
  const ref = string.split(':')
  const results: number[] = []
  for (let k = 0, len = ref.length; k < len; k++) {
    results.push(parseInt(ref[k] as string, 16))
  }
  return {
    parts: results,
    zoneId: zoneId
  }
}

IPv6.parser = function (string: string) {
  let match: RegExpMatchArray | null
  if (ipv6Regexes.native.test(string)) {
    return expandIPv6(string, 8)
  } else if ((match = string.match(ipv6Regexes.transitional))) {
    const zoneId = match[6] || ''
    // expandIPv6() returns null or an object whose `parts` is an array.
    // 1.9.1's `if (addr.parts)` is there only for its read, which throws
    // its TypeError on null. The read is kept, the test that can't fail isn't.
    const addr = expandIPv6((match[1] as string).slice(0, -1) + zoneId, 6) as IPv6Parts
    const parts = addr.parts
    const octets = [
      parseInt(match[2] as string, 10),
      parseInt(match[3] as string, 10),
      parseInt(match[4] as string, 10),
      parseInt(match[5] as string, 10)
    ]
    for (let k = 0, len = octets.length; k < len; k++) {
      const octet = octets[k] as number
      if (!(0 <= octet && octet <= 255)) {
        return null
      }
    }
    parts.push(((octets[0] as number) << 8) | (octets[1] as number))
    parts.push(((octets[2] as number) << 8) | (octets[3] as number))
    return {
      parts: parts,
      zoneId: addr.zoneId
    }
  }
  return null
}

// --- static methods ----------------------------------------------------------

// one function for both, as in 1.9.1
IPv4.isIPv4 = IPv6.isIPv6 = function (this: { parser(string: string): unknown }, string: string) {
  return this.parser(string) !== null
}

IPv4.isValid = function (this: IPv4Constructor, string: string) {
  try {
    new this(this.parser(string) as number[])
    return true
  } catch {
    return false
  }
}

IPv4.isValidFourPartDecimal = function (string: string) {
  if (ipaddr.IPv4.isValid(string) && string.match(/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){3}$/)) {
    return true
  } else {
    return false
  }
}

IPv6.isValid = function (this: IPv6Constructor, string: string) {
  if (typeof string === 'string' && string.indexOf(':') === -1) {
    return false
  }
  try {
    const addr = this.parser(string) as IPv6Parts
    new this(addr.parts, addr.zoneId as string)
    return true
  } catch {
    return false
  }
}

IPv4.parse = function (this: IPv4Constructor, string: string) {
  const parts = this.parser(string)
  if (parts === null) {
    throw new Error('ipaddr: string is not formatted like ip address')
  }
  return new this(parts)
}

IPv6.parse = function (this: IPv6Constructor, string: string) {
  // a string that isn't IPv6 makes `addr` null, and reading `parts` throws
  // a TypeError before the check, as in 1.9.1
  const addr = this.parser(string) as IPv6Parts
  if (addr.parts === null) {
    throw new Error('ipaddr: string is not formatted like ip address')
  }
  return new this(addr.parts, addr.zoneId as string)
}

IPv4.parseCIDR = function (this: IPv4Constructor, string: string) {
  let match: RegExpMatchArray | null
  if ((match = string.match(/^(.+)\/(\d+)$/))) {
    const maskLength = parseInt(match[2] as string)
    if (maskLength >= 0 && maskLength <= 32) {
      const parsed: [IPv4, number] = [this.parse(match[1] as string), maskLength]
      Object.defineProperty(parsed, 'toString', {
        value: function (this: unknown[]) {
          return this.join('/')
        }
      })
      return parsed
    }
  }
  throw new Error('ipaddr: string is not formatted like an IPv4 CIDR range')
}

IPv4.subnetMaskFromPrefixLength = function (this: IPv4Constructor, prefix: number) {
  prefix = parseInt(prefix as unknown as string)
  if (prefix < 0 || prefix > 32) {
    throw new Error('ipaddr: invalid IPv4 prefix length')
  }
  const octets = [0, 0, 0, 0]
  let j = 0
  const filledOctetCount = Math.floor(prefix / 8)
  while (j < filledOctetCount) {
    octets[j] = 255
    j++
  }
  if (filledOctetCount < 4) {
    octets[filledOctetCount] = (Math.pow(2, prefix % 8) - 1) << (8 - (prefix % 8))
  }
  return new this(octets)
}

IPv4.broadcastAddressFromCIDR = function (this: IPv4Constructor, string: string) {
  try {
    const cidr = this.parseCIDR(string)
    const ipInterfaceOctets = cidr[0].toByteArray()
    const subnetMaskOctets = this.subnetMaskFromPrefixLength(cidr[1]).toByteArray()
    const octets: number[] = []
    let i = 0
    while (i < 4) {
      octets.push(
        parseInt(ipInterfaceOctets[i] as unknown as string, 10) |
          (parseInt(subnetMaskOctets[i] as unknown as string, 10) ^ 255)
      )
      i++
    }
    return new this(octets)
  } catch {
    throw new Error('ipaddr: the address does not have IPv4 CIDR format')
  }
}

IPv4.networkAddressFromCIDR = function (this: IPv4Constructor, string: string) {
  try {
    const cidr = this.parseCIDR(string)
    const ipInterfaceOctets = cidr[0].toByteArray()
    const subnetMaskOctets = this.subnetMaskFromPrefixLength(cidr[1]).toByteArray()
    const octets: number[] = []
    let i = 0
    while (i < 4) {
      octets.push(
        parseInt(ipInterfaceOctets[i] as unknown as string, 10) & parseInt(subnetMaskOctets[i] as unknown as string, 10)
      )
      i++
    }
    return new this(octets)
  } catch {
    throw new Error('ipaddr: the address does not have IPv4 CIDR format')
  }
}

IPv6.parseCIDR = function (this: IPv6Constructor, string: string) {
  let match: RegExpMatchArray | null
  if ((match = string.match(/^(.+)\/(\d+)$/))) {
    const maskLength = parseInt(match[2] as string)
    if (maskLength >= 0 && maskLength <= 128) {
      const parsed: [IPv6, number] = [this.parse(match[1] as string), maskLength]
      Object.defineProperty(parsed, 'toString', {
        value: function (this: unknown[]) {
          return this.join('/')
        }
      })
      return parsed
    }
  }
  throw new Error('ipaddr: string is not formatted like an IPv6 CIDR range')
}

// --- module functions --------------------------------------------------------

ipaddr.isValid = function (string: string) {
  return ipaddr.IPv6.isValid(string) || ipaddr.IPv4.isValid(string)
}

ipaddr.parse = function (string: string) {
  if (ipaddr.IPv6.isValid(string)) {
    return ipaddr.IPv6.parse(string)
  } else if (ipaddr.IPv4.isValid(string)) {
    return ipaddr.IPv4.parse(string)
  } else {
    throw new Error('ipaddr: the address has neither IPv6 nor IPv4 format')
  }
}

ipaddr.parseCIDR = function (string: string) {
  try {
    return ipaddr.IPv6.parseCIDR(string)
  } catch {
    try {
      return ipaddr.IPv4.parseCIDR(string)
    } catch {
      throw new Error('ipaddr: the address has neither IPv6 nor IPv4 CIDR format')
    }
  }
}

ipaddr.fromByteArray = function (bytes: number[]) {
  const length = bytes.length
  if (length === 4) {
    return new ipaddr.IPv4(bytes)
  } else if (length === 16) {
    return new ipaddr.IPv6(bytes)
  } else {
    throw new Error('ipaddr: the binary input is neither an IPv6 nor IPv4 address')
  }
}

ipaddr.process = function (this: IPAddr, string: string) {
  const addr = this.parse(string)
  if (addr.kind() === 'ipv6' && (addr as IPv6).isIPv4MappedAddress()) {
    return (addr as IPv6).toIPv4Address()
  } else {
    return addr
  }
}
