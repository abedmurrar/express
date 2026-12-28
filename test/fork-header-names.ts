// Not from upstream. res.send reads the headers it needs by their lower-case
// names, where Express 5.3.0 has Node lower-case them on every read. Anything
// that replaced res.get or res.getHeader still sees the calls 5.3.0 makes.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import express from '..'
import baseline from 'express-baseline'
import request from 'supertest'

type Create = typeof express
type Handler = (req: express.Request, res: express.Response) => unknown
type Methods = Record<string, (...args: unknown[]) => unknown>

const CREATE: Record<string, Create> = { 'Express 5.3.0': baseline as unknown as Create, 'the fork': express }

const ANSWERS: Record<string, Handler> = {
  'a string': (_req, res) => res.send('hello'),
  'a string with a type': (_req, res) => res.type('text').send('hello'),
  'a Buffer': (_req, res) => res.send(Buffer.from('hello')),
  'an ETag of its own': (_req, res) => res.set('ETag', '"mine"').send('hello'),
  'a Transfer-Encoding': (_req, res) => res.set('Transfer-Encoding', 'chunked').send('hello'),
  'names in another case': (_req, res) =>
    res.set('CONTENT-TYPE', 'text/plain').set('etag', '"mine"').set('transfer-ENCODING', 'chunked').send('hello')
}

/** The calls of `method` on a response, and what the client got. */
async function answer(create: Create, handler: Handler, method?: string, on?: 'response' | 'app.response') {
  const calls: unknown[][] = []
  const app = create()
  const spy = (target: object): void => {
    if (method === undefined) return
    const methods = target as Methods
    const original = methods[method]!
    methods[method] = function (this: unknown, ...args) {
      calls.push(args)
      return original.apply(this, args)
    }
  }
  if (on === 'app.response') spy(app.response)
  app.use((req, res) => {
    if (on === 'response') spy(res)
    handler(req, res)
  })
  // with a conditional header, or the fork's req.fresh has nothing to read
  const { status, text, headers } = await request(app).get('/').set('If-None-Match', '"other"').buffer(true)
  delete headers.date
  return { calls, status, text, headers }
}

/** The names lower-cased while `handler` answers. */
async function lowerCased(create: Create, handler: Handler): Promise<string[]> {
  const names: string[] = []
  const { toLowerCase } = String.prototype
  await answer(create, (req, res) => {
    String.prototype.toLowerCase = function () {
      names.push(String(this))
      return toLowerCase.call(this)
    }
    try {
      handler(req, res)
    } finally {
      String.prototype.toLowerCase = toLowerCase
    }
  })
  return names
}

const count = (names: string[], name: string): number => names.filter((each) => each === name).length

describe('header names in res.send and res.set (fork)', () => {
  for (const [name, handler] of Object.entries(ANSWERS)) {
    it(`sends ${name} as Express 5.3.0 does`, async () => {
      assert.deepStrictEqual(await answer(express, handler), await answer(CREATE['Express 5.3.0']!, handler))
    })

    for (const method of ['get', 'getHeader']) {
      for (const on of ['response', 'app.response'] as const) {
        it(`calls a res.${method} replaced on ${on} as 5.3.0 does, for ${name}`, async () => {
          const expected = await answer(CREATE['Express 5.3.0']!, handler, method, on)
          assert.notStrictEqual(expected.calls.length, 0)
          assert.deepStrictEqual(await answer(express, handler, method, on), expected)
        })
      }
    }
  }

  it('uses what a replaced res.get returns', async () => {
    const { headers } = await answer(express, (_req, res) => {
      res.get = ((field: string) => (field === 'ETag' ? '"held back"' : undefined)) as typeof res.get
      return res.send('hello')
    })
    assert.strictEqual(headers.etag, undefined)
  })

  // Node lower-cases a name when it is set, and again when it is written
  it('has names lower-cased less often than on Express 5.3.0', async () => {
    const before = await lowerCased(CREATE['Express 5.3.0']!, ANSWERS['a string']!)
    const names = await lowerCased(express, ANSWERS['a string']!)
    assert.strictEqual(count(before, 'Transfer-Encoding'), 1)
    // read in res.send
    assert.strictEqual(count(names, 'Content-Type'), count(before, 'Content-Type') - 1)
    assert.strictEqual(count(names, 'Transfer-Encoding'), 0)
    // compared with "content-type" in res.set
    assert.strictEqual(count(names, 'Content-Length'), count(before, 'Content-Length') - 1)
    // both
    assert.strictEqual(count(names, 'ETag'), count(before, 'ETag') - 2)
  })

  for (const [app, create] of Object.entries(CREATE)) {
    it(`adds the charset to a Content-Type in any case, on ${app}`, async () => {
      for (const field of ['Content-Type', 'content-type', 'CONTENT-TYPE', 'cOnTeNt-TyPe']) {
        const { headers } = await answer(create, (_req, res) => res.set(field, 'text/plain').end())
        assert.strictEqual(headers['content-type'], 'text/plain; charset=utf-8', field)
      }
    })

    it(`leaves other names of its length alone, on ${app}`, async () => {
      const { headers } = await answer(create, (_req, res) => res.set('X-Media-Type', 'text/plain').end())
      assert.strictEqual(headers['x-media-type'], 'text/plain')
    })

    it(`throws for a field that isn't a string, on ${app}`, async () => {
      await answer(create, (_req, res) => {
        for (const field of [5, {}, { length: 5 }, ['Content-Type'], true]) {
          assert.throws(() => res.set(field as unknown as string, 'x'), /toLowerCase is not a function/)
        }
        res.end()
      })
    })
  }
})
