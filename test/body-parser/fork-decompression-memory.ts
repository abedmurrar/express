// Not from upstream. Only a full garbage collection frees a stream of node:zlib,
// so what its listeners hold stays in memory until then. body-parser 2.4.0 left
// one on it that held the request, the response and the body, and each small
// collection had to go through them all.

import assert from 'node:assert'
import type { AddressInfo } from 'node:net'
import zlib from 'node:zlib'
import express from '../..'

describe('a decompressed body (fork)', function () {
  const { createGunzip } = zlib
  let streams: zlib.Gunzip[]

  // it can't be assigned
  function replace(value: typeof createGunzip) {
    Object.defineProperty(zlib, 'createGunzip', { value, configurable: true, enumerable: true })
  }

  beforeEach(function () {
    streams = []
    replace((...args) => {
      const stream = createGunzip(...args)
      streams.push(stream)
      return stream
    })
  })

  afterEach(function () {
    replace(createGunzip)
  })

  for (const [name, body, status] of [
    ['read to its end', '{"user":"tobi"}', 200],
    ['that is not JSON', 'tobi', 400],
    ['over the limit', JSON.stringify('x'.repeat(200)), 413]
  ] as const) {
    it(`${name} leaves no function made for the request on the stream`, async function () {
      const app = express()
      app.set('env', 'test')
      app.post('/', express.json({ limit: 100, strict: false }), (req, res) => void res.json(req.body))
      const server = app.listen(0)
      try {
        const { port } = server.address() as AddressInfo
        for (let i = 0; i < 2; i++) {
          const res = await fetch(`http://127.0.0.1:${port}/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
            body: zlib.gzipSync(body)
          })
          await res.arrayBuffer()
          assert.strictEqual(res.status, status)
        }
      } finally {
        server.close()
      }

      assert.strictEqual(streams.length, 2)
      const [first, second] = streams.map((stream) => {
        assert.strictEqual(stream.closed, true)
        return stream.eventNames().map((event) => [event, stream.rawListeners(event)])
      })
      // the same functions on both, so none belongs to one request
      assert.deepStrictEqual(first, second)

      // and the one left ignores an error that comes after the body
      if (status !== 413) assert.strictEqual(streams[0]?.emit('error', new Error('late')), true)
    })
  }
})
