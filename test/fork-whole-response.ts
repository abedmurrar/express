// Not from upstream. A response that has no header yet when res.send(), res.json(),
// res.sendStatus() or res.redirect() answers leaves in one writeHead() call
// (src/whole-response.ts).
// The bytes, and what a logger reads from the response afterwards, are the ones
// of the usual way. Anything that would see the difference gets the usual way.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import net from 'node:net'
import express from '..'
import type { AddressInfo } from 'node:net'

type App = express.Express
type Res = express.Response & Record<string, any>
type Prepare = (app: App) => void
type Handler = (req: express.Request, res: Res, next: express.NextFunction) => unknown

const GET = 'GET / HTTP/1.1\r\n'

function attempt(read: () => unknown): unknown {
  try {
    return read()
  } catch (err) {
    return (err as { code: string }).code + ': ' + (err as Error).message
  }
}

/** What a logger can ask a response that has been sent. */
function seen(res: Res) {
  const headers = attempt(() => res.getHeaders()) as object
  return {
    headers: { ...headers },
    prototype: Object.getPrototypeOf(headers),
    names: attempt(() => res.getHeaderNames()),
    rawNames: attempt(() => res.getRawHeaderNames()),
    type: attempt(() => res.getHeader('content-TYPE')),
    etag: attempt(() => res.get('ETag')),
    missing: attempt(() => res.getHeader('toString')),
    has: attempt(() => [res.hasHeader('ETAG'), res.hasHeader('toString')]),
    noName: attempt(() => res.getHeader(undefined as never)),
    hasNoName: attempt(() => res.hasHeader(5 as never)),
    late: attempt(() => res.setHeader('X-Late', '1')),
    status: [res.statusCode, res.statusMessage, res.headersSent]
  }
}

interface Answer {
  bytes: string
  logged: ReturnType<typeof seen>[]
}

/**
 * The answer of an app, and whether it left in one writeHead() call. With `usual`,
 * every response has an `end` of its own, which rules that out.
 */
function run(prepare: Prepare, request: string, usual = false) {
  const app = express()
  const answer: Answer = { bytes: '', logged: [] }
  let whole = false
  app.set('env', 'test')
  app.use((_req, res: Res, next) => {
    res.sendDate = false
    if (usual) {
      const { end } = res
      res.end = function (this: Res, ...args: unknown[]) {
        return end.apply(this, args as never)
      } as typeof end
    }
    res.on('finish', () => {
      whole = Object.hasOwn(res, 'getRawHeaderNames')
      answer.logged.push(seen(res))
    })
    next()
  })
  prepare(app)
  return new Promise<{ answer: Answer; whole: boolean }>((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const socket = net.connect((server.address() as AddressInfo).port, '127.0.0.1')
      socket.setEncoding('latin1')
      socket.on('data', (chunk) => (answer.bytes += chunk))
      socket.on('error', reject)
      socket.on('close', () => server.close(() => resolve({ answer, whole })))
      const body = request.startsWith('POST') ? 'Content-Length: 2\r\n\r\nhi' : '\r\n'
      socket.write(request + 'Host: localhost\r\nConnection: close\r\n' + body)
    })
  })
}

/** Requires the answer of the usual way, sent in one call or not. */
async function same(prepare: Prepare, whole: boolean, request = GET) {
  const expected = await run(prepare, request, true)
  const actual = await run(prepare, request)
  assert.strictEqual(expected.whole, false)
  assert.deepStrictEqual(actual.answer, expected.answer)
  assert.strictEqual(expected.answer.bytes.startsWith('HTTP/1.1 '), true)
  assert.strictEqual(actual.whole, whole)
}

const all = (handler: Handler) => (app: App) => void app.all('/', handler as never)

/** Replaces a method of the response with one that calls it, after `before()`. */
const wrap = (name: string, before: (res: Res) => void = () => {}) =>
  all((_req, res) => {
    const method = res[name]
    res[name] = function (this: Res, ...args: unknown[]) {
      before(this)
      return method.apply(this, args)
    }
    res.send('Hello')
  })

