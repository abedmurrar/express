// Not from upstream. res.json sets its Content-Type once, where Express 5.3.0
// sets it, reads it back and sets the same value again. Anything that replaced
// a method taking part still sees every call 5.3.0 makes.

import assert from 'node:assert'
import express from '..'
import request from 'supertest'

type Call = [method: string, ...args: unknown[]]

const JSON_TYPE = 'application/json; charset=utf-8'

/** Records the Content-Type calls to `methods` of a res.json() response. */
async function callsTo(
  methods: string[],
  answer = (res: express.Response): unknown => res.json({ ok: true }),
  on: 'response' | 'app.response' = 'response'
): Promise<{ calls: Call[]; type: string | undefined; text: string }> {
  const calls: Call[] = []
  const app = express()
  const spy = (target: Record<string, unknown>): void => {
    for (const method of methods) {
      const original = target[method] as (...args: unknown[]) => unknown
      target[method] = function (this: unknown, ...args: unknown[]) {
        if (args[0] === 'Content-Type' || method === 'send') calls.push([method, ...args])
        return original.apply(this, args)
      }
    }
  }
  if (on === 'app.response') spy(app.response as unknown as Record<string, unknown>)
  app.use((_req, res) => {
    if (on === 'response') spy(res as unknown as Record<string, unknown>)
    answer(res)
  })
  const res = await request(app).get('/')
  return { calls, type: res.headers['content-type'], text: res.text }
}

describe('res.json sets its type once (fork)', () => {
  // 5.3.0's first call has no charset, which its res.set adds; on 6.x res.set
  // sets the value as given, so res.json gives it the whole type
  const setTwice: Call[] = [
    ['set', 'Content-Type', JSON_TYPE],
    ['set', 'Content-Type', JSON_TYPE]
  ]

  for (const on of ['response', 'app.response'] as const) {
    it(`calls a res.set replaced on ${on} twice`, async () => {
      const { calls, type } = await callsTo(['set'], undefined, on)
      assert.deepStrictEqual(calls, setTwice)
      assert.strictEqual(type, JSON_TYPE)
    })
  }

  it('calls a replaced res.setHeader twice', async () => {
    const { calls } = await callsTo(['setHeader'])
    assert.deepStrictEqual(calls, [
      ['setHeader', 'Content-Type', JSON_TYPE],
      ['setHeader', 'Content-Type', JSON_TYPE]
    ])
  })

  for (const method of ['get', 'getHeader']) {
    it(`calls a replaced res.${method} twice`, async () => {
      const { calls } = await callsTo([method])
      assert.deepStrictEqual(calls, [
        [method, 'Content-Type'],
        [method, 'Content-Type']
      ])
    })
  }

  it('lets a replaced res.send change the type first', async () => {
    const { type } = await callsTo([], (res) => {
      const send = res.send
      res.send = function (this: express.Response, body?: unknown) {
        this.setHeader('Content-Type', 'application/problem+json')
        return send.call(this, body)
      } as typeof res.send
      return res.json({ ok: false })
    })
    assert.strictEqual(type, 'application/problem+json; charset=utf-8')
  })

  it('keeps a type set before, and adds the charset to it', async () => {
    const { type } = await callsTo([], (res) => res.type('application/vnd.api+json').json({ ok: true }))
    assert.strictEqual(type, 'application/vnd.api+json; charset=utf-8')
  })

  it('leaves the next response alone after a body JSON has no text for', async () => {
    const app = express()
    app.get('/none', (_req, res) => void res.json(undefined))
    app.get('/text', (_req, res) => void res.send('text'))
    app.get('/json', (_req, res) => void res.json('text'))
    const none = await request(app).get('/none')
    assert.strictEqual(none.headers['content-type'], JSON_TYPE)
    assert.strictEqual(none.text, '')
    const text = await request(app).get('/text')
    assert.strictEqual(text.headers['content-type'], 'text/html; charset=utf-8')
    const json = await request(app).get('/json')
    assert.strictEqual(json.headers['content-type'], JSON_TYPE)
  })

  for (const first of [undefined, { ok: true }]) {
    it(`adds the charset to a second answer after res.json(${JSON.stringify(first)}) was held back`, async () => {
      const { type, text } = await callsTo([], (res) => {
        const end = res.end
        res.end = (() => res) as typeof res.end
        res.json(first)
        res.end = end
        res.setHeader('Content-Type', 'text/plain')
        return res.send('second')
      })
      assert.strictEqual(type, 'text/plain; charset=utf-8')
      assert.strictEqual(text, 'second')
    })
  }

  it('sends the same response as with every call', async () => {
    const plain = await callsTo([])
    const seen = await callsTo(['set', 'get', 'setHeader', 'getHeader', 'send'])
    assert.strictEqual(plain.type, seen.type)
    assert.strictEqual(plain.text, seen.text)
  })
})
