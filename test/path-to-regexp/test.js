'use strict'

// path-to-regexp 9.0.1's src/index.spec.ts, from abedmurrar/path-to-regexp's
// test/test.js (node:assert in place of vitest's expect), run with Vitest on
// lib/path-to-regexp. The assertions are stricter than vitest's: errors are
// compared with assert.throws(fn, expected), which checks the name, the
// message and every own property (`originalPath` too) where toThrow() checks
// the message; results with deepStrictEqual, which checks prototypes and
// undefined properties, where toEqual() doesn't. match()'s `params` has no
// prototype, so that is asserted on its own and the contents are compared as
// a plain object. 8.4.2's cases write a parameter that doesn't match as
// `name: undefined`, which toEqual() takes as absent: those keys are taken
// out of the expected value, and the result must not have them.

const assert = require('node:assert')
const path = require('node:path')
const { parse, compile, match, stringify, pathToRegexp, PathError } = require('../../lib/path-to-regexp')
const { PARSER_TESTS, COMPILE_TESTS, MATCH_TESTS, STRINGIFY_TESTS } = require('./support/cases.js')

// a match expectation without its `undefined` params
function withoutUndefined(expected) {
  if (!expected) return expected
  const params = Object.fromEntries(Object.entries(expected.params).filter(([, v]) => v !== undefined))
  return { ...expected, params }
}

/**
 * Dynamically generate the entire test suite.
 */
