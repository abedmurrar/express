// Not in type-is 2.1.0 (jshttp/type-is#36, by sogaani): hasBody on real
// requests from Node's HTTP/2 compatibility API, where a body needs no
// content-length or transfer-encoding (RFC 9113 section 8.1.1).

import assert from 'node:assert'
import http2 from 'node:http2'
import typeis from '../../lib/type-is'
import type { AddressInfo } from 'node:net'

// Sends each request and resolves with what hasBody said on the server.
async function hasBodyOver(requests) {
  const seen = []
  const server = http2.createServer(function (req, res) {
    seen.push(typeis.hasBody(req))
    req.resume()
    req.on('end', function () {
      res.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const session = http2.connect('http://127.0.0.1:' + (server.address() as AddressInfo).port)
  try {
    for (const { headers, body } of requests) {
      await new Promise<any>(function (resolve, reject) {
        const stream = session.request(headers, { endStream: body === undefined })
        stream.on('response', function () {
          stream.resume()
        })
        stream.on('end', resolve)
        stream.on('error', reject)
        if (body !== undefined) stream.end(body)
      })
    }
  } finally {
    session.close()
    await new Promise<any>((resolve) => server.close(resolve))
  }
  return seen
}

describe('typeis.hasBody(req) on HTTP/2', function () {
  it('is true for a body without content-length, false for a request that ends with its headers', async function () {
    const seen = await hasBodyOver([
      { headers: { ':method': 'POST', ':path': '/', 'content-type': 'text/plain' }, body: 'hello' },
      { headers: { ':method': 'POST', ':path': '/', 'content-length': '5' }, body: 'hello' },
      { headers: { ':method': 'GET', ':path': '/' } },
      // an empty DATA frame still ends the stream after the headers
      { headers: { ':method': 'POST', ':path': '/' }, body: '' }
    ])
    assert.deepStrictEqual(seen, [true, true, false, true])
  })

  it('lets typeis(req, types) read the type of a body without content-length', async function () {
    const server = http2.createServer(function (req, res) {
      res.end(String(typeis(req, ['json'])))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const session = http2.connect('http://127.0.0.1:' + (server.address() as AddressInfo).port)
    try {
      const text = await new Promise<any>(function (resolve, reject) {
        const stream = session.request({ ':method': 'POST', ':path': '/', 'content-type': 'application/json' })
        let data = ''
        stream.setEncoding('utf8')
        stream.on('data', (chunk) => {
          data += chunk
        })
        stream.on('end', () => resolve(data))
        stream.on('error', reject)
        stream.end('{}')
      })
      assert.strictEqual(text, 'json')
    } finally {
      session.close()
      await new Promise<any>((resolve) => server.close(resolve))
    }
  })
})
