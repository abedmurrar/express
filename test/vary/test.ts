// vary 1.1.2's test suite, from abedmurrar/vary's test/test.js, run with
// Vitest on lib/vary. 1.1.2 ran vary() in an http server
// and read the response with supertest; here it runs on a ServerResponse
// made without a server or a socket, which has the same getHeader() and
// setHeader(), and the header is read back with getHeader(). An error the
// server sent as a 500 is an error vary() throws.

import assert from 'node:assert'
import http from 'node:http'
import vary from '../../lib/vary'

describe('vary(res, field)', function () {
  describe('arguments', function () {
    describe('res', function () {
      it('should be required', function () {
        assert.throws(vary.bind(), /res.*required/)
      })

      it('should not allow non-res-like objects', function () {
        assert.throws(vary.bind(null, {}), /res.*required/)
      })
    })

    describe('field', function () {
      it('should be required', function () {
        assert.throws(callVary(), /field.*required/)
      })

      it('should accept string', function () {
        assert.doesNotThrow(callVary('foo'))
      })

      it('should accept array of string', function () {
        assert.doesNotThrow(callVary(['foo', 'bar']))
      })

      it('should accept string that is Vary header', function () {
        assert.doesNotThrow(callVary('foo, bar'))
      })

      it('should not allow separator ":"', function () {
        assert.throws(callVary('invalid:header'), /field.*contains.*invalid/)
      })

      it('should not allow separator " "', function () {
        assert.throws(callVary('invalid header'), /field.*contains.*invalid/)
      })
    })
  })

  describe('when no Vary', function () {
    it('should set value', function () {
      assert.strictEqual(callVary('Origin')().getHeader('Vary'), 'Origin')
    })

    it('should set value with multiple calls', function () {
      assert.strictEqual(callVary(['Origin', 'User-Agent'])().getHeader('Vary'), 'Origin, User-Agent')
    })

    it('should preserve case', function () {
      assert.strictEqual(callVary(['ORIGIN', 'user-agent', 'AccepT'])().getHeader('Vary'), 'ORIGIN, user-agent, AccepT')
    })

    it('should not set Vary on empty array', function () {
      shouldNotHaveHeader(callVary([])(), 'Vary')
    })
  })

  describe('when existing Vary', function () {
    it('should set value', function () {
      assert.strictEqual(alterVary('Accept', 'Origin')().getHeader('Vary'), 'Accept, Origin')
    })

    it('should set value with multiple calls', function () {
      const res = createRes()
      res.setHeader('Vary', 'Accept')
      vary(res, 'Origin')
      vary(res, 'User-Agent')
      assert.strictEqual(res.getHeader('Vary'), 'Accept, Origin, User-Agent')
    })

    it('should not duplicate existing value', function () {
      assert.strictEqual(alterVary('Accept', 'Accept')().getHeader('Vary'), 'Accept')
    })

    it('should compare case-insensitive', function () {
      assert.strictEqual(alterVary('Accept', 'accEPT')().getHeader('Vary'), 'Accept')
    })

    it('should preserve case', function () {
      assert.strictEqual(alterVary('AccepT', ['accEPT', 'ORIGIN'])().getHeader('Vary'), 'AccepT, ORIGIN')
    })
  })

  describe('when existing Vary as array', function () {
    it('should set value', function () {
      assert.strictEqual(
        alterVary(['Accept', 'Accept-Encoding'], 'Origin')().getHeader('Vary'),
        'Accept, Accept-Encoding, Origin'
      )
    })

    it('should not duplicate existing value', function () {
      assert.strictEqual(
        alterVary(['Accept', 'Accept-Encoding'], ['accept', 'origin'])().getHeader('Vary'),
        'Accept, Accept-Encoding, origin'
      )
    })
  })

  describe('when Vary: *', function () {
    it('should set value', function () {
      assert.strictEqual(callVary('*')().getHeader('Vary'), '*')
    })

    it('should act as if all values alread set', function () {
      assert.strictEqual(alterVary('*', ['Origin', 'User-Agent'])().getHeader('Vary'), '*')
    })

    it('should erradicate existing values', function () {
      assert.strictEqual(alterVary('Accept, Accept-Encoding', '*')().getHeader('Vary'), '*')
    })

    it('should update bad existing header', function () {
      assert.strictEqual(alterVary('Accept, Accept-Encoding, *', 'Origin')().getHeader('Vary'), '*')
    })
  })

  describe('when field is string', function () {
    it('should set value', function () {
      assert.strictEqual(callVary('Accept')().getHeader('Vary'), 'Accept')
    })

    it('should set value when vary header', function () {
      assert.strictEqual(callVary('Accept, Accept-Encoding')().getHeader('Vary'), 'Accept, Accept-Encoding')
    })

    it('should acept LWS', function () {
      assert.strictEqual(callVary('  Accept     ,     Origin    ')().getHeader('Vary'), 'Accept, Origin')
    })

    it('should handle contained *', function () {
      assert.strictEqual(callVary('Accept,*')().getHeader('Vary'), '*')
    })
  })

  describe('when field is array', function () {
    it('should set value', function () {
      assert.strictEqual(callVary(['Accept', 'Accept-Language'])().getHeader('Vary'), 'Accept, Accept-Language')
    })

    it('should ignore double-entries', function () {
      assert.strictEqual(callVary(['Accept', 'Accept'])().getHeader('Vary'), 'Accept')
    })

    it('should be case-insensitive', function () {
      assert.strictEqual(callVary(['Accept', 'ACCEPT'])().getHeader('Vary'), 'Accept')
    })

    it('should handle contained *', function () {
      assert.strictEqual(callVary(['Origin', 'User-Agent', '*', 'Accept'])().getHeader('Vary'), '*')
    })

    it('should handle existing values', function () {
      assert.strictEqual(
        alterVary('Accept, Accept-Encoding', ['origin', 'accept', 'accept-charset'])().getHeader('Vary'),
        'Accept, Accept-Encoding, origin, accept-charset'
      )
    })
  })
})