describe('path-to-regexp', () => {
  describe('PathError', () => {
    it('should contain original path and debug url', () => {
      const error = new PathError('Unexpected end at index 7, expected }', '/{:foo,')

      assert.ok(error instanceof TypeError)
      assert.strictEqual(
        error.message,
        'Unexpected end at index 7, expected }: /{:foo,; visit https://git.new/pathToRegexpError for info'
      )
      assert.strictEqual(error.originalPath, '/{:foo,')
    })

    it('should omit original url when undefined', () => {
      const error = new PathError('Unexpected end at index 7, expected }', undefined)

      assert.ok(error instanceof TypeError)
      assert.strictEqual(
        error.message,
        'Unexpected end at index 7, expected }; visit https://git.new/pathToRegexpError for info'
      )
      assert.strictEqual(error.originalPath, undefined)
    })
  })

  describe('parse errors', () => {
    for (const path of ['/{', '/{:foo,', '/{:foo/{x,y}']) {
      it(`should throw on unbalanced group: ${path}`, () => {
        assert.throws(() => parse(path), new PathError(`Unexpected end at index ${path.length}, expected }`, path))
      })
    }

    it('should throw on missing param name', () => {
      assert.throws(() => parse('/:/'), new PathError('Missing parameter name at index 2', '/:/'))
    })

    it('should throw on missing wildcard name', () => {
      assert.throws(() => parse('/*/'), new PathError('Missing parameter name at index 2', '/*/'))
    })

    it('should throw on unterminated quote', () => {
      assert.throws(() => parse('/:"foo'), new PathError('Unterminated quote at index 2', '/:"foo'))
    })

    it('should throw on eol backslash', () => {
      assert.throws(() => parse('/foo\\'), new PathError('Unexpected end after \\ at index 5', '/foo\\'))
    })

    it('should throw on eol backslash in group', () => {
      assert.throws(() => parse('/foo/{bar\\'), new PathError('Unexpected end after \\ at index 10', '/foo/{bar\\'))
    })

    it('should throw on eol backslash after param', () => {
      assert.throws(() => parse('/foo/:bar\\'), new PathError('Unexpected end after \\ at index 10', '/foo/:bar\\'))
    })

    it('should throw on eol backslash after wildcard', () => {
      assert.throws(() => parse('/foo/*bar\\'), new PathError('Unexpected end after \\ at index 10', '/foo/*bar\\'))
    })

    it('should throw on eol backslash in quoted param', () => {
      assert.throws(() => parse('/foo/:"bar\\'), new PathError('Unterminated quote at index 6', '/foo/:"bar\\'))
    })

    for (const char of ['}', '(', ')', '[', ']', '+', '?', '!']) {
      it(`should throw on unexpected character ${char}`, () => {
        assert.throws(() => parse(`/foo/${char}`), new PathError(`Unexpected ${char} at index 5`, `/foo/${char}`))
      })
    }
  })

  describe('compile errors', () => {
    it('should throw when a param is missing', () => {
      const toPath = compile('/a/:b/c')

      assert.throws(() => {
        toPath()
      }, new TypeError('Missing parameters: b'))
    })

    it('should throw when expecting a repeated value', () => {
      const toPath = compile('/*foo')

      assert.throws(() => {
        toPath({ foo: [] })
      }, new TypeError('Expected "foo" to be a non-empty array'))
    })

    it('should throw when param gets an array', () => {
      const toPath = compile('/:foo')

      assert.throws(() => {
        toPath({ foo: [] })
      }, new TypeError('Expected "foo" to be a non-empty string'))
    })

    it('should throw when a wildcard array yields an empty path', () => {
      const toPath = compile('/*foo')

      assert.throws(() => {
        toPath({ foo: [''] })
      }, new TypeError('Expected "foo" to be a non-empty array'))
    })

    it('should throw when a wildcard is not an array', () => {
      const toPath = compile('/*foo')

      assert.throws(() => {
        toPath({ foo: 'a' })
      }, new TypeError('Expected "foo" to be a non-empty array'))
    })

    it('should throw when a wildcard array value is not a string', () => {
      const toPath = compile('/*foo')

      assert.throws(() => {
        toPath({ foo: [1, 'a'] })
      }, new TypeError('Expected "foo/0" to be a string'))
    })
  })

  describe('pathToRegexp errors', () => {
    it('should throw when missing text between params', () => {
      assert.throws(() => pathToRegexp('/:foo:bar'), new PathError('Missing text before "bar" param', '/:foo:bar'))
    })

    it('should throw when missing text between params using TokenData', () => {
      assert.throws(
        () =>
          pathToRegexp({
            tokens: [
              { type: 'param', name: 'a' },
              { type: 'param', name: 'b' }
            ]
          }),
        new PathError('Missing text before "b" param', undefined)
      )
    })

    it('should throw with `originalPath` when missing text between params using TokenData', () => {
      assert.throws(
        () =>
          pathToRegexp({
            tokens: [
              { type: 'param', name: 'a' },
              { type: 'param', name: 'b' }
            ],
            originalPath: '/[a][b]'
          }),
        new PathError('Missing text before "b" param', '/[a][b]')
      )
    })

    // upstream looks for "index.spec.ts", its own file name: here, this file's
    it('should contain the error line', () => {
      let stack
      try {
        pathToRegexp('/:')
      } catch (error) {
        stack = error.stack?.split('\n').slice(0, 6).join('\n')
      }
      assert.ok(stack?.includes(path.basename(__filename)), stack)
    })

    it('should throw when too many alternative routes are generated', () => {
      const segments = new Array(10).fill('{/x}').join('')

      assert.throws(() => pathToRegexp(segments), new PathError('Too many path combinations', segments))
    })
  })

  describe('stringify errors', () => {
    it('should error on unknown token', () => {
      assert.throws(
        () => stringify({ tokens: [{ type: 'unknown', value: 'test' }] }),
        new TypeError('Unknown token type: unknown')
      )
    })
  })

  for (const { path, options, expected } of PARSER_TESTS) {
    describe(`parse ${path} with ${JSON.stringify(options)}`, () => {
      it('should parse the path', () => {
        const data = parse(path, options)
        assert.deepStrictEqual(data, expected)
      })
    })
  }

  for (const { data, expected } of STRINGIFY_TESTS) {
    describe(`stringify ${JSON.stringify(data.tokens)}`, () => {
      it('should stringify the path', () => {
        const path = stringify(data)
        assert.strictEqual(path, expected)
      })
    })
  }

  for (const { path, options, tests } of COMPILE_TESTS) {
    describe(`compile ${path} with ${JSON.stringify(options)}`, () => {
      for (const { input, expected } of tests) {
        it(`should compile ${JSON.stringify(input)}`, () => {
          const toPath = compile(path, options)

          if (expected === null) {
            assert.throws(() => toPath(input))
          } else {
            assert.strictEqual(toPath(input), expected)
          }
        })
      }
    })
  }

  for (const type of ['param', 'wildcard']) {
    describe(`stringify ${type} followed by empty text`, () => {
      for (const [suffix, expected] of [
        ['bar', '"foo"bar'],
        ['\u{1D6FC}', '"foo"\u{1D6FC}'],
        ['/bar', 'foo/bar'],
        ['', 'foo']
      ]) {
        it(`should preserve the name before ${JSON.stringify(suffix)}`, () => {
          const data = {
            tokens: [
              { type: 'text', value: '/' },
              { type, name: 'foo' },
              { type: 'text', value: '' },
              { type: 'text', value: '' },
              { type: 'text', value: suffix }
            ]
          }
          const path = stringify(data)
          const params = { foo: type === 'param' ? 'value' : ['value', 'more'] }

          assert.strictEqual(path, `/${type === 'param' ? ':' : '*'}${expected}`)
          assert.strictEqual(compile(path)(params), compile(data)(params))
        })
      }
    })
  }

  for (const { path, options, tests } of MATCH_TESTS) {
    describe(`match ${String(path)} with ${JSON.stringify(options)}`, () => {
      for (const { input, expected } of tests) {
        it(`should match ${JSON.stringify(input)}`, () => {
          const fn = match(path, options)
          const result = fn(input)
          if (result === false) {
            assert.strictEqual(result, expected)
            return
          }
          // 9.0.1's null object: an instance whose prototype is an empty
          // object with no prototype, so nothing is inherited
          const proto = Object.getPrototypeOf(result.params)
          assert.strictEqual(Object.getPrototypeOf(proto), null)
          assert.deepStrictEqual(Reflect.ownKeys(proto), [])
          assert.deepStrictEqual({ path: result.path, params: { ...result.params } }, withoutUndefined(expected))
        })
      }
    })
  }
})
