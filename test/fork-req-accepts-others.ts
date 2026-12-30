// Not in Express 5.3.0: req.acceptsLanguages(), req.acceptsEncodings() and
// req.acceptsCharsets() remember their answers, as req.accepts() does (see
// fork-req-accepts-remembered.ts). `express-baseline` is Express 5.3.0, which
// negotiates on every call.

import assert from 'node:assert'
import fc from 'fast-check'
import express from '../'
import baseline from 'express-baseline'
import accepts from '../lib/accepts'
import { check, timeout, PROPERTY } from './property/support'

// each method with its method in accepts, its header, and two entries for it
const METHODS = [
  ['accepts', 'types', 'accept', 'html', 'json'],
  ['acceptsEncodings', 'encodings', 'accept-encoding', 'gzip', 'br'],
  ['acceptsCharsets', 'charsets', 'accept-charset', 'utf-8', 'iso-8859-1'],
  ['acceptsLanguages', 'languages', 'accept-language', 'en', 'de-CH']
] as const

type Headers = Record<string, string | undefined>

function requestOf(create: any, headers: Headers): any {
  return Object.defineProperty(Object.create(create().request), 'headers', { value: headers })
}

/** What a method gives for a request with these headers, or the error it throws. */
function answer(create: any, method: string, headers: Headers, args: unknown[]): unknown {
  try {
    return requestOf(create, headers)[method](...args)
  } catch (err) {
    return `${err.constructor.name}: ${err.message}`
  }
}

/** Ask three times, as the first answer is negotiated and later ones may be remembered. */
function same(method: string, headers: Headers, args: unknown[]): unknown {
  const expected = answer(baseline, method, headers, args)
  for (let i = 0; i < 3; i++) assert.deepStrictEqual(answer(express, method, headers, args), expected)
  return expected
}

describe('fork: remembered answers of req.accepts*()', function () {
  this.timeout(timeout(PROPERTY.numRuns, 2))

  for (const [method, negotiated, header, first, second] of METHODS) {
    describe(`req.${method}()`, function () {
      it('negotiates a header and a list once', function () {
        const original = accepts.prototype[negotiated] as any
        let calls = 0
        accepts.prototype[negotiated] = function () {
          calls++
          return original.apply(this, arguments)
        } as any
        try {
          // a header no other test sends, so nothing is remembered for it yet
          const headers = { [header]: `${second};q=0.${method.length}1, *;q=0.01` }
          for (let i = 0; i < 3; i++) {
            for (const args of [[[first, second]], [first, second], [first]]) answer(express, method, headers, args)
          }
        } finally {
          accepts.prototype[negotiated] = original
        }
        // one for the two entries, given as an array or as arguments, and one for the one
        assert.strictEqual(calls, 2)
      })

      it('reads its own header only', function () {
        for (const [, , other] of METHODS) {
          same(method, { [header]: second, [other]: `${first}, ${second};q=0.5` }, [first, second])
        }
      })

      it('gives every accepted entry in a new array without a list', function () {
        const headers = { [header]: `${second}, ${first};q=0.5` }
        for (const args of [[], [[]]]) {
          const every = answer(express, method, headers, args) as string[]
          assert.deepStrictEqual(every, answer(baseline, method, headers, args))
          every.push('changed')
          assert.deepStrictEqual(answer(express, method, headers, args), answer(baseline, method, headers, args))
        }
      })

      it('negotiates what does not join to a key of its own', function () {
        const headers = { [header]: `${second}, ${first};q=0.5` }
        const lists = [[first, second], [`${first}\u0000${second}`], [first + second], [''], ['', first], [first, '']]
        // eslint-disable-next-line no-new-wrappers
        for (const list of [...lists, [new String(first)], [1], [first, null]]) {
          same(method, headers, [list])
          same(method, headers, list)
        }
      })

      it('answers without the header, with an empty one, and with one too long to keep', function () {
        for (const value of [undefined, '', `x${'a'.repeat(1100)}, ${second};q=0.5`]) {
          same(method, { [header]: value }, [first, second])
          same(method, { [header]: value }, [[second]])
          // with no ranges to compare, 5.3.0 doesn't look at the list
          same(method, { [header]: value }, [[1]])
        }
      })
    })
  }

  it('keeps the four apart for the same header and list', function () {
    const headers = Object.fromEntries(METHODS.map(([, , header]) => [header, 'en, gzip;q=0.5']))
    const answers = METHODS.map(([method]) => same(method, headers, ['gzip', 'en']))
    assert.deepStrictEqual(answers, [false, 'en', 'en', 'en'])
  })

  it('compares the first part of a language in any case', function () {
    assert.strictEqual(same('acceptsLanguages', { 'accept-language': 'EN-gb' }, ['fr', 'en']), 'en')
    assert.strictEqual(same('acceptsLanguages', { 'accept-language': 'en' }, ['fr', 'EN-gb']), 'EN-gb')
  })

  it('answers as Express 5.3.0 for any header and list', function () {
    const entry = fc.constantFrom(
      ...['en', 'EN', 'en-US', 'en-us', 'EN-gb', 'de-CH', 'de', 'zh-Hant-TW', '*', '-', 'a-'],
      ...['gzip', 'br', 'identity', 'GZIP', 'utf-8', 'UTF-8', 'iso-8859-1'],
      ...['html', 'json', 'text/html', 'text/*', 'application/json', '*/*', 'text/plain;a=1', 'é', ' ', 'nope']
    )
    const quality = fc.constantFrom('', ';q=0', ';q=0.5', ';q=1', ';q=0.50', '; q=.3', ';q=x', ';level=1;q=0.2', ';')
    const range = fc.tuple(entry, quality).map((parts) => parts.join(''))
    const list = fc.array(entry, { minLength: 1, maxLength: 6 })
    const method = fc.constantFrom(...METHODS)
    check(
      fc.property(method, fc.array(range, { maxLength: 6 }), list, ([name, , header], ranges, entries) => {
        const headers = { [header]: ranges.join(', ') }
        same(name, headers, [entries])
        same(name, headers, entries)
      })
    )
  })
})
