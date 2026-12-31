// Answers next to small models of what the standards ask for, without another Express
// to compare with, as in round-trips.ts: whom `trust proxy` believes, in which order a
// file's conditional headers count (RFC 9110, section 13.2.2), and what OPTIONS lists.
// Content negotiation and req.fresh have models in negotiation.ts and fresh.ts.

import assert from 'node:assert'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import fc from 'fast-check'
import express from '../../'
import { check, listen, PROPERTY, timeout } from './support'

const ipv4 = fc
  .tuple(fc.constantFrom(10, 192, 127, 8), fc.constantFrom(0, 168, 1), fc.nat(3), fc.nat(255))
  .map((parts) => parts.join('.'))
const ipv6 = fc
  .tuple(fc.constantFrom('fc00', 'fe80', '2001:db8'), fc.nat(0xffff))
  .map(([start, end]) => start + '::' + end.toString(16))
const address = fc.oneof(
  ipv4,
  ipv6,
  ipv4.map((ip) => '::ffff:' + ip),
  fc.constant('::1')
)

const NAMED = {
  loopback: ['127.0.0.0/8', '::1/128'],
  linklocal: ['169.254.0.0/16', 'fe80::/10'],
  uniquelocal: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7']
}
const trustRule = fc.oneof(
  ipv4,
  ipv6,
  fc.tuple(ipv4, fc.integer({ min: 1, max: 32 })).map((range) => range.join('/')),
  // often a range so wide that the IPv4 addresses, ::ffff:0:0/96, would be in it
  fc.tuple(ipv6, fc.oneof(fc.constantFrom(1, 2), fc.integer({ min: 1, max: 128 }))).map((range) => range.join('/')),
  fc.tuple(ipv4, fc.integer({ min: 97, max: 128 })).map(([ip, bits]) => '::ffff:' + ip + '/' + bits),
  fc.constantFrom(...Object.keys(NAMED))
)

const unmapped = (ip: string) => ip.replace(/^::ffff:(?=\d+\.)/, '')
const family = (ip: string) => (net.isIPv4(ip) ? 'ipv4' : 'ipv6')

// The model is Node's own BlockList, one per family: a range of IPv6 addresses never
// trusts an IPv4 address, not even one written as ::ffff:10.0.0.1 (proxy-addr 2.0.8).
// Only a range that is itself written that way, such as ::ffff:10.0.0.0/104, does
function trustedBy(rules: string[]) {
  const lists = { ipv4: new net.BlockList(), ipv6: new net.BlockList() }
  for (const rule of rules.flatMap((name) => NAMED[name] ?? [name])) {
    const [start, bits] = rule.split('/')
    const ip = unmapped(start)
    if (bits) lists[family(ip)].addSubnet(ip, ip === start ? Number(bits) : Number(bits) - 96, family(ip))
    else lists[family(ip)].addAddress(ip, family(ip))
  }
  return (ip: string) => lists[family(unmapped(ip))].check(unmapped(ip), family(unmapped(ip)))
}