describe('vary.append(header, field)', function () {
  describe('arguments', function () {
    describe('header', function () {
      it('should be required', function () {
        assert.throws(vary.append.bind(), /header.*required/)
      })

      it('should be a string', function () {
        assert.throws(vary.append.bind(null, 42), /header.*required/)
      })
    })

    describe('field', function () {
      it('should be required', function () {
        assert.throws(vary.append.bind(null, ''), /field.*required/)
      })

      it('should accept string', function () {
        assert.doesNotThrow(vary.append.bind(null, '', 'foo'))
      })

      it('should accept string that is Vary header', function () {
        assert.doesNotThrow(vary.append.bind(null, '', 'foo, bar'))
      })

      it('should accept array of string', function () {
        assert.doesNotThrow(vary.append.bind(null, '', ['foo', 'bar']))
      })

      it('should not allow separator ":"', function () {
        assert.throws(vary.append.bind(null, '', 'invalid:header'), /field.*contains.*invalid/)
      })

      it('should not allow separator " "', function () {
        assert.throws(vary.append.bind(null, '', 'invalid header'), /field.*contains.*invalid/)
      })

      it('should not allow non-token characters', function () {
        assert.throws(vary.append.bind(null, '', 'invalid\nheader'), /field.*contains.*invalid/)
        assert.throws(vary.append.bind(null, '', 'invalid\u0080header'), /field.*contains.*invalid/)
      })
    })
  })

  describe('when header empty', function () {
    it('should set value', function () {
      assert.equal(vary.append('', 'Origin'), 'Origin')
    })

    it('should set value with array', function () {
      assert.equal(vary.append('', ['Origin', 'User-Agent']), 'Origin, User-Agent')
    })

    it('should preserve case', function () {
      assert.equal(vary.append('', ['ORIGIN', 'user-agent', 'AccepT']), 'ORIGIN, user-agent, AccepT')
    })
  })

  describe('when header has values', function () {
    it('should set value', function () {
      assert.equal(vary.append('Accept', 'Origin'), 'Accept, Origin')
    })

    it('should set value with array', function () {
      assert.equal(vary.append('Accept', ['Origin', 'User-Agent']), 'Accept, Origin, User-Agent')
    })

    it('should not duplicate existing value', function () {
      assert.equal(vary.append('Accept', 'Accept'), 'Accept')
    })

    it('should compare case-insensitive', function () {
      assert.equal(vary.append('Accept', 'accEPT'), 'Accept')
    })

    it('should preserve case', function () {
      assert.equal(vary.append('Accept', 'AccepT'), 'Accept')
    })
  })

  describe('when *', function () {
    it('should set value', function () {
      assert.equal(vary.append('', '*'), '*')
    })

    it('should act as if all values already set', function () {
      assert.equal(vary.append('*', 'Origin'), '*')
    })

    it('should erradicate existing values', function () {
      assert.equal(vary.append('Accept, Accept-Encoding', '*'), '*')
    })

    it('should update bad existing header', function () {
      assert.equal(vary.append('Accept, Accept-Encoding, *', 'Origin'), '*')
    })
  })

  describe('when field is string', function () {
    it('should set value', function () {
      assert.equal(vary.append('', 'Accept'), 'Accept')
    })

    it('should set value when vary header', function () {
      assert.equal(vary.append('', 'Accept, Accept-Encoding'), 'Accept, Accept-Encoding')
    })

    it('should acept LWS', function () {
      assert.equal(vary.append('', '  Accept     ,     Origin    '), 'Accept, Origin')
    })

    it('should handle contained *', function () {
      assert.equal(vary.append('', 'Accept,*'), '*')
    })
  })

  describe('when field is array', function () {
    it('should set value', function () {
      assert.equal(vary.append('', ['Accept', 'Accept-Language']), 'Accept, Accept-Language')
    })

    it('should ignore double-entries', function () {
      assert.equal(vary.append('', ['Accept', 'Accept']), 'Accept')
    })

    it('should be case-insensitive', function () {
      assert.equal(vary.append('', ['Accept', 'ACCEPT']), 'Accept')
    })

    it('should handle contained *', function () {
      assert.equal(vary.append('', ['Origin', 'User-Agent', '*', 'Accept']), '*')
    })

    it('should handle existing values', function () {
      assert.equal(
        vary.append('Accept, Accept-Encoding', ['origin', 'accept', 'accept-charset']),
        'Accept, Accept-Encoding, origin, accept-charset'
      )
    })
  })
})

