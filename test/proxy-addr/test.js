'use strict'

// proxy-addr 2.0.8's own tests (test/test.js), from abedmurrar/proxy-addr's
// test/test.js, run with Vitest on lib/proxy-addr; strictDeepEqual is
// assert.deepStrictEqual alone.

const assert = require('node:assert')
const proxyaddr = require('../../lib/proxy-addr')

describe('proxyaddr(req, trust)', () => {
  describe('arguments', () => {
    describe('req', () => {
      it('should be required', () => {
        assert.throws(proxyaddr, /req.*required/)
      })
    })

    describe('trust', () => {
      it('should be required', () => {
        let req = createReq('127.0.0.1')
        assert.throws(proxyaddr.bind(null, req), /trust.*required/)
      })

      it('should accept a function', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, all))
      })

      it('should accept an array', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, []))
      })

      it('should accept a string', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, '127.0.0.1'))
      })

      it('should reject a number', () => {
        let req = createReq('127.0.0.1')
        assert.throws(proxyaddr.bind(null, req, 42), /unsupported trust argument/)
      })

      it('should accept IPv4', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, '127.0.0.1'))
      })

      it('should accept IPv6', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, '::1'))
      })

      it('should accept IPv4-style IPv6', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, '::ffff:127.0.0.1'))
      })

      it('should accept pre-defined names', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, 'loopback'))
      })

      it('should accept pre-defined names in array', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, ['loopback', '10.0.0.1']))
      })

      it('should not alter input array', () => {
        let arr = ['loopback', '10.0.0.1']
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.bind(null, req, arr))
        strictDeepEqual(arr, ['loopback', '10.0.0.1'])
      })

      it('should reject non-IP', () => {
        let req = createReq('127.0.0.1')
        assert.throws(proxyaddr.bind(null, req, 'blargh'), /invalid IP address/)
        assert.throws(proxyaddr.bind(null, req, '10.0.300.1'), /invalid IP address/)
        assert.throws(proxyaddr.bind(null, req, '::ffff:30.168.1.9000'), /invalid IP address/)
        assert.throws(proxyaddr.bind(null, req, '-1'), /invalid IP address/)
      })

      it('should reject bad CIDR', () => {
        let req = createReq('127.0.0.1')
        assert.throws(proxyaddr.bind(null, req, '10.0.0.1/internet'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, '10.0.0.1/6000'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, '::1/6000'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, '::ffff:a00:2/136'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, '::ffff:a00:2/-1'), /invalid range on address/)
      })

      it('should reject bad netmask', () => {
        let req = createReq('127.0.0.1')
        assert.throws(proxyaddr.bind(null, req, '10.0.0.1/255.0.255.0'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, '10.0.0.1/ffc0::'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, 'fe80::/ffc0::'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, 'fe80::/255.255.255.0'), /invalid range on address/)
        assert.throws(proxyaddr.bind(null, req, '::ffff:a00:2/255.255.255.0'), /invalid range on address/)
      })

      it('should be invoked as trust(addr, i)', () => {
        let log = []
        let req = createReq('127.0.0.1', {
          'x-forwarded-for': '192.168.0.1, 10.0.0.1'
        })

        proxyaddr(req, function (addr, i) {
          return log.push(Array.prototype.slice.call(arguments))
        })

        strictDeepEqual(log, [
          ['127.0.0.1', 0],
          ['10.0.0.1', 1]
        ])
      })
    })
  })

  describe('with all trusted', () => {
    it('should return socket address with no headers', () => {
      let req = createReq('127.0.0.1')
      assert.strictEqual(proxyaddr(req, all), '127.0.0.1')
    })

    it('should return header value', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1'
      })
      assert.strictEqual(proxyaddr(req, all), '10.0.0.1')
    })

    it('should return furthest header value', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, all), '10.0.0.1')
    })
  })

  describe('with none trusted', () => {
    it('should return socket address with no headers', () => {
      let req = createReq('127.0.0.1')
      assert.strictEqual(proxyaddr(req, none), '127.0.0.1')
    })

    it('should return socket address with headers', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, none), '127.0.0.1')
    })
  })

  describe('with some trusted', () => {
    it('should return socket address with no headers', () => {
      let req = createReq('127.0.0.1')
      assert.strictEqual(proxyaddr(req, trust10x), '127.0.0.1')
    })

    it('should return socket address when not trusted', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, trust10x), '127.0.0.1')
    })

    it('should return header when socket trusted', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1'
      })
      assert.strictEqual(proxyaddr(req, trust10x), '192.168.0.1')
    })

    it('should return first untrusted after trusted', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, trust10x), '192.168.0.1')
    })

    it('should not skip untrusted', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '10.0.0.3, 192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, trust10x), '192.168.0.1')
    })
  })

  describe('when given array', () => {
    it('should accept literal IP addresses', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, ['10.0.0.1', '10.0.0.2']), '192.168.0.1')
    })

    it('should not trust non-IP addresses', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2, localhost'
      })
      assert.strictEqual(proxyaddr(req, ['10.0.0.1', '10.0.0.2']), 'localhost')
    })

    it('should return socket address if none match', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, ['127.0.0.1', '192.168.0.100']), '10.0.0.1')
    })

    describe('when array empty', () => {
      it('should return socket address ', () => {
        let req = createReq('127.0.0.1')
        assert.strictEqual(proxyaddr(req, []), '127.0.0.1')
      })

      it('should return socket address with headers', () => {
        let req = createReq('127.0.0.1', {
          'x-forwarded-for': '10.0.0.1, 10.0.0.2'
        })
        assert.strictEqual(proxyaddr(req, []), '127.0.0.1')
      })
    })
  })

  describe('when given IPv4 addresses', () => {
    it('should accept literal IP addresses', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, ['10.0.0.1', '10.0.0.2']), '192.168.0.1')
    })

    it('should accept CIDR notation', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.200'
      })
      assert.strictEqual(proxyaddr(req, '10.0.0.2/26'), '10.0.0.200')
    })

    it('should accept netmask notation', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.200'
      })
      assert.strictEqual(proxyaddr(req, '10.0.0.2/255.255.255.192'), '10.0.0.200')
    })
  })

  describe('when given IPv6 addresses', () => {
    it('should accept literal IP addresses', () => {
      let req = createReq('fe80::1', {
        'x-forwarded-for': '2002:c000:203::1, fe80::2'
      })
      assert.strictEqual(proxyaddr(req, ['fe80::1', 'fe80::2']), '2002:c000:203::1')
    })

    it('should accept CIDR notation', () => {
      let req = createReq('fe80::1', {
        'x-forwarded-for': '2002:c000:203::1, fe80::ff00'
      })
      assert.strictEqual(proxyaddr(req, 'fe80::/125'), 'fe80::ff00')
    })
  })

  describe('when IP versions mixed', () => {
    it('should match respective versions', () => {
      let req = createReq('::1', {
        'x-forwarded-for': '2002:c000:203::1'
      })
      assert.strictEqual(proxyaddr(req, ['127.0.0.1', '::1']), '2002:c000:203::1')
    })

    it('should not match IPv4 to IPv6', () => {
      let req = createReq('::1', {
        'x-forwarded-for': '2002:c000:203::1'
      })
      assert.strictEqual(proxyaddr(req, '127.0.0.1'), '::1')
    })
  })

  describe('when IPv4-mapped IPv6 addresses', () => {
    it('should match IPv4 trust to IPv6 request', () => {
      let req = createReq('::ffff:a00:1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, ['10.0.0.1', '10.0.0.2']), '192.168.0.1')
    })

    it('should match IPv4 netmask trust to IPv6 request', () => {
      let req = createReq('::ffff:a00:1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, ['10.0.0.1/16']), '192.168.0.1')
    })

    it('should match IPv6 trust to IPv4 request', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.2'
      })
      assert.strictEqual(proxyaddr(req, ['::ffff:a00:1', '::ffff:a00:2']), '192.168.0.1')
    })

    it('should match CIDR notation for IPv4-mapped address', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.200'
      })
      assert.strictEqual(proxyaddr(req, '::ffff:a00:2/122'), '10.0.0.200')
    })

    it('should match CIDR notation for IPv4-mapped address mixed with IPv6 CIDR', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.200'
      })
      assert.strictEqual(proxyaddr(req, ['::ffff:a00:2/122', 'fe80::/125']), '10.0.0.200')
    })

    it('should match CIDR notation for IPv4-mapped address mixed with IPv4 addresses', () => {
      let req = createReq('10.0.0.1', {
        'x-forwarded-for': '192.168.0.1, 10.0.0.200'
      })
      assert.strictEqual(proxyaddr(req, ['::ffff:a00:2/122', '127.0.0.1']), '10.0.0.200')
    })
  })

  describe('when given pre-defined names', () => {
    it('should accept single pre-defined name', () => {
      let req = createReq('fe80::1', {
        'x-forwarded-for': '2002:c000:203::1, fe80::2'
      })
      assert.strictEqual(proxyaddr(req, 'linklocal'), '2002:c000:203::1')
    })

    it('should accept multiple pre-defined names', () => {
      let req = createReq('::1', {
        'x-forwarded-for': '2002:c000:203::1, fe80::2'
      })
      assert.strictEqual(proxyaddr(req, ['loopback', 'linklocal']), '2002:c000:203::1')
    })
  })

  describe('when header contains non-ip addresses', () => {
    it('should stop at first non-ip after trusted', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': 'myrouter, 127.0.0.1, proxy'
      })
      assert.strictEqual(proxyaddr(req, '127.0.0.1'), 'proxy')
    })

    it('should stop at first malformed ip after trusted', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': 'myrouter, 127.0.0.1, ::8:8:8:8:8:8:8:8:8'
      })
      assert.strictEqual(proxyaddr(req, '127.0.0.1'), '::8:8:8:8:8:8:8:8:8')
    })

    it('should provide all values to function', () => {
      let log = []
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': 'myrouter, 127.0.0.1, proxy'
      })

      proxyaddr(req, function (addr, i) {
        return log.push(Array.prototype.slice.call(arguments))
      })

      strictDeepEqual(log, [
        ['127.0.0.1', 0],
        ['proxy', 1],
        ['127.0.0.1', 2]
      ])
    })
  })

  describe('when socket address undefined', () => {
    it('should return undefined as address', () => {
      let req = createReq(undefined)
      assert.strictEqual(proxyaddr(req, '127.0.0.1'), undefined)
    })

    it('should return undefined even with trusted headers', () => {
      let req = createReq(undefined, {
        'x-forwarded-for': '127.0.0.1, 10.0.0.1'
      })
      assert.strictEqual(proxyaddr(req, '127.0.0.1'), undefined)
    })
  })
})

