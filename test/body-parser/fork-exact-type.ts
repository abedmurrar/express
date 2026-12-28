// Not from upstream. A Content-Type that is exactly the parser's own type, such
// as "application/json", is matched without type-is, and one without a ";" has
// no charset to look for. Every other header is read as body-parser 2.4.0 reads it.

import assert from 'node:assert'
import type { IncomingMessage } from 'node:http'
import request from 'supertest'

import express from '../..'
import { normalizeOptions } from '../../lib/body-parser/lib/utils'
import contentType from '../../lib/content-type'
import typeis from '../../lib/type-is'

const TYPES = [
  'application/json',
  'Application/JSON',
  'application/json; charset=utf-8',
  'application/*',
  '*/*',
  '+json',
  'json',
  'text',
  'text/plain',
  ' text/plain',
  'application/vnd.api+json',
  'not a type',
  '/',
  ['application/json'],
  ['text/plain', 'json']
]

const HEADERS = [
  ...TYPES.filter((type) => typeof type === 'string'),
  'APPLICATION/JSON',
  ' application/json ',
  'application/json;',
  'application/json;charset=utf-16',
  'application/json, text/plain',
  'text/html',
  '',
  undefined
]

function requestWith(header: string | undefined): IncomingMessage {
  return { headers: { 'content-type': header } } as unknown as IncomingMessage
}

/** Runs `fn` with `object[name]` counted, and gives the number of calls. */
function countCalls<T extends object>(object: T, name: keyof T, fn: () => void): number {
  const original = object[name] as (...args: unknown[]) => unknown
  let calls = 0
  object[name] = ((...args: unknown[]) => {
    calls++
    return original(...args)
  }) as T[keyof T]
  try {
    fn()
  } finally {
    object[name] = original as T[keyof T]
  }
  return calls
}

describe('body-parser fork: a Content-Type that is the own type of the parser', () => {
  for (const type of TYPES) {
    it(`type ${JSON.stringify(type)} takes the headers type-is takes`, () => {
      const { shouldParse } = normalizeOptions({ type }, 'application/json')
      for (const header of HEADERS) {
        assert.strictEqual(
          shouldParse(requestWith(header)),
          Boolean(typeis.is(header as string, type as string[])),
          JSON.stringify(header)
        )
      }
    })
  }

  it('asks type-is for any header but that one', () => {
    const { shouldParse } = normalizeOptions({}, 'application/json')
    const calls = (header: string) => countCalls(typeis, 'is', () => shouldParse(requestWith(header)))
    assert.strictEqual(calls('application/json'), 0)
    assert.strictEqual(calls('application/json; charset=utf-8'), 1)
    assert.strictEqual(calls('Application/json'), 1)
    assert.strictEqual(calls('text/plain'), 1)
  })

  // [Content-Type, status, how many times it is parsed for a charset]
  const REQUESTS: Array<[string, number, number]> = [
    ['application/json', 200, 0],
    ['Application/JSON', 200, 0],
    ['application/json;', 200, 1],
    ['application/json; charset=utf-8', 200, 1],
    ['application/json; charset="UTF-8"', 200, 1],
    ['application/json; foo=bar', 200, 1],
    ['application/json; charset=iso-8859-1', 415, 1],
    ['application/json; CHARSET=koi8-r', 415, 1]
  ]

  for (const [header, status, parses] of REQUESTS) {
    it(`answers ${status} to ${header}`, async () => {
      // the parser alone: res.send reads the response's own type
      const app = express()
      let calls = 0
      const json = express.json()
      app.post('/', (req, res, next) => {
        calls = countCalls(contentType, 'parse', () => json(req, res, next))
      })
      app.post('/', (req, res) => {
        res.json(req.body)
      })
      app.use((err: { status: number; charset?: string }, req: unknown, res: express.Response, next: unknown) => {
        res.status(err.status).json(err.charset)
      })
      const res = await request(app).post('/').set('Content-Type', header).send('{"a":1}')
      assert.strictEqual(res.status, status)
      if (status === 200) assert.deepStrictEqual(res.body, { a: 1 })
      // type-is parses the type too, except for the parser's own
      assert.strictEqual(calls, parses + (header === 'application/json' ? 0 : 1))
    })
  }
})
