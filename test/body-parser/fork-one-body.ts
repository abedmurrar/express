// Not from upstream. A decompression stream ends with the first compressed body,
// while the request can go on. A parser then calls the next middleware, and in
// body-parser 2.4.0 another parser reads what comes later into req.body: a second
// body, which the first one's `verify` hasn't seen. Upstream's open
// expressjs/body-parser#800 has a parser skip such a request, and so do ours.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import { once } from 'node:events'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import zlib from 'node:zlib'
import bodyParser from 'body-parser'
import express from '../..'

const SIGNED = '{"user":"signed"}'
const OTHER = '{"user":"someone else"}'

const encodings: [string, (body: string) => Buffer][] = [
  ['deflate', zlib.deflateSync],
  ['gzip', zlib.gzipSync],
  ['br', zlib.brotliCompressSync]
]
// Node.js 22.15 and later
if ('zstdCompressSync' in zlib) encodings.push(['zstd', zlib.zstdCompressSync])

type Answer = { status: number | undefined; text: string }
type Rest = (client: http.ClientRequest) => void

/**
 * Send `first` to `app`, and once a parser has let go of the request, `rest`.
 * A byte after the first body ends the decompression stream: without one it
 * waits for the end of the request.
 */
async function send(app, encoding: string, first: Buffer, rest: Rest): Promise<Answer> {
  const outer = express()
  outer.set('env', 'test')
  outer.use(function (req, res, next) {
    const { unpipe } = req
    req.unpipe = function (...args) {
      req.unpipe = unpipe
      // after the parsers behind this one had their turn
      setImmediate(() => rest(client))
      return unpipe.apply(this, args)
    }
    next()
  })
  outer.use(app)
  const server = http.createServer(outer).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const client = http.request({
    port: (server.address() as AddressInfo).port,
    host: '127.0.0.1',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Encoding': encoding }
  })
  try {
    client.write(Buffer.concat([first, Buffer.from([0])]))
    const [res] = (await once(client, 'response')) as [http.IncomingMessage]
    let text = ''
    for await (const chunk of res) text += chunk
    // the answer can come before the rest is sent, and closing the connection then is an error
    if (!client.writableFinished) await once(client, 'finish')
    return { status: res.statusCode, text }
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

describe('a compressed body with another one behind it (fork)', function () {
  let seen: string[]

  function verify(req, res, body: Buffer) {
    seen.push(body.toString())
    if (body.toString() !== SIGNED) throw new Error('bad signature')
  }

  beforeEach(function () {
    seen = []
  })

  for (const [encoding, compress] of encodings) {
    for (const [name, other] of [
      ['json', () => express.json()],
      ['raw', () => express.raw({ type: '*/*' })]
    ] as const) {
      it(`${encoding}: ${name}() doesn't read what verify hasn't seen`, async function () {
        const app = express()
        app.use(express.json({ verify }), other())
        app.post('/', (req, res) => void res.json(req.body))
        const answer = await send(app, encoding, compress(SIGNED), (client) => client.end(compress(OTHER)))
        assert.deepStrictEqual(answer, { status: 200, text: SIGNED })
        assert.deepStrictEqual(seen, [SIGNED])
      })
    }
  }

  it('is the second one in body-parser 2.4.0', async function () {
    const app = express()
    app.use(bodyParser.json({ verify }), bodyParser.json())
    app.post('/', (req, res) => void res.json(req.body))
    const answer = await send(app, 'gzip', zlib.gzipSync(SIGNED), (client) => client.end(zlib.gzipSync(OTHER)))
    assert.deepStrictEqual(answer, { status: 200, text: OTHER })
    assert.deepStrictEqual(seen, [SIGNED])
  })

  // 2.4.0 reads such a request again, as nothing tells it that the request has ended
  it('or without one, in a plain stream, as in a test without a server', async function () {
    const body = zlib.gzipSync(SIGNED)
    const headers = { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': body.length }
    for (const [json, error] of [
      [bodyParser.json, 'unexpected end of file'],
      [express.json, undefined]
    ] as const) {
      const req: any = Object.assign(Readable.from([body], { objectMode: false }), { headers })
      const parse = () => new Promise<any>((resolve) => json()(req, {} as any, resolve))
      assert.strictEqual(await parse(), undefined)
      assert.strictEqual((await parse())?.message, error)
      assert.deepStrictEqual(req.body, JSON.parse(SIGNED))
    }
  })

  it('is refused when verify refuses the first one, also behind an error handler that goes on', async function () {
    const app = express()
    const errors: string[] = []
    app.use(express.json({ verify }))
    app.use(function (err, req, res, next) {
      errors.push(err.type)
      next()
    })
    app.use(express.json())
    app.post('/', (req, res) => void res.json({ body: req.body }))
    const answer = await send(app, 'gzip', zlib.gzipSync(OTHER), (client) => client.end(zlib.gzipSync(SIGNED)))
    assert.deepStrictEqual(answer, { status: 200, text: '{}' })
    assert.deepStrictEqual([seen, errors], [[OTHER], ['entity.verify.failed']])
  })
})