describe('proxyaddr.all(req, [trust])', () => {
  describe('arguments', () => {
    describe('req', () => {
      it('should be required', () => {
        assert.throws(proxyaddr.all, /req.*required/)
      })
    })

    describe('trust', () => {
      it('should be optional', () => {
        let req = createReq('127.0.0.1')
        assert.doesNotThrow(proxyaddr.all.bind(null, req))
      })
    })
  })

  describe('with no headers', () => {
    it('should return socket address', () => {
      let req = createReq('127.0.0.1')
      strictDeepEqual(proxyaddr.all(req), ['127.0.0.1'])
    })
  })

  describe('with x-forwarded-for header', () => {
    it('should include x-forwarded-for', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1'
      })
      strictDeepEqual(proxyaddr.all(req), ['127.0.0.1', '10.0.0.1'])
    })

    it('should include x-forwarded-for in correct order', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2'
      })
      strictDeepEqual(proxyaddr.all(req), ['127.0.0.1', '10.0.0.2', '10.0.0.1'])
    })
  })

  describe('with trust argument', () => {
    it('should stop at first untrusted', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2'
      })
      strictDeepEqual(proxyaddr.all(req, '127.0.0.1'), ['127.0.0.1', '10.0.0.2'])
    })

    it('should be only socket address for no trust', () => {
      let req = createReq('127.0.0.1', {
        'x-forwarded-for': '10.0.0.1, 10.0.0.2'
      })
      strictDeepEqual(proxyaddr.all(req, []), ['127.0.0.1'])
    })
  })
})