describe('property: standards', function () {
  this.timeout(timeout(PROPERTY.numRuns, 20))

  let client
  let dir: string
  let router

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'express-standards-'))
    const app = express()
    app.use('/files', express.static(dir))
    app.use((req, res, next) => router(req, res, next))
    client = await listen(app)
  })

  after(async () => {
    await client.close()
    fs.rmSync(dir, { recursive: true })
  })

  it('trust proxy: the client is the last address that no rule trusts', () =>
    check(
      fc.property(
        fc.array(trustRule, { minLength: 1, maxLength: 4 }),
        fc.array(address, { maxLength: 5 }),
        address,
        (rules, forwarded, peer) => {
          const app = express()
          app.set('trust proxy', rules)
          const headers = { host: 'direct', 'x-forwarded-host': 'forwarded', 'x-forwarded-proto': 'https' }
          if (forwarded.length > 0) headers['x-forwarded-for'] = forwarded.join(', ')
          const socket = { remoteAddress: peer }
          const req = Object.assign(Object.create(app.request), { app, headers, socket, connection: socket })

          const trusted = trustedBy(rules)
          const nearestFirst = [...forwarded, peer].reverse()
          const client = nearestFirst.findIndex((ip) => !trusted(ip))
          const seen = client === -1 ? nearestFirst : nearestFirst.slice(0, client + 1)
          assert.deepStrictEqual(
            { ip: req.ip, ips: req.ips, protocol: req.protocol, hostname: req.hostname },
            {
              ip: seen.at(-1),
              ips: seen.slice(1).reverse(),
              protocol: trusted(peer) ? 'https' : 'http',
              hostname: trusted(peer) ? 'forwarded' : 'direct'
            }
          )
        }
      )
    ))

  it("a file's conditional headers count in the order of RFC 9110", async () => {
    const modified = Date.UTC(2026, 5, 1, 12)
    const file = path.join(dir, 'file.txt')
    fs.writeFileSync(file, 'x'.repeat(100))
    fs.utimesSync(file, modified / 1000, modified / 1000)
    const { etag } = (await client.request({ path: '/files/file.txt' })).headers
    const date = (offset: number) => new Date(modified + offset).toUTCString()

    const tag = fc.option(fc.constantFrom(etag, '"other"', '*'), { nil: undefined })
    const offset = fc.option(fc.constantFrom(-1000, 0, 1000), { nil: undefined })
    await check(
      fc.asyncProperty(
        fc.constantFrom('GET', 'HEAD'),
        fc.record({ ifMatch: tag, ifNoneMatch: tag, ifModifiedSince: offset, ifUnmodifiedSince: offset }),
        fc.boolean(),
        fc.option(fc.constantFrom(etag, '"other"', date(0), date(-1000)), { nil: undefined }),
        async (method, given, range, ifRange) => {
          const headers = {}
          if (given.ifMatch) headers['If-Match'] = given.ifMatch
          if (given.ifNoneMatch) headers['If-None-Match'] = given.ifNoneMatch
          if (given.ifModifiedSince !== undefined) headers['If-Modified-Since'] = date(given.ifModifiedSince)
          if (given.ifUnmodifiedSince !== undefined) headers['If-Unmodified-Since'] = date(given.ifUnmodifiedSince)
          if (range) headers['Range'] = 'bytes=0-9'
          if (ifRange) headers['If-Range'] = ifRange

          // As Express 5.3.0, and unlike the RFC: a weak tag counts in If-Match and
          // If-Range, and HEAD takes a range
          let expected = range && (!ifRange || ifRange === etag || ifRange === date(0)) ? 206 : 200
          if (given.ifNoneMatch ? given.ifNoneMatch !== '"other"' : given.ifModifiedSince >= 0) expected = 304
          if (given.ifMatch ? given.ifMatch === '"other"' : given.ifUnmodifiedSince < 0) expected = 412

          const res = await client.request({ path: '/files/file.txt', method, headers })
          assert.strictEqual(res.status, expected)
        }
      )
    )
  })

  it('OPTIONS lists the methods of every route that matches', () =>
    check(
      fc.asyncProperty(
        fc.array(
          fc.record({
            path: fc.constantFrom('/a', '/b', '/:name', '/*all'),
            methods: fc.uniqueArray(fc.constantFrom('get', 'post', 'put', 'delete', 'patch', 'head'), { minLength: 1 })
          }),
          { maxLength: 5 }
        ),
        async (routes) => {
          router = express.Router()
          const allowed = new Set<string>()
          for (const { path, methods } of routes) {
            for (const method of methods) {
              router[method](path, (_req, res) => res.end())
              if (path === '/b') continue
              allowed.add(method.toUpperCase())
              if (method === 'get') allowed.add('HEAD')
            }
          }
          const res = await client.request({ path: '/a', method: 'OPTIONS' })
          const listed = (res.headers.allow ?? '').split(/, ?/).filter(Boolean)
          assert.deepStrictEqual([res.status, listed.sort()], [allowed.size > 0 ? 200 : 404, [...allowed].sort()])
        }
      )
    ))
})
