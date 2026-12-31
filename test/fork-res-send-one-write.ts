// Not from upstream. res.send gives Node an ASCII body as a string, so the
// headers and the body leave in one piece. The bytes on the wire are the ones
// of a Buffer body (Express 5.3.0), and code that replaced res.end, or an
// app's own ETag function, still gets the Buffer.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import net from 'node:net'
import etag from 'etag'
import express from '..'
import type { AddressInfo } from 'node:net'

type Handler = (req: express.Request, res: express.Response) => void

/** The whole response as sent, one character per byte. */
function raw(app: express.Express, head = 'GET / HTTP/1.1\r\n'): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const socket = net.connect((server.address() as AddressInfo).port, '127.0.0.1')
      let bytes = ''
      socket.setEncoding('latin1')
      socket.on('data', (chunk) => (bytes += chunk))
      socket.on('error', reject)
      socket.on('close', () => server.close(() => resolve(bytes)))
      socket.write(head + 'Host: localhost\r\nConnection: close\r\n\r\n')
    })
  })
}

function appWith(handler: Handler, wrapEnd?: (chunk: unknown, encoding: unknown) => void): express.Express {
  const app = express()
  app.use((_req, res, next) => {
    res.sendDate = false
    if (wrapEnd) {
      const end = res.end
      res.end = function (this: express.Response, chunk?: unknown, encoding?: unknown) {
        wrapEnd(chunk, encoding)
        return end.apply(this, arguments as never)
      } as typeof res.end
    }
    next()
  })
  app.use(handler)
  return app
}

/** What the response's own res.send gave to the socket, in order. */
async function written(handler: Handler): Promise<unknown[]> {
  const chunks: unknown[] = []
  await raw(
    appWith((req, res) => {
      const socket = res.socket as net.Socket
      const write = socket.write
      socket.write = function (this: net.Socket, chunk: unknown) {
        if ((chunk as string | Buffer).length > 0) chunks.push(chunk)
        return write.apply(this, arguments as never)
      } as typeof socket.write
      handler(req, res)
    })
  )
  return chunks
}

const BODIES: Record<string, Handler> = {
  'an ASCII string': (_req, res) => void res.send('Hello World!'),
  'ASCII control characters': (_req, res) => void res.send('a\u0000b\u007fc\r\n'),
  'a latin1 string': (_req, res) => void res.send('caf\u00e9'),
  'a string outside latin1': (_req, res) => void res.send('\u20ac \u{1f600}'),
  'half a surrogate pair': (_req, res) => void res.send('a\ud83d'),
  'a string of 200,000 ASCII characters': (_req, res) => void res.send('0123456789'.repeat(20000)),
  'an empty string': (_req, res) => void res.send(''),
  JSON: (_req, res) => void res.json({ hello: 'world', list: [1, 2, 3] }),
  'JSON outside ASCII': (_req, res) => void res.json({ hello: 'w\u00f6rld' }),
  'a 404': (_req, res) => void res.status(404).send('no'),
  'a 204': (_req, res) => void res.status(204).send('dropped'),
  'a 205': (_req, res) => void res.status(205).send('dropped'),
  'an ETag of its own': (_req, res) => void res.set('ETag', '"mine"').send('Hello World!'),
  'a chunked response': (_req, res) => void res.set('Transfer-Encoding', 'chunked').send('Hello World!')
}