describe('proxyaddr.compile(trust)', () => {
  describe('arguments', () => {
    describe('trust', () => {
      it('should be required', () => {
        assert.throws(proxyaddr.compile, /argument.*required/)
      })

      it('should accept an array', () => {
        assert.strictEqual(typeof proxyaddr.compile([]), 'function')
      })

      it('should accept a string', () => {
        assert.strictEqual(typeof proxyaddr.compile('127.0.0.1'), 'function')
      })

      it('should reject a number', () => {
        assert.throws(proxyaddr.compile.bind(null, 42), /unsupported trust argument/)
      })

      it('should accept IPv4', () => {
        assert.strictEqual(typeof proxyaddr.compile('127.0.0.1'), 'function')
      })

      it('should accept IPv6', () => {
        assert.strictEqual(typeof proxyaddr.compile('::1'), 'function')
      })

      it('should accept IPv4-style IPv6', () => {
        assert.strictEqual(typeof proxyaddr.compile('::ffff:127.0.0.1'), 'function')
      })

      it('should accept pre-defined names', () => {
        assert.strictEqual(typeof proxyaddr.compile('loopback'), 'function')
      })

      it('should accept pre-defined names in array', () => {
        assert.strictEqual(typeof proxyaddr.compile(['loopback', '10.0.0.1']), 'function')
      })

      it('should reject non-IP', () => {
        assert.throws(proxyaddr.compile.bind(null, 'blargh'), /invalid IP address/)
        assert.throws(proxyaddr.compile.bind(null, '-1'), /invalid IP address/)
      })

      it('should reject bad CIDR', () => {
        assert.throws(proxyaddr.compile.bind(null, '10.0.0.1/6000'), /invalid range on address/)
        assert.throws(proxyaddr.compile.bind(null, '::1/6000'), /invalid range on address/)
        assert.throws(proxyaddr.compile.bind(null, '::ffff:a00:2/136'), /invalid range on address/)
        assert.throws(proxyaddr.compile.bind(null, '::ffff:a00:2/-46'), /invalid range on address/)
      })

      it('should not alter input array', () => {
        let arr = ['loopback', '10.0.0.1']
        assert.strictEqual(typeof proxyaddr.compile(arr), 'function')
        strictDeepEqual(arr, ['loopback', '10.0.0.1'])
      })
    })
  })
})

