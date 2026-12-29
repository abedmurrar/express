// Not from upstream. Where app.handle() has to change the prototypes of req and res,
// V8 12 (Node 22) made a new hidden class for each property added afterwards, for
// every request, and none of its caches knew the next one (changePrototype in
// src/server-classes.ts).

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import v8 from 'node:v8'
import express from '..'
import { changePrototype } from '../lib/server-classes'

v8.setFlagsFromString('--allow-natives-syntax')
const haveSameMap = new Function('a', 'b', 'return %HaveSameMap(a, b)') as (a: object, b: object) => boolean

type Express = ReturnType<typeof express>

/** How many of 20 requests, one after another, have `req` and `res` of the class of the one before. */
async function sameClasses(server: http.Server): Promise<{ req: number; res: number }> {
  const same = { req: 0, res: 0 }
  let last: { req: object; res: object } | undefined
  const { emit } = server
  server.emit = function (this: http.Server, event: string, ...args: any[]) {
    if (event === 'request') {
      const [req, res] = args
      res.on('close', () => {
        if (last && haveSameMap(last.req, req)) same.req++
        if (last && haveSameMap(last.res, res)) same.res++
        last = { req, res }
      })
    }
    return Reflect.apply(emit, this, [event, ...args])
  } as typeof emit
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  try {
    for (let i = 0; i < 21; i++)
      await new Promise((resolve, reject) => {
        http
          .get({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', agent }, (res) => {
            res.resume().on('end', resolve)
          })
          .on('error', reject)
      })
    await new Promise((resolve) => setTimeout(resolve, 20))
  } finally {
    agent.destroy()
    server.close()
  }
  return same
}

function app(): Express {
  const app = express()
  app.use((req, res, next) => {
    Object.assign(req, { user: 1 })
    Object.assign(res, { started: 2 })
    next()
  })
  app.get('/', (req, res) => void res.json({ a: 1 }))
  return app
}

describe('changing the prototypes of req and res (fork)', function () {
  it('gives each request the hidden class of the one before', async function () {
    const servers: Record<string, () => http.Server> = {
      'a function that calls the app': () => {
        const called = app()
        return http.createServer((req, res) => called(req, res))
      },
      'an app mounted in another': () => http.createServer(express().use(app())),
      'a server with an upgrade listener': () =>
        http.createServer(app()).on('upgrade', (_req, socket) => socket.destroy()),
      'the app itself': () => http.createServer(app())
    }
    for (const [name, make] of Object.entries(servers)) {
      // V8 12 finds the class again in a cache of 64, at a place it picks from a random
      // number of the prototype's: for 1 app in 64, req and res have the same place, and
      // neither ever finds its own. Another app has other numbers.
      const seen: string[] = []
      let kept = false
      while (!kept && seen.length < 4) {
        const { req, res } = await sameClasses(make())
        // the first few may differ, while V8 settles
        kept = req >= 15 && res >= 15
        seen.push(`${req} and ${res} of 20`)
      }
      assert.ok(kept, `${name}: ${seen.join(', ')}`)
    }
  })

  for (const forgets of [true, false]) {
    it(`leaves only the new prototype behind (${forgets ? 'V8 12' : 'V8 13'})`, function () {
      const proto = { hello: 'world' }
      const obj = { a: 1, b: 2 }
      changePrototype(obj, proto, forgets)
      assert.strictEqual(Object.getPrototypeOf(obj), proto)
      assert.deepStrictEqual(Object.getOwnPropertyDescriptors(obj), Object.getOwnPropertyDescriptors({ a: 1, b: 2 }))
      Object.assign(obj, { c: 3 })
      assert.deepStrictEqual(Reflect.ownKeys(obj), ['a', 'b', 'c'])
    })
  }
})
