// Not from upstream. res.send() and res.json() read the response's headers by
// their lower-case names, which costs less. Anything that replaced a method
// taking part sees the calls and the names of Express 5.3.0.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import express from '..'
import baseline from 'express-baseline'
import request from 'supertest'

type Answer = (res: express.Response) => unknown

const answers: Record<string, Answer> = {
  'res.send(text)': (res) => res.send('text'),
  'res.send(buffer)': (res) => res.send(Buffer.from('bytes')),
  'res.send() of text with headers set': (res) =>
    res.set({ 'content-type': 'text/plain', ETAG: '"mine"', 'Transfer-encoding': 'chunked' }).send('text'),
  'res.json(object)': (res) => res.json({ ok: true }),
  'res.json(object) with a type set': (res) => res.type('application/vnd.api+json').json({ ok: true })
}

/** Answers on `e`, with `method` replaced by one that records the names it's given. */
async function read(e: typeof express, answer: Answer, method?: 'get' | 'getHeader') {
  const names: unknown[] = []
  const app = e()
  app.get('/', (_req, res) => {
    if (method !== undefined) {
      const original = res[method] as (name: string) => unknown
      res[method] = function (this: express.Response, name: string) {
        names.push(name)
        return original.call(this, name)
      } as never
    }
    answer(res)
  })
  // a conditional request, for which req.fresh reads headers too (without one it reads none here)
  const { headers, text } = await request(app).get('/').set('If-None-Match', '"other"').buffer(true)
  const { date, ...rest } = headers
  return { names, headers: rest, text }
}

describe('the headers res.send() and res.json() read (fork)', () => {
  for (const [name, answer] of Object.entries(answers)) {
    it(`gives the same response for ${name}`, async () => {
      assert.deepStrictEqual(await read(express, answer), await read(baseline as unknown as typeof express, answer))
    })

    for (const method of ['get', 'getHeader'] as const) {
      it(`calls a replaced res.${method} as 5.3.0 does for ${name}`, async () => {
        const ours = await read(express, answer, method)
        assert.deepStrictEqual(ours, await read(baseline as unknown as typeof express, answer, method))
        assert.ok(ours.names.includes('ETag'))
      })
    }
  }
})
