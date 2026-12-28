// Not from upstream. The parsers read the number in Content-Length once, where
// body-parser 2.4.0 has type-is and raw-body turn the text into a number four
// times. Whatever the header holds, the body is read as 2.4.0 reads it.

import assert from 'node:assert'
import http from 'node:http'
import request from 'supertest'

import bodyParser from '../../lib/body-parser'
import { readLength } from '../../lib/body-parser/lib/utils'

const BODY = '{"a":"twelve"}' // 14 bytes

const HEADERS: Array<string | undefined> = [
  '0',
  '7',
  '14',
  '0014',
  '102400',
  '999999999999999',
  '1000000000000000',
  '99999999999999999999',
  '1e3',
  '0x10',
  '1_4',
  '14,14',
  '14a',
  'a14',
  '/',
  ':',
  ' 14 ',
  '\t14',
  '-14',
  '+14',
  '14.0',
  '14.5',
  '',
  ' ',
  'bogus',
  'NaN',
  'Infinity',
  '\u0661\u0664',
  undefined
]

describe('body-parser fork: Content-Length is read once', () => {
  for (const header of HEADERS) {
    it(`reads ${JSON.stringify(header)} as type-is and raw-body do`, () => {
      const length = readLength(header)
      // raw-body's own expression
      const read = (value: unknown): number | null =>
        value != null && !isNaN(value as number) ? parseInt(value as string, 10) : null
      assert.deepStrictEqual(read(length), read(header))
      // type-is's: whether there is a body
      assert.strictEqual(!isNaN(length as number), !isNaN(header as unknown as number))
      assert.strictEqual(typeof length === 'number', header !== undefined && /^\d{1,15}$/.test(header))
    })
  }

  // [the header an earlier middleware leaves, the answer]
  const ANSWERS: Array<[header: string | undefined, status: number, text: string]> = [
    ['14', 200, BODY],
    ['0014', 200, BODY],
    [' 14 ', 200, BODY],
    ['14.5', 200, BODY],
    ['1.4e1', 400, 'request.size.invalid 1 1 14'],
    ['13', 400, 'request.size.invalid 13 13 14'],
    ['102401', 413, 'entity.too.large 102401 102401 undefined'],
    ['bogus', 200, 'no body'],
    [undefined, 200, 'no body']
  ]

  for (const [header, status, text] of ANSWERS) {
    it(`answers ${status} for a request left with ${JSON.stringify(header)}`, async () => {
      const res = await post(bodyParser.json(), (req) => setLength(req, header))
      assert.deepStrictEqual([res.status, res.text], [status, text])
    })
  }

  it("uses the length an app's own type function sets", async () => {
    const parser = (header: string | undefined) =>
      bodyParser.json({
        type: (req) => {
          setLength(req, header)
          return true
        }
      })
    assert.strictEqual((await post(parser('13'))).text, 'request.size.invalid 13 13 14')
    assert.strictEqual((await post(parser(undefined))).text, BODY)
    assert.strictEqual((await post(parser('bogus'))).text, BODY)
  })

  it('does not parse a body without a Content-Type', async () => {
    const res = await post(bodyParser.json(), (req) => delete req.headers['content-type'])
    assert.strictEqual(res.text, 'no body')
  })

  it('reads a chunked body, which has no length', async () => {
    const res = await post(bodyParser.json(), (req) => {
      delete req.headers['content-length']
      req.headers['transfer-encoding'] = 'chunked'
    })
    assert.strictEqual(res.text, BODY)
  })
})

function setLength(req: http.IncomingMessage, header: string | undefined): void {
  if (header === undefined) delete req.headers['content-length']
  else req.headers['content-length'] = header
}

/** POSTs BODY; `before` changes the request the parser gets. */
function post(parser: ReturnType<typeof bodyParser.json>, before?: (req: http.IncomingMessage) => unknown) {
  const server = http.createServer((req, res) => {
    before?.(req)
    parser(req, res, (err?: unknown) => {
      const e = err as
        | { status: number; type: string; expected: unknown; length: unknown; received: unknown }
        | undefined
      res.statusCode = e ? e.status : 200
      const { body } = req as { body?: unknown }
      res.end(
        e ? `${e.type} ${e.expected} ${e.length} ${e.received}` : body === undefined ? 'no body' : JSON.stringify(body)
      )
    })
  })
  return request(server).post('/').set('Content-Type', 'application/json').send(BODY)
}
