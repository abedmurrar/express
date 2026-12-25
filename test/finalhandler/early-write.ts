// Our finalhandler fork's 3.x line, which 6.x vendors: when the whole request
// has arrived, the page is written while finalhandler's function runs, where
// 2.1.1 writes it in the request's 'end' event. A request whose body is still
// arriving waits for it, as in 2.1.1. These are the fork's test/early-write.js.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import http2 from 'node:http2'
import net from 'node:net'
import finalhandler from '../../lib/finalhandler'

let server
let port
let handler: (req: any, res: any) => void

before(async function () {
  server = http.createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = server.address().port
})

after(function () {
  server.closeAllConnections()
  server.close()
})

// sends each part in its own write, the next one when `next` resolves; resolves
// with everything the server sent once it closes the connection
function exchange(parts: string[], next: Promise<unknown>[] = []): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks = []
    const socket = net.connect(port, '127.0.0.1', async () => {
      for (let i = 0; i < parts.length; i++) {
        if (i > 0) await next[i - 1]
        socket.write(parts[i])
      }
    })
    socket.on('data', (chunk) => chunks.push(chunk))
    socket.on('error', reject)
    socket.on('close', () => resolve(Buffer.concat(chunks).toString('latin1')))
  })
}

function statusLines(text: string) {
  return text.match(/^HTTP\/1\.1 \d+ [^\r]*/gm)
}

describe('writing the page', function () {
  it('writes it while done() runs for a request with no body', async function () {
    const seen = []
    handler = (req, res) => {
      finalhandler(req, res)()
      seen.push(res.writableEnded, req.readableEnded)
    }
    const text = await exchange(['GET /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'])
    assert.deepStrictEqual(statusLines(text), ['HTTP/1.1 404 Not Found'])
    // written, though nothing has read the request's end yet
    assert.deepStrictEqual(seen, [true, false])
  })

  it('writes it while done() runs for a body that has arrived but was not read', async function () {
    const seen = []
    handler = (req, res) => {
      const waitForBody = () => {
        if (!req.complete) return setImmediate(waitForBody)
        finalhandler(req, res)(new Error('boom!'))
        seen.push(res.writableEnded)
      }
      waitForBody()
    }
    const text = await exchange([
      'POST /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 5\r\n\r\nhello'
    ])
    assert.deepStrictEqual(statusLines(text), ['HTTP/1.1 500 Internal Server Error'])
    assert.deepStrictEqual(seen, [true])
  })

  it('waits for a body that is still arriving, as 2.1.1 does', async function () {
    const seen = []
    let rest
    const restSent = new Promise((resolve) => {
      rest = resolve
    })
    handler = (req, res) => {
      finalhandler(req, res)()
      seen.push(res.writableEnded)
      res.on('finish', () => seen.push('finish', req.readableEnded))
      rest()
    }
    const text = await exchange(
      ['POST /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 10\r\n\r\nhello', 'world'],
      [restSent]
    )
    assert.deepStrictEqual(statusLines(text), ['HTTP/1.1 404 Not Found'])
    // not written until the request's end was read
    assert.deepStrictEqual(seen, [false, 'finish', true])
  })

  it('writes it while done() runs for Content-Length: 0', async function () {
    const seen = []
    handler = (req, res) => {
      finalhandler(req, res)()
      seen.push(res.writableEnded)
    }
    const text = await exchange(['POST /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'])
    assert.deepStrictEqual(statusLines(text), ['HTTP/1.1 404 Not Found'])
    assert.deepStrictEqual(seen, [true])
  })

  it('waits for a chunked body that is still arriving', async function () {
    const seen = []
    let rest
    const restSent = new Promise((resolve) => {
      rest = resolve
    })
    handler = (req, res) => {
      finalhandler(req, res)()
      seen.push(res.writableEnded)
      rest()
    }
    const text = await exchange(
      [
        'POST /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n',
        '0\r\n\r\n'
      ],
      [restSent]
    )
    assert.deepStrictEqual(statusLines(text), ['HTTP/1.1 404 Not Found'])
    assert.deepStrictEqual(seen, [false])
  })

  it("resumes a paused request, so an app's 'data' listener gets the body, as 2.1.1 does", async function () {
    const chunks = []
    let ended
    const end = new Promise((resolve) => {
      ended = resolve
    })
    handler = (req, res) => {
      const waitForBody = () => {
        if (!req.complete) return setImmediate(waitForBody)
        req.on('data', (chunk) => chunks.push(chunk.toString()))
        req.on('end', ended)
        req.pause()
        finalhandler(req, res)()
      }
      waitForBody()
    }
    await exchange(['POST /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 5\r\n\r\nhello'])
    await end
    assert.deepStrictEqual(chunks, ['hello'])
  })

  it('reads the rest of the request, so the connection serves the next one', async function () {
    let count = 0
    handler = (req, res) => {
      count++
      finalhandler(req, res)()
    }
    const text = await exchange([
      'POST /a HTTP/1.1\r\nHost: x\r\nContent-Length: 5\r\n\r\nhello' +
        'GET /b HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'
    ])
    assert.deepStrictEqual(statusLines(text), ['HTTP/1.1 404 Not Found', 'HTTP/1.1 404 Not Found'])
    assert.strictEqual(count, 2)
  })

  it("runs an app's 'end' listener after the page is sent (2.1.1 ran it before)", async function () {
    const seen = []
    handler = (req, res) => {
      req.on('end', () => seen.push(res.headersSent))
      finalhandler(req, res)()
    }
    await exchange(['GET /foo HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'])
    assert.deepStrictEqual(seen, [true])
  })

  // a GET, which ends its stream with its headers, and a POST whose body
  // arrives after finalhandler has run
  for (const [method, written] of [
    ['GET', true],
    ['POST', false]
  ] as const) {
    it(
      'on HTTP/2, a ' + method + (written ? ' is written while done() runs' : ' waits for its body'),
      async function () {
        const seen = []
        let rest
        const restSent = new Promise((resolve) => {
          rest = resolve
        })
        const h2 = http2.createServer((req, res) => {
          finalhandler(req, res)()
          seen.push(res.writableEnded)
          rest()
        })
        await new Promise<void>((resolve) => h2.listen(0, '127.0.0.1', resolve))
        const client = http2.connect('http://127.0.0.1:' + (h2.address() as net.AddressInfo).port)
        const status = await new Promise((resolve, reject) => {
          const stream = client.request({ ':method': method, ':path': '/foo' }, { endStream: method === 'GET' })
          stream.on('response', (headers) => resolve(headers[':status']))
          stream.on('error', reject)
          stream.resume()
          if (method === 'POST') restSent.then(() => stream.end('hello'))
        })
        client.close()
        h2.close()
        assert.strictEqual(status, 404)
        assert.deepStrictEqual(seen, [written])
      }
    )
  }
})
