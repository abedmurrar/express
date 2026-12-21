/*!
 * proxy-addr
 * Copyright(c) 2014-2016 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { IncomingMessage } from 'node:http'

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = proxyaddr` alone, which tsc puts
 * at the end of index.js, with no `__esModule` marker, as in 2.0.8. Node's
 * `import` takes the names it lists from the `module.exports.all =` and
 * `module.exports.compile =` lines below, as in 2.0.8. At run time they
 * write to the first exports object; `proxyaddr.all` and
 * `proxyaddr.compile` put the same functions, in the same order, on the
 * function that replaces it. test/property.js checks both.
 * @public
 */

module.exports.all = alladdrs
module.exports.compile = compile
proxyaddr.all = alladdrs
proxyaddr.compile = compile
export = proxyaddr

declare namespace proxyaddr {
  export type Address = 'loopback' | 'linklocal' | 'uniquelocal' | string
}

/**
 * Module dependencies.
 * @private
 */

import forwarded = require('../forwarded')
import ipaddr = require('../ipaddr')

/**
 * What proxy-addr calls on a parsed address. On an IPv4 address,
 * isIPv4MappedAddress() and toIPv4Address() don't exist; 2.0.8 calls them only
 * on IPv6 ones.
 * @private
 */

interface IP {
  kind(): string
  isIPv4MappedAddress(): boolean
  toIPv4Address(): IP
  toIPv4MappedAddress(): IP
  match(other: IP, bits: number): boolean
  prefixLengthFromSubnetMask(): number | null
}

type Trust = (addr: string, i: number) => boolean
type Subnet = [IP, number]

/**
 * Variables.
 *
 * `isip` and `parseip` are ipaddr.js's functions when this module loads, as
 * in 2.0.8.
 * @private
 */

const DIGIT_REGEXP = /^[0-9]+$/
const isip: (addr: string) => boolean = ipaddr.isValid
const parseip = ipaddr.parse as unknown as (addr: string) => IP

/**
 * Pre-defined IP ranges.
 * @private
 */

const IP_RANGES: Record<string, string[]> = {
  linklocal: ['169.254.0.0/16', 'fe80::/10'],
  loopback: ['127.0.0.1/8', '::1/128'],
  uniquelocal: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7']
}

/**
 * Get all addresses in the request, optionally stopping
 * at the first untrusted.
 *
 * @param {Object} request
 * @param {Function|Array|String} [trust]
 * @public
 */

function alladdrs(req: IncomingMessage, trust?: proxyaddr.Address | proxyaddr.Address[] | Trust): string[] {
  // get addresses
  const addrs = forwarded(req)

  if (!trust) {
    // Return all addresses
    return addrs
  }

  if (typeof trust !== 'function') {
    trust = compile(trust)
  }

  for (let i = 0; i < addrs.length - 1; i++) {
    if (trust(addrs[i] as string, i)) continue

    addrs.length = i + 1
  }

  return addrs
}

/**
 * Compile argument into trust function.
 *
 * @param {Array|String} val
 * @private
 */

function compile(val: proxyaddr.Address | proxyaddr.Address[]): Trust {
  if (!val) {
    throw new TypeError('argument is required')
  }

  let trust: unknown[]

  if (typeof val === 'string') {
    trust = [val]
  } else if (Array.isArray(val)) {
    trust = val.slice()
  } else {
    throw new TypeError('unsupported trust argument')
  }

  for (let i = 0; i < trust.length; i++) {
    const name = trust[i]

    // any entry, not only strings, as in 2.0.8
    if (!Object.prototype.hasOwnProperty.call(IP_RANGES, name as PropertyKey)) {
      continue
    }

    // Splice in pre-defined range
    const range = IP_RANGES[name as string] as string[]
    ;(trust.splice as (...args: unknown[]) => unknown[]).apply(trust, ([i, 1] as unknown[]).concat(range))
    i += range.length - 1
  }

  return compileTrust(compileRangeSubnets(trust as string[]))
}

/**
 * Compile `arr` elements into range subnets.
 *
 * @param {Array} arr
 * @private
 */

function compileRangeSubnets(arr: string[]): Subnet[] {
  const rangeSubnets = new Array<Subnet>(arr.length)

  for (let i = 0; i < arr.length; i++) {
    rangeSubnets[i] = parseipNotation(arr[i] as string)
  }

  return rangeSubnets
}

/**
 * Compile range subnet array into trust function.
 *
 * @param {Array} rangeSubnets
 * @private
 */

function compileTrust(rangeSubnets: Subnet[]): Trust {
  // Return optimized function based on length
  const len = rangeSubnets.length
  return len === 0 ? trustNone : len === 1 ? trustSingle(rangeSubnets[0] as Subnet) : trustMulti(rangeSubnets)
}

/**
 * Parse IP notation string into range subnet.
 *
 * @param {String} note
 * @private
 */