describe('proxyaddr.compile(trust) IPv4-mapped IPv6 subnets', () => {
  // @see https://github.com/jshttp/proxy-addr/security/advisories/GHSA-jqcg-44mw-7w3h
  it('should not trust arbitrary IPv4 for a short-prefix mapped subnet', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/8'])
    assert.strictEqual(trust('8.8.8.8'), false)
    assert.strictEqual(trust('203.0.113.9'), false)
    assert.strictEqual(trust('0.0.0.0'), false)
    assert.strictEqual(trust('10.0.0.1'), false)
  })

  it('should trust the intended block when written as a /104 mapped subnet', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/104'])
    assert.strictEqual(trust('10.0.0.1'), true)
    assert.strictEqual(trust('8.8.8.8'), false)
  })

  it('should behave like the plain IPv4 subnet', () => {
    let trust = proxyaddr.compile(['10.0.0.0/8'])
    assert.strictEqual(trust('10.0.0.1'), true)
    assert.strictEqual(trust('8.8.8.8'), false)
  })

  it('should treat a /96 mapped subnet as all IPv4', () => {
    let trust = proxyaddr.compile(['::ffff:0.0.0.0/96'])
    assert.strictEqual(trust('10.0.0.1'), true)
    assert.strictEqual(trust('8.8.8.8'), true)
  })

  it('should reject a mapped subnet whose prefix is below 96', () => {
    let trust = proxyaddr.compile(['::ffff:0.0.0.0/95'])
    assert.strictEqual(trust('8.8.8.8'), false)
  })

  it('should honor a /97 mapped subnet as a proper subset of IPv4', () => {
    let trust = proxyaddr.compile(['::ffff:0.0.0.0/97'])
    assert.strictEqual(trust('8.8.8.8'), true)
    assert.strictEqual(trust('120.0.0.1'), true)
    assert.strictEqual(trust('200.0.0.1'), false)
  })

  it('should not trust IPv4 for an IPv6 subnet with zero leading bits', () => {
    let trust = proxyaddr.compile(['::/1'])
    assert.strictEqual(trust('8.8.8.8'), false)
    assert.strictEqual(trust('::ffff:8.8.8.8'), false)
    assert.strictEqual(trust('::ffff:10.0.0.1'), false)
  })

  it('should leave ordinary IPv6 subnets unaffected', () => {
    let trust = proxyaddr.compile(['fc00::/7'])
    assert.strictEqual(trust('8.8.8.8'), false)
    assert.strictEqual(trust('fc00::1'), true)
  })

  it('should leave the built-in uniquelocal name unaffected', () => {
    let trust = proxyaddr.compile('uniquelocal')
    assert.strictEqual(trust('10.0.0.1'), true)
    assert.strictEqual(trust('8.8.8.8'), false)
  })

  it('should neutralize a short-prefix mapped subnet in a multi-subnet list', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/8', '10.0.0.0/8'])
    assert.strictEqual(trust('10.0.0.1'), true)
    assert.strictEqual(trust('8.8.8.8'), false)
  })

  it('should not believe X-Forwarded-For from an untrusted socket peer', () => {
    let req = createReq('127.0.0.1', {
      'x-forwarded-for': '9.9.9.9'
    })
    assert.strictEqual(proxyaddr(req, ['::ffff:10.0.0.0/8']), '127.0.0.1')
  })

  it('should not trust an IPv4-mapped candidate for a short-prefix mapped subnet', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/8'])
    assert.strictEqual(trust('::ffff:8.8.8.8'), false)
    assert.strictEqual(trust('::ffff:1.2.3.4'), false)
    assert.strictEqual(trust('::ffff:10.0.0.1'), false)
  })

  it('should trust an IPv4-mapped candidate for a /104 mapped subnet', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/104'])
    assert.strictEqual(trust('::ffff:10.0.0.1'), true)
    assert.strictEqual(trust('::ffff:8.8.8.8'), false)
  })

  it('should match a mapped candidate identically to its IPv4 form', () => {
    let trust = proxyaddr.compile(['10.0.0.0/8'])
    assert.strictEqual(trust('::ffff:10.0.0.1'), true)
    assert.strictEqual(trust('::ffff:8.8.8.8'), false)
  })

  it('should not believe X-Forwarded-For from an untrusted IPv4-mapped socket peer', () => {
    let req = createReq('::ffff:8.8.8.8', {
      'x-forwarded-for': '9.9.9.9'
    })
    assert.strictEqual(proxyaddr(req, ['::ffff:10.0.0.0/8']), '::ffff:8.8.8.8')
  })

  it('should not trust native IPv6 for a short-prefix mapped subnet', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/8'])
    assert.strictEqual(trust('::1'), false)
    assert.strictEqual(trust('::abcd'), false)
    let trust95 = proxyaddr.compile(['::ffff:0.0.0.0/95'])
    assert.strictEqual(trust95('::fffe:0:0'), false)
  })

  it('should not trust native IPv6 for a valid mapped subnet', () => {
    let trust = proxyaddr.compile(['::ffff:10.0.0.0/104'])
    assert.strictEqual(trust('::1'), false)
    assert.strictEqual(trust('10.0.0.1'), true)
  })

  it('should still trust native IPv6 within an ordinary IPv6 subnet', () => {
    let trust = proxyaddr.compile(['2001:db8::/32'])
    assert.strictEqual(trust('2001:db8::1'), true)
    assert.strictEqual(trust('::1'), false)
  })
})

function createReq(socketAddr, headers) {
  return {
    connection: {
      remoteAddress: socketAddr
    },
    headers: headers || {}
  }
}

function strictDeepEqual(actual, expected, message) {
  assert.deepStrictEqual(actual, expected, message)
}

function all() {
  return true
}
function none() {
  return false
}
function trust10x(addr) {
  return /^10\./.test(addr)
}
