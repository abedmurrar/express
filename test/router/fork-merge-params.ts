// Not from upstream. A router with `mergeParams` copies its parent's params
// without Object.assign() (copyOwn and mergeParams in src/router/index.ts). A
// handler may have put any object in req.params, so what the router makes of
// each is compared with Express 5.3.0's.

import assert from 'node:assert'
import express from '../..'
import baseline from 'express-baseline'

const symbol = Symbol('mine')

/** Each a function: a router may change what it is given. */
const PARENTS: Record<string, () => unknown> = {
  'params of a route': () => Object.assign(Object.create(null), { user: '7', id: 'parent' }),
  'numbered params': () => Object.assign(Object.create(null), { 1: 'one', 0: 'zero', name: 'x' }),
  'no params': () => Object.create(null),
  'a plain object': () => ({ user: '7', id: 'parent' }),
  'a symbol': () => ({ user: '7', [symbol]: 'mine' }),
  'a hidden property': () => Object.defineProperty({ user: '7' }, 'hidden', { value: 1 }),
  'inherited properties': () => Object.create({ up: '1', 0: 'up' }, { user: { value: '7', enumerable: true } }),
  'a getter': () => ({
    get user() {
      return 'got'
    }
  }),
  'a getter that throws': () => ({
    get user() {
      throw new Error('no user')
    }
  }),
  'a property named __proto__': () => JSON.parse('{"__proto__":{"admin":true},"user":"7"}'),
  'a frozen object': () => Object.freeze({ user: '7' }),
  'an array': () => ['first', 'second'],
  'a String object': () => Object('hey'),
  undefined: () => undefined,
  null: () => null,
  'a string': () => 'text',
  'a function': () => Object.assign(() => {}, { user: '7' })
}

/** A path of the router, and a request for it. */
const ROUTES: Array<[string | RegExp, string]> = [
  ['/', '/'],
  ['/:id', '/9'],
  ['/:id/:other', '/9/b%20c'],
  ['/a{/:id}', '/a'],
  ['/a{/:id}', '/a/9'],
  ['/*rest', '/a/b'],
  [/^\/(\d+)$/, '/42'],
  [/^\/(\d+)\/(\w+)?$/, '/42/'],
  [/^\/(?<id>\d+)$/, '/42']
]

/** All there is to see of an object. */
function show(value: any): unknown {
  return [
    Object.getPrototypeOf(value) === Object.prototype,
    Reflect.ownKeys(value),
    Object.getOwnPropertyDescriptors(value)
  ]
}

/** What a handler finds in req.params, or the error, and what req.params is afterwards. */
async function run(create: typeof express, path: string | RegExp, url: string, parent: unknown): Promise<unknown[]> {
  const router = create.Router({ mergeParams: true }) as any
  const seen: unknown[] = []
  router.use((req: any, _res: unknown, next: () => void) => {
    seen.push(show(req.params))
    next()
  })
  router.get(path, (req: any, _res: unknown, next: () => void) => {
    seen.push(show(req.params))
    next()
  })
  const req = { method: 'GET', url, params: parent }
  await new Promise<void>((resolve) => {
    try {
      router(req, {}, (err?: Error) => {
        seen.push(['done', err?.message, req.params === parent])
        resolve()
      })
    } catch (err) {
      seen.push(['thrown', (err as Error).message])
      resolve()
    }
  })
  return seen
}

describe('mergeParams (fork)', function () {
  for (const [name, make] of Object.entries(PARENTS)) {
    it(`gives a handler the params it gets in Express 5.3.0: ${name}`, async function () {
      for (const [path, url] of ROUTES) {
        const seen = await run(express, path, url, make())
        assert.ok(seen.length > 0, String(path))
        assert.deepStrictEqual(seen, await run(baseline as unknown as typeof express, path, url, make()), String(path))
      }
    })
  }

  it("reads the parent's params in the steps Express 5.3.0 takes", async function () {
    const all: string[][] = []
    for (const create of [express, baseline]) {
      const steps: string[] = []
      const log = (step: string, key?: unknown) => void steps.push(`${step} ${String(key)}`)
      const parent = new Proxy({ user: '7', id: 'parent' } as Record<string, string>, {
        ownKeys: (target) => (log('ownKeys'), Reflect.ownKeys(target)),
        getOwnPropertyDescriptor: (target, key) => (
          log('descriptor', key), Reflect.getOwnPropertyDescriptor(target, key)
        ),
        get: (target, key) => (log('get', key), Reflect.get(target, key)),
        has: (target, key) => (log('has', key), Reflect.has(target, key))
      })
      await run(create as typeof express, '/:id', '/9', parent)
      all.push(steps)
    }
    assert.ok(all[0]?.includes('get user'))
    assert.deepStrictEqual(all[0], all[1])
  })
})