function parseipNotation(note: string): Subnet {
  const pos = note.lastIndexOf('/')
  const str = pos !== -1 ? note.substring(0, pos) : note

  if (!isip(str)) {
    throw new TypeError('invalid IP address: ' + str)
  }

  let ip = parseip(str)

  if (pos === -1 && ip.kind() === 'ipv6' && ip.isIPv4MappedAddress()) {
    // Store as IPv4
    ip = ip.toIPv4Address()
  }

  const max = ip.kind() === 'ipv6' ? 128 : 32

  let range: string | number | null = pos !== -1 ? note.substring(pos + 1, note.length) : null

  if (range === null) {
    range = max
  } else if (DIGIT_REGEXP.test(range)) {
    range = parseInt(range, 10)
  } else if (ip.kind() === 'ipv4' && isip(range)) {
    range = parseNetmask(range)
  } else {
    range = null
  }

  // null <= 0 is true, so a range that isn't one throws here
  if ((range as number) <= 0 || (range as number) > max) {
    throw new TypeError('invalid range on address: ' + note)
  }

  return [ip, range as number]
}

/**
 * Parse netmask string into CIDR range.
 *
 * @param {String} netmask
 * @private
 */

function parseNetmask(netmask: string): number | null {
  const ip = parseip(netmask)
  const kind = ip.kind()

  return kind === 'ipv4' ? ip.prefixLengthFromSubnetMask() : null
}

/**
 * Determine address of proxied request.
 *
 * @param {Object} request
 * @param {Function|Array|String} trust
 * @public
 */

function proxyaddr(req: IncomingMessage, trust: proxyaddr.Address | proxyaddr.Address[] | Trust): string {
  if (!req) {
    throw new TypeError('req argument is required')
  }

  if (!trust) {
    throw new TypeError('trust argument is required')
  }

  const addrs = alladdrs(req, trust)
  const addr = addrs[addrs.length - 1] as string

  return addr
}

/**
 * Static trust function to trust nothing.
 *
 * @private
 */

function trustNone(): boolean {
  return false
}

/**
 * Compile trust function for multiple subnets.
 *
 * @param {Array} subnets
 * @private
 */

function trustMulti(subnets: Subnet[]): Trust {
  return function trust(addr: string) {
    if (!isip(addr)) return false

    let ip = parseip(addr)

    if (ip.kind() === 'ipv6' && ip.isIPv4MappedAddress()) {
      // Canonicalize IPv4-mapped candidates to IPv4 so a mapped address
      // cannot bypass the cross-family guard via the same-family path
      ip = ip.toIPv4Address()
    }

    let ipconv: IP | undefined
    const kind = ip.kind()

    for (let i = 0; i < subnets.length; i++) {
      const subnet = subnets[i] as Subnet
      const subnetip = subnet[0]
      const subnetkind = subnetip.kind()
      const subnetrange = subnet[1]
      let trusted = ip

      if (kind !== subnetkind) {
        if (subnetkind === 'ipv4' && !ip.isIPv4MappedAddress()) {
          // Incompatible IP addresses
          continue
        }

        if (subnetkind !== 'ipv4' && !(subnetrange >= 96 && subnetip.isIPv4MappedAddress())) {
          // IPv6 subnet only spans IPv4 when it is a mapped subnet whose
          // prefix covers the ::ffff: marker; otherwise it must not match IPv4
          continue
        }

        if (!ipconv) {
          // Convert IP to match subnet IP kind. The subnet is IPv6 here: an
          // IPv4 subnet only gets past the check above with a mapped IPv6
          // candidate, and those were made IPv4 at the top, so 2.0.8's
          // `subnetkind === 'ipv4' ? ip.toIPv4Address() :` can't run.
          ipconv = ip.toIPv4MappedAddress()
        }

        trusted = ipconv
      } else if (kind === 'ipv6' && subnetip.isIPv4MappedAddress()) {
        // A native IPv6 candidate cannot match an IPv4-mapped subnet
        continue
      }

      if (trusted.match(subnetip, subnetrange)) {
        return true
      }
    }

    return false
  }
}

/**
 * Compile trust function for single subnet.
 *
 * @param {Object} subnet
 * @private
 */

function trustSingle(subnet: Subnet): Trust {
  const subnetip = subnet[0]
  const subnetkind = subnetip.kind()
  const subnetisipv4 = subnetkind === 'ipv4'
  const subnetrange = subnet[1]

  return function trust(addr: string) {
    if (!isip(addr)) return false

    let ip = parseip(addr)

    if (ip.kind() === 'ipv6' && ip.isIPv4MappedAddress()) {
      // Canonicalize IPv4-mapped candidates to IPv4 so a mapped address
      // cannot bypass the cross-family guard via the same-family path
      ip = ip.toIPv4Address()
    }

    const kind = ip.kind()

    if (kind !== subnetkind) {
      if (subnetisipv4 && !ip.isIPv4MappedAddress()) {
        // Incompatible IP addresses
        return false
      }

      if (!subnetisipv4 && !(subnetrange >= 96 && subnetip.isIPv4MappedAddress())) {
        // IPv6 subnet only spans IPv4 when it is a mapped subnet whose
        // prefix covers the ::ffff: marker; otherwise it must not match IPv4
        return false
      }

      // Convert IP to match subnet IP kind. The subnet is IPv6 here, as in
      // trustMulti, so 2.0.8's `subnetisipv4 ? ip.toIPv4Address() :` can't
      // run.
      ip = ip.toIPv4MappedAddress()
    } else if (kind === 'ipv6' && subnetip.isIPv4MappedAddress()) {
      // A native IPv6 candidate cannot match an IPv4-mapped subnet
      return false
    }

    return ip.match(subnetip, subnetrange)
  }
}
