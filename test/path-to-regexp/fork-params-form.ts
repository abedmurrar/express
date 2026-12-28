// Not from upstream. The params of a match are made with setPrototypeOf(), so
// that V8 keeps them in its fast form. They have to be the objects
// Object.create(null) gave: no prototype, and the same names in the same order.

import assert from 'node:assert'
import { inspect } from 'node:util'
import v8 from 'node:v8'
import express from '../..'
import request from 'supertest'
import { match } from '../../lib/path-to-regexp'

/** What path-to-regexp 8.4.2 builds for these names and values. */
function upstream(entries: Array<[name: string, value: string | string[]]>): Record<string, unknown> {
  const params = Object.create(null)
  for (const [name, value] of entries) params[name] = value
  return params
}

const CASES: Array<[path: string, url: string, entries: Array<[string, string | string[]]>]> = [
  ['/about', '/about', []],
  ['/user/:id', '/user/7', [['id', '7']]],
  [
    '/:b/:a',
    '/1/2',
    [
      ['b', '1'],
      ['a', '2']
    ]
  ],
  [
    '/:"10"/:"9"/:x',
    '/1/2/3',
    [
      ['10', '1'],
      ['9', '2'],
      ['x', '3']
    ]
  ],
  [
    '/:a/:a',
    '/1/2',
    [
      ['a', '1'],
      ['a', '2']
    ]
  ],
  ['/:a{/:b}', '/1', [['a', '1']]],
  ['/files/*rest', '/files/a/b', [['rest', ['a', 'b']]]],
  [
    '/:__proto__/:constructor',
    '/1/2',
    [
      ['__proto__', '1'],
      ['constructor', '2']
    ]
  ],
  [
    '/:toString/:hasOwnProperty',
    '/1/2',
    [
      ['toString', '1'],
      ['hasOwnProperty', '2']
    ]
  ]
]

describe('path-to-regexp fork: the form of the params', () => {
  for (const [path, url, entries] of CASES) {
    it(`gives ${path} the params Object.create(null) gave`, () => {
      const result = match(path)(url)
      assert.ok(result)
      const params = result.params as Record<string, unknown>
      const expected = upstream(entries)
      assert.strictEqual(Object.getPrototypeOf(params), null)
      assert.deepStrictEqual(params, expected)
      assert.deepStrictEqual(Object.getOwnPropertyDescriptors(params), Object.getOwnPropertyDescriptors(expected))
      assert.deepStrictEqual(Reflect.ownKeys(params), Reflect.ownKeys(expected))
      assert.strictEqual(inspect(params), inspect(expected))
      assert.strictEqual(JSON.stringify(params), JSON.stringify(expected))
      assert.ok(Object.isExtensible(params))
    })
  }

  it('makes new params for each match', () => {
    const matcher = match('/user/:id')
    const first = matcher('/user/1')
    const second = matcher('/user/2')
    assert.ok(first && second)
    assert.notStrictEqual(first.params, second.params)
    ;(first.params as Record<string, unknown>).extra = true
    const third = matcher('/user/3')
    assert.ok(third)
    assert.deepStrictEqual(Object.keys(third.params), ['id'])
  })

  it('keeps req.params in the fast form', async () => {
    v8.setFlagsFromString('--allow-natives-syntax')
    const isFast = new Function('object', 'return %HasFastProperties(object)') as (object: object) => boolean
    v8.setFlagsFromString('--no-allow-natives-syntax')
    assert.strictEqual(isFast(Object.create(null)), false)
    const app = express()
    app.get('/user/:id/:tab', (req, res) => void res.json([isFast(req.params), 'toString' in req.params, req.params]))
    const res = await request(app).get('/user/7/posts')
    assert.deepStrictEqual(res.body, [true, false, { id: '7', tab: 'posts' }])
  })
})
