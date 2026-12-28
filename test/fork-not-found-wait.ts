// Not from upstream. A 404 or an error page is written when the request ends.
// For a request that has arrived whole and that nothing has read, the fork
// waits for that with two listeners of its own, where Express 5.3.0 uses
// on-finished. What an app sees has to be the same, so each case runs on both
// and records what happens, in order.

import assert from 'node:assert'
import { AsyncLocalStorage } from 'node:async_hooks'
import { once } from 'node:events'
import http from 'node:http'
import net from 'node:net'
import baseline from 'express-baseline'
import express from '..'

type Middleware = (
  req: import('..').Request,
  res: import('..').Response,
  next: import('..').NextFunction,
  log: (event: string) => void
) => void

const storage = new AsyncLocalStorage<string>()

const GET = 'GET /nope HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n'
const HEAD = GET.replace('GET', 'HEAD')
const POST = 'POST /nope HTTP/1.1\r\nHost: a\r\nConnection: close\r\n'
const LENGTH = `${POST}Content-Length: 5\r\n\r\nhello`
const CHUNKED = `${POST}Transfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n`
const LARGE = `${POST}Content-Length: 300000\r\n\r\n${'x'.repeat(300000)}`

/** What happens, in order, and the answer without its Date. */
async function run(create: typeof express, raw: string, middleware: Middleware): Promise<string[]> {
  const events: string[] = []
  const app = create()
  app.set('env', 'test')
  app.use((_req, res, next) => {
    // what a session or a logger replaces to act on the answer
    const { end } = res
    res.end = function (this: typeof res, ...args: unknown[]) {
      events.push(`res.end: ${String(res.statusCode)}, context: ${String(storage.getStore())}`)
      return Reflect.apply(end, this, args) as typeof res
    } as typeof end
    storage.run('the request', next)
  })
  app.use((req, res, next) => middleware(req, res, next, (event) => events.push(event)))

  const server = http.createServer(app).listen(0, '127.0.0.1')
  // The server can close before the connection does, on Windows. Express 5.3.0
  // answers a destroyed request when the connection closes
  const closed: Promise<unknown>[] = []
  server.on('connection', (socket) => closed.push(once(socket, 'close')))
  await once(server, 'listening')
  const client = net.connect((server.address() as net.AddressInfo).port, '127.0.0.1')
  let answer = ''
  client.setEncoding('latin1')
  client.on('data', (chunk) => (answer += String(chunk)))
  client.on('error', () => {})
  client.write(raw)
  await once(client, 'close')
  server.close()
  await once(server, 'close')
  await Promise.all(closed)
  return [...events, answer.replaceAll(/^Date: .*\r\n/gm, '')]
}

const pass: Middleware = (_req, _res, next) => next()

const CASES: Record<string, [raw: string, middleware: Middleware]> = {
  'a GET': [GET, pass],
  'a HEAD': [HEAD, pass],
  'a body with a length that nothing reads': [LENGTH, pass],
  'a chunked body that nothing reads': [CHUNKED, pass],
  'a body too large to have arrived': [LARGE, pass],
  'two requests at once on one connection': [GET.replace('Connection: close\r\n', '') + GET, pass],
  'a 404 decided later': [GET, (_req, _res, next) => void setTimeout(next, 5)],
  'an error passed on at once': [
    LENGTH,
    (_req, _res, next) => next(Object.assign(new Error('no'), { status: 503, stack: 'no' }))
  ],
  'an error passed on later': [
    LENGTH,
    (_req, _res, next) => void setImmediate(() => next(Object.assign(new Error('no'), { status: 503, stack: 'no' })))
  ],
  "a header set in the request's end event": [
    LENGTH,
    (req, res, next, log) => {
      req.on('end', () => {
        log(`end: sent ${String(res.headersSent)}`)
        res.setHeader('X-End', '1')
      })
      req.pause()
      next()
    }
  ],
  "a listener of the request's end event added after next()": [
    GET,
    (req, res, next, log) => {
      next()
      req.on('end', () => log(`end: sent ${String(res.headersSent)}`))
      req.on('close', () => log(`close: sent ${String(res.headersSent)}`))
    }
  ],
  'a body the app has started to read': [
    LENGTH,
    (req, _res, next, log) => {
      req.on('data', (chunk) => log(`data: ${String(chunk)}`))
      next()
    }
  ],
  'a body the app reads later, outside the context of the request': [
    LENGTH,
    (req, _res, next, log) => {
      storage.exit(() => {
        // 'readable' also comes at the end, with nothing to read: that timer
        // races with the end of the connection
        const read = (): void => {
          const body: unknown = req.read()
          if (body !== null) log(`read: ${String(body)}`)
        }
        req.on('readable', () => setTimeout(read, 5))
      })
      next()
    }
  ],
  'a request destroyed before its end': [
    LENGTH,
    (req, _res, next, log) => {
      req.on('end', () => log('end'))
      req.resume = () => req.destroy()
      next()
    }
  ],
  'an answer that res.end() holds back, as a session does': [
    GET,
    (req, res, next, log) => {
      const { end } = res
      res.end = ((...args: unknown[]) => {
        log(`held back: sent ${String(res.headersSent)}`)
        setTimeout(() => Reflect.apply(end, res, args), 20)
        return res
      }) as typeof end
      req.on('close', () => log('close'))
      next()
    }
  ]
}

describe('fork: a 404 waits for the end of the request', () => {
  for (const [name, [raw, middleware]] of Object.entries(CASES)) {
    it(`does the same as Express 5.3.0 for ${name}`, async () => {
      const expected = await run(baseline as unknown as typeof express, raw, middleware)
      assert.deepStrictEqual(await run(express, raw, middleware), expected)
    })
  }

  // Express 5.3.0 throws here where nothing catches it, which ends the process
  it("keeps an answer sent in the request's end event", async () => {
    const events = await run(express, GET, (req, res, next) => {
      req.on('end', () => res.status(504).send('late'))
      next()
    })
    assert.strictEqual(events[0], 'res.end: 504, context: the request')
    assert.strictEqual(events.length, 2)
    assert.match(String(events[1]), /^HTTP\/1\.1 504 [^]*\r\n\r\nlate$/)
  })

  it('answers in the context of the request, once', async () => {
    const [ended, answer, ...rest] = await run(express, GET, pass)
    assert.strictEqual(ended, 'res.end: 404, context: the request')
    assert.match(String(answer), /^HTTP\/1\.1 404 Not Found\r\n/)
    assert.deepStrictEqual(rest, [])
  })

  it('leaves nothing on the connection while it waits', async () => {
    let added: number | undefined
    await run(express, GET, (req, _res, next) => {
      const before = req.socket.listenerCount('close')
      const { resume } = req
      req.resume = () => {
        // Node calls resume() again after the answer
        added ??= req.socket.listenerCount('close') - before
        return resume.call(req)
      }
      next()
    })
    assert.strictEqual(added, 0)
  })
})