describe('vary(res, field) beyond the 1.1.2 suite', function () {
  it('should need both getHeader and setHeader, and not call either without the other', function () {
    for (const res of [null, undefined, 0, '', { getHeader: logged() }, { setHeader: logged() }] as any[]) {
      assert.throws(() => vary(res, 'Origin'), { name: 'TypeError', message: 'res argument is required' })
      if (res) assert.strictEqual((res.getHeader || res.setHeader).calls.length, 0)
    }
  })

  it('should call getHeader and setHeader as methods of res, with "Vary"', function () {
    const res = { getHeader: logged('Accept'), setHeader: logged() }
    vary(res, 'Origin')
    assert.deepStrictEqual(res.getHeader.calls, [{ self: res, args: ['Vary'] }])
    assert.deepStrictEqual(res.setHeader.calls, [{ self: res, args: ['Vary', 'Accept, Origin'] }])
  })

  it('should read the header before it checks the field', function () {
    const res = { getHeader: logged(), setHeader: logged() }
    assert.throws(() => vary(res, 'bad header'), /field.*contains.*invalid/)
    assert.strictEqual(res.getHeader.calls.length, 1)
    assert.strictEqual(res.setHeader.calls.length, 0)
  })

  it('should not call setHeader when the header stays empty', function () {
    for (const value of [undefined, '', null, 0, false]) {
      const res = { getHeader: logged(value), setHeader: logged() }
      vary(res, [])
      assert.strictEqual(res.setHeader.calls.length, 0)
    }
  })

  it('should set an unchanged header again', function () {
    const res = { getHeader: logged('Accept'), setHeader: logged() }
    vary(res, 'accept')
    assert.deepStrictEqual(res.setHeader.calls[0].args, ['Vary', 'Accept'])
  })

  it('should join an array header with ", ", and convert any other value with String()', function () {
    const cases = [
      [['Accept', 'Accept-Encoding'], 'Accept, Accept-Encoding, Origin'],
      [['Accept, *'], '*'],
      [[], 'Origin'],
      [42, '42, Origin'],
      [true, 'true, Origin'],
      [{ toString: () => 'Accept' }, 'Accept, Origin']
    ]
    for (const [value, expected] of cases) {
      const res = { getHeader: logged(value), setHeader: logged() }
      vary(res, 'Origin')
      assert.deepStrictEqual(res.setHeader.calls[0].args, ['Vary', expected])
    }
  })

  it('should throw what getHeader and setHeader throw', function () {
    const thrower = () => {
      throw new RangeError('nope')
    }
    assert.throws(() => vary({ getHeader: thrower, setHeader: logged() }, 'Origin'), RangeError)
    assert.throws(() => vary({ getHeader: logged(), setHeader: thrower }, 'Origin'), RangeError)
  })

  it('should throw a TypeError when getHeader is not a function', function () {
    assert.throws(() => vary({ getHeader: 1, setHeader: logged() }, 'Origin'), {
      name: 'TypeError',
      message: 'res.getHeader is not a function'
    })
  })
})