/** Answers with a method of the app's responses replaced by one that leaves a header and calls it. */
const replaced =
  (name: string, answer: (res: Res) => void): Prepare =>
  (app) => {
    const response = app.response as Res
    const method = response[name]
    response[name] = function (this: Res, ...args: unknown[]) {
      if (!this.headersSent) this.setHeader('X-Called', name)
      return method.apply(this, args)
    }
    all((_req, res) => answer(res))(app)
  }

describe('a response in one writeHead() call (fork)', () => {
  describe('is the response of the usual way', () => {
    const responses: Record<string, Handler> = {
      text: (_req, res) => res.send('Hello'),
      'text outside ASCII': (_req, res) => res.send('caf\u00e9 \u20ac \u{1f600}'),
      'half a surrogate pair': (_req, res) => res.send('a\ud83d'),
      'long text': (_req, res) => res.send('0123456789'.repeat(20000)),
      'long text outside ASCII': (_req, res) => res.send('\u00e9'.repeat(20000)),
      'an empty string': (_req, res) => res.send(''),
      JSON: (_req, res) => res.json({ hello: 'world' }),
      'JSON outside ASCII': (_req, res) => res.json({ hello: 'w\u00f6rld' }),
      'an object': (_req, res) => res.send({ hello: 'world' }),
      'a 200 set again': (_req, res) => res.status(200).json([]),
      'a 206': (_req, res) => res.status(206).send('part'),
      'a 404': (_req, res) => res.status(404).json({ error: 'no' }),
      'a status without a message': (_req, res) => res.status(999).send('x'),
      'res.sendStatus()': (_req, res) => res.sendStatus(200),
      'res.sendStatus() of an error': (_req, res) => res.sendStatus(404),
      'res.sendStatus() without a message': (_req, res) => res.sendStatus(599),
      'a redirect': (_req, res) => res.redirect('/login'),
      'a redirect with a status': (_req, res) => res.redirect(301, 'https://example.com/a?b=1&c=%20'),
      'a redirect after a status': (_req, res) => res.status(201).redirect('back'),
      'a redirect without a message': (_req, res) => res.redirect(399, '/'),
      'a redirect outside ASCII': (_req, res) => res.redirect('/caf\u00e9/\u20ac?q=<b>"\'&\r\nX-Evil: 1'),
      'a redirect with a message outside ASCII': (_req, res) => {
        const found = http.STATUS_CODES[302]
        http.STATUS_CODES[302] = 'Trouv\u00e9'
        res.redirect('/')
        http.STATUS_CODES[302] = found
      },
      'a header set and removed': (_req, res) => {
        res.set('X-Gone', '1')
        res.removeHeader('X-Gone')
        res.send('Hello')
      },
      'a second answer': (_req, res) => {
        res.send('one')
        assert.throws(() => res.send('two'), { code: 'ERR_HTTP_HEADERS_SENT' })
      }
    }
    for (const [name, handler] of Object.entries(responses)) {
      it(name, () => same(all(handler), true))
      it(name + ', to a POST', () => same(all(handler), true, 'POST / HTTP/1.1\r\n'))
      it(name + ', to a QUERY', () => same(all(handler), true, 'QUERY / HTTP/1.1\r\n'))
      it(name + ', to a HEAD', () => same(all(handler), true, 'HEAD / HTTP/1.1\r\n'))
      it(name + ', without an ETag', () => same((app) => all(handler)(app.disable('etag')), true))
      for (const header of [
        'If-None-Match: *',
        'If-None-Match: "x"',
        'If-Modified-Since: Mon, 28 Dec 2026 10:00:00 GMT'
      ]) {
        it(name + ', to a GET with ' + header, () => same(all(handler), true, GET + header + '\r\n'))
        it(name + ', to a QUERY with ' + header, () =>
          same(all(handler), true, 'QUERY / HTTP/1.1\r\n' + header + '\r\n')
        )
        it(name + ', to a HEAD with ' + header, () => same(all(handler), true, 'HEAD / HTTP/1.1\r\n' + header + '\r\n'))
        it(name + ', without an ETag, with ' + header, () =>
          same((app) => all(handler)(app.disable('etag')), true, GET + header + '\r\n')
        )
      }
    }

    for (const [accept, type] of [
      ['text/html,application/xhtml+xml,*/*;q=0.8', 'text/html; charset=utf-8'],
      ['text/plain', 'text/plain; charset=utf-8'],
      ['text/plain;q=0.5, text/html', 'text/html; charset=utf-8'],
      ['*/*', 'text/plain; charset=utf-8'],
      ['', 'text/plain; charset=utf-8'],
      ['application/json', undefined]
    ] as const) {
      it(`a redirect for Accept: ${accept}`, async () => {
        const redirect = all((_req, res) => res.redirect('/a?b=<i>&c="\'\u00e9'))
        const request = GET + `Accept: ${accept}\r\n`
        await same(redirect, true, request)
        const { answer } = await run(redirect, request)
        assert.strictEqual(answer.logged[0]?.type, type)
        assert.strictEqual(answer.bytes.includes('<i>'), false)
      })
    }

    it('with an ETag for a GET, a HEAD or a QUERY below 300 only', async () => {
      const text = (status: number) => all((_req, res) => res.status(status).send('Hello'))
      for (const [method, status, tag] of [
        ['GET', 200, true],
        ['HEAD', 200, true],
        ['QUERY', 299, true],
        ['HEAD', 404, false],
        ['GET', 300, false],
        ['GET', 404, false],
        ['PUT', 200, false]
      ] as const) {
        const { answer, whole } = await run(text(status), method + ' / HTTP/1.1\r\n')
        assert.strictEqual(whole, true)
        assert.strictEqual(
          answer.bytes.slice(answer.bytes.indexOf('\r\n') + 2),
          'Content-Type: text/html; charset=utf-8\r\nContent-Length: 5\r\n' +
            (tag ? 'ETag: W/"5-9/+ei3uy4Jtwk1pdeF4MxdnQq/A"\r\n' : '') +
            'Connection: close\r\n\r\n' +
            (method === 'HEAD' ? '' : 'Hello'),
          method + ' ' + status
        )
      }
    })
    it('with no ETag for a 300 after another header was set', async () => {
      const { answer, whole } = await run(
        all((_req, res) => res.set('X-Own', '1').status(300).send('Hello')),
        GET
      )
      assert.strictEqual(whole, false)
      assert.deepStrictEqual(answer.logged[0]?.names, ['x-own', 'content-type', 'content-length'])
    })
    it("with a redirect whose body isn't given to an app's own res.end() for a HEAD", async () => {
      const bodies: unknown[] = []
      const redirect = all((_req, res) => {
        const { end } = res
        res.end = function (this: Res, ...args: unknown[]) {
          bodies.push(args[0])
          return end.apply(this, args as [])
        } as Res['end']
        res.redirect('/there')
      })
      for (const method of ['HEAD', 'GET']) await run(redirect, method + ' / HTTP/1.1\r\n')
      assert.deepStrictEqual([bodies[0], typeof bodies[1]], [undefined, 'string'])
    })
    it('with a strong ETag', () =>
      same((app) => all((_req, res) => res.send('Hello'))(app.set('etag', 'strong')), true))
    it('with a 304 for the ETag the client has', async () => {
      const text = all((_req, res) => res.send('Hello'))
      const request = GET + 'If-None-Match: W/"5-9/+ei3uy4Jtwk1pdeF4MxdnQq/A"\r\n'
      await same(text, true, request)
      const { answer } = await run(text, request)
      assert.strictEqual(
        answer.bytes,
        'HTTP/1.1 304 Not Modified\r\nETag: W/"5-9/+ei3uy4Jtwk1pdeF4MxdnQq/A"\r\nConnection: close\r\n\r\n'
      )
      assert.deepStrictEqual(answer.logged[0]?.names, ['etag'])
    })
    it("when the app's req.fresh is true", () =>
      same((app) => {
        // it reads the headers of the response, as Express's own does
        Object.defineProperty(app.request, 'fresh', {
          get(this: express.Request) {
            const res = this.res as Res
            return /^W\//.test(res.get('ETag') as string) && res.hasHeader('Content-Length')
          }
        })
        all((_req, res) => res.send('Hello'))(app)
      }, true))
    it("when the app's req.fresh throws, for the response to the error", async () => {
      const prepare: Prepare = (app) => {
        Object.defineProperty(app.request, 'fresh', {
          get(this: express.Request) {
            if (this.res?.statusCode === 200) throw new Error('no')
            return false
          }
        })
        all((_req, res) => res.send('Hello'))(app)
        app.use(((err, _req, res, _next) => {
          assert.deepStrictEqual(res.getHeaderNames(), [])
          res.status(500).json({ error: err.message })
        }) as express.ErrorRequestHandler)
      }
      const { answer, whole } = await run(prepare, GET)
      assert.strictEqual(
        answer.bytes,
        'HTTP/1.1 500 Internal Server Error\r\nContent-Type: application/json; charset=utf-8\r\n' +
          'Content-Length: 14\r\nConnection: close\r\n\r\n{"error":"no"}'
      )
      assert.strictEqual(whole, true)
    })
    it('to HTTP/1.0', () =>
      same(
        all((_req, res) => res.send('Hello')),
        true,
        'GET / HTTP/1.0\r\n'
      ))
    it('of a mounted app', () =>
      same((app) => {
        const sub = express()
        all((_req, res) => res.json(1))(sub)
        app.use(sub)
      }, true))
  })

  describe('is not used', () => {
    const cases: Record<string, Prepare> = {
      'with a header set before': all((_req, res) => res.set('X-Name', 'a').send('Hello')),
      'with a type set before': all((_req, res) => res.type('txt').send('Hello')),
      'for a Buffer': all((_req, res) => res.send(Buffer.from('Hello'))),
      'without a body': all((_req, res) => res.send()),
      'for JSON of undefined': all((_req, res) => res.json(undefined)),
      'for a status Node refuses': (app) => {
        all((_req, res) => {
          res.statusCode = 1000
          res.send('Hello')
        })(app)
        app.use(((err, _req, res, _next) => {
          res.statusCode = 500
          res.end(err.code)
        }) as express.ErrorRequestHandler)
      },
      'for an informational status': all((_req, res) => {
        res.statusCode = 199
        res.send('Hello')
      }),
      'with a status message': all((_req, res) => {
        res.statusMessage = 'Fine'
        res.send('Hello')
      }),
      'once the headers are sent': all((_req, res) => {
        res.writeHead(202)
        assert.throws(() => res.send('Hello'), { code: 'ERR_HTTP_HEADERS_SENT' })
        res.end()
      }),
      "with the app's own ETag function": (app) =>
        all((_req, res) => res.send('Hello'))(
          app.set('etag', (body: unknown, encoding: unknown) => `"${Buffer.isBuffer(body)} ${encoding}"`)
        ),
      'when res.type is replaced': (app) => {
        app.response.type = function (this: express.Response, type: string) {
          return this.set('Content-Type', 'x/' + type)
        }
        all((_req, res) => res.send('Hello'))(app)
      },
      'when res.set is replaced': (app) => {
        const { set } = app.response
        app.response.set = function (this: express.Response, ...args: unknown[]) {
          this.setHeader('X-Set', String(args[0]))
          return set.apply(this, args as never)
        } as typeof set
        all((_req, res) => res.json(1))(app)
      },
      'for res.sendStatus() with a header set before': all((_req, res) => res.set('X-Name', 'a').sendStatus(200)),
      'for res.sendStatus() when res.type is replaced': replaced('type', (res) => res.sendStatus(200)),
      'for a redirect with a header set before': all((_req, res) => res.set('X-Name', 'a').redirect('/')),
      'for a redirect with a 204': all((_req, res) => res.redirect(204, '/')),
      'for a redirect with a 304': all((_req, res) => res.redirect(304, '/')),
      'for a redirect once the headers are sent': all((_req, res) => {
        res.writeHead(202)
        assert.throws(() => res.redirect('/'), { code: 'ERR_HTTP_HEADERS_SENT' })
        assert.strictEqual(res.statusCode, 202)
        res.end()
      }),
      'for a redirect when req.accepts is replaced': (app) => {
        app.request.accepts = function (this: express.Request) {
          this.res!.set('X-Accepts', '1')
          return 'html'
        } as never
        all((_req, res) => res.redirect('/'))(app)
      },
      ...Object.fromEntries(
        ['format', 'get', 'location', 'send', 'set', 'status', 'vary'].map((name) => [
          `for a redirect when res.${name} is replaced`,
          replaced(name, (res) => res.redirect('/'))
        ])
      ),
      'when res.end is replaced': wrap('end', (res) => res.setHeader('X-Names', res.getHeaderNames())),
      'when res.writeHead is replaced': wrap('writeHead', (res) => res.setHeader('X-Names', res.getHeaderNames())),
      'when res.setHeader is replaced': wrap('setHeader'),
      'when res.getHeader is replaced': wrap('getHeader'),
      'when res.getHeaders is replaced': wrap('getHeaders'),
      'when res.getHeaderNames is replaced': wrap('getHeaderNames'),
      'when res.hasHeader is replaced': wrap('hasHeader')
    }
    for (const [name, prepare] of Object.entries(cases)) it(name, () => same(prepare, false))

    const bodiless = {
      204: 'HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n',
      205: 'HTTP/1.1 205 Reset Content\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
      304: 'HTTP/1.1 304 Not Modified\r\nConnection: close\r\n\r\n'
    }
    for (const [status, bytes] of Object.entries(bodiless)) {
      it('for a ' + status, async () => {
        const { answer, whole } = await run(
          all((_req, res) => res.status(+status).send('dropped')),
          GET
        )
        assert.strictEqual(answer.bytes, bytes)
        assert.strictEqual(whole, false)
      })
    }

    const text = all((_req, res) => res.send('Hello'))
    it('when res.status is replaced, which a 304 calls', () =>
      same(
        (app) => {
          const { status } = app.response
          app.response.status = function (this: express.Response, code: number) {
            this.setHeader('X-Status', String(code))
            return status.call(this, code)
          } as typeof status
          text(app)
        },
        false,
        GET + 'If-None-Match: *\r\n'
      ))

    // Node sends nothing then, and doesn't count the headers as sent
    for (const method of ['send', 'json', 'sendStatus', 'redirect'] as const) {
      it(`for res.${method}() to a client that has left, so a second answer does nothing`, async () => {
        const app = express()
        const { promise, resolve } = Promise.withResolvers<unknown>()
        let client: net.Socket
        app.get('/', (req, res) => {
          res.on('close', () => {
            const answer = () => (method === 'sendStatus' ? res.sendStatus(404) : res[method]('/x'))
            const sent = attempt(() => (answer(), res.headersSent))
            resolve([sent, attempt(() => (answer(), res.type('txt'), res.headersSent))])
          })
          client.destroy()
        })
        const server = app.listen(0, '127.0.0.1', () => {
          const { port } = server.address() as AddressInfo
          client = net.connect(port, '127.0.0.1', () => client.write(GET + 'Host: a\r\n\r\n'))
        })
        try {
          assert.deepStrictEqual(await promise, [false, false])
        } finally {
          server.close()
        }
      })
    }

    it("for a response that isn't Node's", () => {
      const calls: string[] = []
      const req = { method: 'GET', headers: {}, app: express() }
      const res = Object.create(express.response, {
        app: { value: req.app },
        req: { value: req },
        statusCode: { value: 200, writable: true },
        getHeader: { value: () => undefined },
        setHeader: { value: (name: string) => calls.push(name) },
        end: { value: () => calls.push('end') }
      })
      res.send('Hello')
      assert.deepStrictEqual(calls, ['Content-Type', 'Content-Length', 'ETag', 'end'])
    })
  })

  describe("when an agent wrapped Node's methods before Express loaded", () => {
    const file = require.resolve('../lib/whole-response')
    for (const name of ['writeHead', 'end', 'getHeader', 'getHeaderNames', 'getHeaders', 'hasHeader', 'setHeader']) {
      it('is not used with ' + name, () => {
        const prototype = http.ServerResponse.prototype as unknown as Record<string, Function>
        const own = Object.getOwnPropertyDescriptor(prototype, name)
        const method = prototype[name] as Function
        const cached = require.cache[file]
        const req = new http.IncomingMessage(new net.Socket())
        const res = Object.assign(new http.ServerResponse(req), { app: { settings: {} } })
        delete require.cache[file]
        try {
          assert.strictEqual(require(file).canSendWhole(res), true)
          delete require.cache[file]
          prototype[name] = function (this: unknown, ...args: unknown[]) {
            return method.apply(this, args)
          }
          assert.strictEqual(require(file).canSendWhole(res), false)
        } finally {
          if (own) Object.defineProperty(prototype, name, own)
          else delete prototype[name]
          require.cache[file] = cached
        }
      })
    }
  })
})
