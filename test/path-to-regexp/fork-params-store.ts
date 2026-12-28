// Not from upstream. match() stores each parameter under V8's shared copy of its
// name. path-to-regexp 9.0.1 stores under the string its parser joined letter by
// letter, for which V8 can miss its cache on every request. The params have to
// stay the objects 9.0.1 gives: with an empty prototype that has none itself, and
// the same names in the same order.

import assert from 'node:assert'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { inspect } from 'node:util'
import { match } from '../../lib/path-to-regexp'

/** What path-to-regexp 9.0.1 builds for these names and values. */
function upstream(entries: Array<[name: string, value: string | string[]]>): Record<string, unknown> {
  const C = function () {} as unknown as { new (): Record<string, unknown>; prototype: unknown }
  C.prototype = Object.create(null)
  const params = new C()
  for (const [name, value] of entries) params[name] = value
  return params
}

const CASES: Array<[route: string, url: string, entries: Array<[string, string | string[]]>]> = [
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

describe('path-to-regexp fork: how the params are stored', () => {
  for (const [route, url, entries] of CASES) {
    it(`gives ${route} the params an assignment gave`, () => {
      const result = match(route)(url)
      assert.ok(result)
      const params = result.params as Record<string, unknown>
      const expected = upstream(entries)
      const prototype = Object.getPrototypeOf(params)
      assert.strictEqual(Object.getPrototypeOf(prototype), null)
      assert.deepStrictEqual(Reflect.ownKeys(prototype), [])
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

  it("doesn't miss V8's cache on every match", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'params-store-'))
    try {
      const log = path.join(dir, 'v8.log')
      const code = `
        const { match } = require(${JSON.stringify(path.resolve(__dirname, '../../lib/path-to-regexp'))})
        const matcher = match('/user/:onlyname')
        for (let i = 0; i < 1000; i++) matcher('/user/7')`
      const flags = ['--log-ic', `--logfile=${log}`, '--no-logfile-per-isolate']
      const child = spawnSync(process.execPath, [...flags, '-e', code], { encoding: 'utf8' })
      assert.strictEqual(child.status, 0, child.stderr)
      const misses = fs
        .readFileSync(log, 'utf8')
        .split('\n')
        .filter((line) => /^Keyed\w*IC,/.test(line))
      assert.ok(misses.length > 0, 'V8 logged no miss at all')
      const ours = misses.filter((line) => line.includes(',onlyname,')).length
      // With the parser's string: about 1,000, on Express 5.3.0 too
      assert.ok(ours < 50, `${ours} misses in 1,000 matches`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