describe('vary.append(header, field) beyond the 1.1.2 suite', function () {
  it('should take any header string, even one that is not a valid Vary header', function () {
    assert.strictEqual(vary.append('a b', 'C'), 'a b, C')
    assert.strictEqual(vary.append(', ,', 'C'), ', ,, C')
    assert.strictEqual(vary.append('   ', 'C'), '   , C')
    assert.strictEqual(vary.append('A,,B', 'b'), 'A,,B')
  })

  it('should check every field before anything else, even for header *', function () {
    assert.throws(() => vary.append('*', 'a b'), /field.*contains.*invalid/)
    assert.strictEqual(vary.append('*', 'Origin'), '*')
  })

  it('should not take an empty field in a list', function () {
    for (const field of ['A,,B', 'A,', ',A', ' ', 'A B']) {
      assert.throws(() => vary.append('', field), /field.*contains.*invalid/)
    }
  })

  it('should take any truthy field that is not an array through String()', function () {
    assert.strictEqual(vary.append('', 5), '5')
    assert.strictEqual(vary.append('', true), 'true')
    assert.strictEqual(vary.append('', new String('Accept')), 'Accept')
    assert.strictEqual(vary.append('', { toString: () => 'A, B' }), 'A, B')
    assert.throws(() => vary.append('', Symbol('x')), /field.*contains.*invalid/)
    assert.throws(() => vary.append('', {}), /field.*contains.*invalid/)
  })

  it('should not take a falsy field', function () {
    for (const field of [undefined, null, '', 0, false, Number.NaN]) {
      assert.throws(() => vary.append('Accept', field), { name: 'TypeError', message: 'field argument is required' })
    }
  })

  it('should use the items of an array field as they are', function () {
    assert.throws(() => vary.append('', [5]), { name: 'TypeError', message: 'fields[i].toLowerCase is not a function' })
    assert.throws(() => vary.append('', [Symbol('x')]), TypeError)
    assert.throws(() => vary.append('', [undefined]), TypeError)
    assert.throws(() => vary.append('', ['A, B']), /field.*contains.*invalid/)
    // a String object is not '*', and becomes the result as it is
    assert.strictEqual(vary.append('', [new String('*')]).valueOf(), '*')
    assert.strictEqual(typeof vary.append('', [new String('A')]), 'object')
    assert.strictEqual(vary.append('B', [new String('A')]), 'B, A')
  })
})

function alterVary(header, field) {
  return function call() {
    const res = createRes()
    res.setHeader('Vary', header)
    vary(res, field)
    return res
  }
}

function callVary(field?) {
  return function call() {
    const res = createRes()
    vary(res, field)
    return res
  }
}

function createRes() {
  // @ts-expect-error no socket: the response is only used for its headers
  return new http.ServerResponse(new http.IncomingMessage())
}

function shouldNotHaveHeader(res, header) {
  assert.ok(!res.hasHeader(header), 'should not have header ' + header)
}

// a method that returns `value` and records each call: `this` and the
// arguments
function logged(value?) {
  const fn = function (...args) {
    fn.calls.push({ self: this, args: args })
    return value
  }
  fn.calls = []
  return fn
}