describe('res.send in one write (fork)', () => {
  describe('the bytes are those of a Buffer body, with a latin1 header too', () => {
    for (const [name, handler] of Object.entries(BODIES)) {
      it(name, async () => {
        const withHeader: Handler = (req, res) => {
          res.set('X-Name', 'caf\u00e9 \u00ff')
          // Node encodes this one by itself once it knows the body's length
          res.set('Content-Disposition', 'attachment; filename="caf\u00e9"')
          handler(req, res)
        }
        const [string, buffer] = await Promise.all([raw(appWith(withHeader)), raw(appWith(withHeader, () => {}))])
        assert.strictEqual(string, buffer)
      })
    }

    it('HEAD, and a conditional GET that gets a 304', async () => {
      const handler = BODIES['an ASCII string'] as Handler
      const conditional = 'GET / HTTP/1.1\r\nIf-None-Match: W/"c-Lve95gjOVATpfV8EL5X4nxwjKHE"\r\n'
      for (const head of ['HEAD / HTTP/1.1\r\n', conditional]) {
        const [string, buffer] = await Promise.all([
          raw(appWith(handler), head),
          raw(
            appWith(handler, () => {}),
            head
          )
        ])
        assert.strictEqual(string, buffer)
        assert.ok(string.endsWith('\r\n\r\n'), 'no body')
      }
    })
  })

  // 6.x: Express 5 sent these headers as utf8, with a short body
  for (const [name, head, off] of [
    ['a POST', 'POST / HTTP/1.1\r\nContent-Length: 0\r\n', false],
    ['an app without ETags', 'GET / HTTP/1.1\r\n', true]
  ] as const) {
    it(`sends a latin1 header as latin1 for ${name}`, async () => {
      for (const body of ['Hello World!', 'caf\u00e9', 'caf\u00e9'.repeat(300)]) {
        for (const wrapEnd of [undefined, () => {}]) {
          const app = appWith((_req, res) => void res.set('X-Name', 'caf\u00e9 \u00ff').send(body), wrapEnd)
          if (off) app.disable('etag')
          const bytes = await raw(app, head)
          assert.ok(bytes.includes('X-Name: caf\u00e9 \u00ff\r\n'), JSON.stringify(bytes.slice(0, 200)))
          assert.ok(bytes.endsWith('\r\n\r\n' + Buffer.from(body).toString('latin1')))
          assert.ok(!bytes.includes('ETag'))
        }
      }
    })
  }

  it('writes the headers and an ASCII body as one string', async () => {
    const chunks = await written((_req, res) => void res.set('X-Name', 'caf\u00e9').send('Hello World!'))
    assert.strictEqual(chunks.length, 1)
    assert.ok((chunks[0] as string).includes('X-Name: caf\u00e9\r\n'))
    assert.match(chunks[0] as string, /^HTTP\/1\.1 200 OK\r\n[^]*\r\n\r\nHello World!$/)
  })

  // Express gives Node a body of 1,000 characters or more as a Buffer without an ETag too
  describe('without an ETag of ours, from 1,000 characters on', () => {
    const long = 'x'.repeat(1000)
    const ways: Record<string, Handler> = {
      'the etag setting off'(req, res) {
        req.app.disable('etag')
        res.send(long)
      },
      'an ETag that the app has set'(_req, res) {
        res.set('ETag', '"own"').send(long)
      },
      'res.json with the etag setting off'(req, res) {
        req.app.disable('etag')
        res.json({ long })
      }
    }
    for (const [name, handler] of Object.entries(ways)) {
      const withHeader: Handler = (req, res) => {
        res.set('X-Name', 'caf\u00e9')
        handler(req, res)
      }

      it(name + ': one string, with the bytes of a Buffer body', async () => {
        const chunks = await written(withHeader)
        assert.strictEqual(chunks.length, 1)
        assert.ok((chunks[0] as string).includes('X-Name: caf\u00e9\r\n'))
        assert.strictEqual(await raw(appWith(withHeader)), await raw(appWith(withHeader, () => {})))
      })

      it(name + ': a replaced res.end gets the Buffer', async () => {
        const seen: unknown[] = []
        await raw(appWith(handler, (chunk) => seen.push(Buffer.isBuffer(chunk))))
        assert.deepStrictEqual(seen, [true])
      })
    }
  })

  it('writes a body outside ASCII as a Buffer next to a header of the app, which is latin1', async () => {
    const chunks = await written((_req, res) => void res.set('X-Name', '\u00ff').send('caf\u00e9'))
    assert.deepStrictEqual(chunks.at(-1), Buffer.from('caf\u00e9'))
  })

  // src/whole-response.ts: every header is Express's own, and ASCII
  it('writes a body outside ASCII with the headers when the app set none', async () => {
    const chunks = await written((_req, res) => void res.send('caf\u00e9'))
    assert.strictEqual(chunks.length, 1)
    assert.match(chunks[0] as string, /^HTTP\/1\.1 200 OK\r\n[\x00-\x7f]*\r\n\r\ncaf\u00e9$/)
  })

  it('gives a replaced res.end the Buffer', async () => {
    const seen: unknown[][] = []
    await raw(appWith(BODIES['an ASCII string'] as Handler, (chunk, encoding) => seen.push([chunk, encoding])))
    assert.deepStrictEqual(seen, [[Buffer.from('Hello World!'), undefined]])
  })

  it('gives a res.end replaced on ServerResponse.prototype the Buffer', async () => {
    const seen: unknown[] = []
    const proto = http.ServerResponse.prototype
    proto.end = function (this: http.ServerResponse, chunk?: unknown) {
      seen.push(chunk)
      return http.OutgoingMessage.prototype.end.apply(this, arguments as never)
    } as typeof proto.end
    try {
      await raw(appWith(BODIES['an ASCII string'] as Handler))
    } finally {
      Reflect.deleteProperty(proto, 'end')
    }
    assert.deepStrictEqual(seen, [Buffer.from('Hello World!')])
  })

  it("gives an app's own ETag function the Buffer", async () => {
    const seen: unknown[][] = []
    const app = appWith(BODIES['an ASCII string'] as Handler)
    app.set('etag', (...args: unknown[]) => {
      seen.push(args)
      return '"custom"'
    })
    assert.ok((await raw(app)).includes('ETag: "custom"\r\n'))
    assert.deepStrictEqual(seen, [[Buffer.from('Hello World!'), undefined]])
  })

  it('counts the bytes of an ASCII body once, for Content-Length and the ETag', async () => {
    const body = 'x'.repeat(5000)
    const tag = etag(body, { weak: true })
    const { byteLength } = Buffer
    let counted = 0
    Buffer.byteLength = function (text, encoding) {
      // as latin1, as Node asks before it writes, no byte has to be looked at
      if (text === body && encoding !== 'latin1') counted++
      return byteLength(text, encoding)
    }
    try {
      const bytes = await raw(appWith((_req, res) => void res.send(body)))
      assert.ok(bytes.includes('Content-Length: 5000\r\n'))
      assert.ok(bytes.includes(`ETag: ${tag}\r\n`))
    } finally {
      Buffer.byteLength = byteLength
    }
    assert.strictEqual(counted, 1)
  })

  for (const setting of [false, 'weak', 'strong']) {
    it(`makes no Buffer of an ASCII body with the etag setting ${setting}`, async () => {
      const body = 'x'.repeat(5000)
      const seen: unknown[] = []
      const { from } = Buffer
      Buffer.from = function (this: unknown, value: unknown) {
        if (value === body) seen.push(value)
        return from.apply(this, arguments as never)
      } as typeof from
      try {
        const app = appWith((_req, res) => void res.send(body))
        app.set('etag', setting)
        assert.ok((await raw(app)).endsWith(`\r\n\r\n${body}`))
      } finally {
        Buffer.from = from
      }
      assert.deepStrictEqual(seen, [])
    })
  }

  it('makes the same strong ETag', async () => {
    const [string, buffer] = await Promise.all(
      [undefined, () => {}].map((wrap) => {
        const app = appWith(BODIES['an ASCII string'] as Handler, wrap)
        app.set('etag', 'strong')
        return raw(app)
      })
    )
    assert.ok(string.includes('ETag: "c-Lve95gjOVATpfV8EL5X4nxwjKHE"\r\n'))
    assert.strictEqual(string, buffer)
  })
})
