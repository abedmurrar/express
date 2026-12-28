// Not from upstream. A server made with http.createServer(app) makes req and res
// with Node's own classes, and app.handle() gives each the app's prototypes. From
// its second request on, the server makes them with the app's classes, as one from
// app.listen() does (adoptServer in src/server-classes.ts).

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import express from '..'

type Express = ReturnType<typeof express>

/** The bytes a server answers with, without the date. */
function bytes(server: http.Server, request: string): Promise<string> {
  const { port } = server.address() as AddressInfo
  return new Promise((resolve, reject) => {
    let text = ''
    const socket = net.connect(port, '127.0.0.1', () => socket.write(request))
    socket.setEncoding('latin1')
    socket.on('data', (chunk) => (text += chunk))
    socket.on('error', reject)
    socket.on('close', () => resolve(text.replace(/^Date: .*\r\n/m, '')))
  })
}

const GET = 'GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'

/**
 * Send three requests to a server, and say who made `req` and `res` of each: the
 * app's classes, Node's, or another one. Read in emit(), as a second listener would
 * change what is tested.
 */
async function makers(server: http.Server, app: Express, send = () => bytes(server, GET)): Promise<string[]> {
  const seen: string[] = []
  const name = (o: object, own: object, node: object) => {
    const proto = Object.getPrototypeOf(o)
    return proto === own ? 'app' : proto === node ? 'node' : 'other'
  }
  const { emit } = server
  server.emit = function (this: http.Server, event: string, ...args: any[]) {
    if (event === 'request') {
      const [req, res] = args
      seen.push(
        `${name(req, app.request, http.IncomingMessage.prototype)} ${name(res, app.response, http.ServerResponse.prototype)}`
      )
    }
    return Reflect.apply(emit, this, [event, ...args])
  } as typeof emit

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    for (let i = 0; i < 3; i++) await send()
  } finally {
    server.close()
  }
  return seen
}

function helloApp(): Express {
  const app = express()
  app.get('/', (req, res) => void res.send(`hello ${req.ip} ${(req.app as unknown) === app}`))
  return app
}

const SWAPPED = ['node node', 'node node', 'node node']

describe('http.createServer(app) (fork)', function () {
  it("makes req and res with the app's classes from the second request on", async function () {
    const app = helloApp()
    assert.deepStrictEqual(await makers(http.createServer(app), app), ['node node', 'app app', 'app app'])
  })

  it('does so for each server of the app', async function () {
    const app = helloApp()
    for (let i = 0; i < 2; i++)
      assert.deepStrictEqual(await makers(http.createServer(app), app), ['node node', 'app app', 'app app'])
  })

  it('does so with https', async function () {
    const app = helloApp()
    const psk = Buffer.alloc(32, 1)
    // TLS with a pre-shared key needs no certificate
    const options = { ciphers: 'PSK-AES128-GCM-SHA256', maxVersion: 'TLSv1.2' } as const
    const server = https.createServer({ ...options, pskCallback: () => psk }, app)
    const send = () =>
      new Promise<void>((resolve, reject) => {
        const { port } = server.address() as AddressInfo
        const tls = { ...options, pskCallback: () => ({ psk, identity: 'x' }), checkServerIdentity: () => undefined }
        https
          .get({ port, host: '127.0.0.1', agent: false, ...tls }, (res) => res.resume().on('end', resolve))
          .on('error', reject)
      })
    assert.deepStrictEqual(await makers(server, app, send as () => Promise<any>), ['node node', 'app app', 'app app'])
  })

  it('gives the same bytes for each request, as Express 5.3.0', async function () {
    const requests = [
      GET,
      GET.replace('/', '/json?a=1&b=2'),
      GET.replace('/', '/nope'),
      GET.replace('/', '/error'),
      GET.replace('/', '/redirect'),
      GET.replace('GET', 'HEAD'),
      'POST /echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: 7\r\n\r\n{"a":1}'
    ]
    const answers = []
    for (const from of ['..', 'express-baseline']) {
      const createApp = require(from) as typeof express
      const app = createApp()
      app.set('env', 'test')
      app.get('/', (req, res) => void res.send('hello'))
      app.get('/json', (req, res) => void res.json({ query: req.query, protocol: req.protocol, host: req.hostname }))
      app.get('/redirect', (req, res) => void res.redirect('/'))
      app.get('/error', () => {
        throw Object.assign(new Error('broken'), { status: 418, expose: true, stack: 'broken' })
      })
      app.post('/echo', createApp.json(), (req, res) => void res.json(req.body))
      const server = http.createServer(app)
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      try {
        for (let round = 0; round < 2; round++) for (const r of requests) answers.push(await bytes(server, r))
      } finally {
        server.close()
      }
    }
    const [first, second, ...upstream] = [0, 1, 2, 3].map((i) =>
      answers.slice(i * requests.length, (i + 1) * requests.length)
    )
    assert.match(first?.[0] ?? '', /^HTTP\/1\.1 200 OK/)
    assert.deepStrictEqual(second, first)
    assert.deepStrictEqual(upstream, [first, first])
  })

  it('follows an app.request and app.response that the app replaces', async function () {
    const app = helloApp()
    const server = http.createServer(app)
    let count = 0
    const send = async () => {
      if (++count === 3) app.request = Object.create(app.request, { ip: { value: 'replaced' } })
      return bytes(server, GET)
    }
    const texts: string[] = []
    await makers(server, app, async () => {
      const text = await send()
      texts.push(text.split('\r\n\r\n')[1] as string)
      return text
    })
    assert.deepStrictEqual(texts, ['hello 127.0.0.1 true', 'hello 127.0.0.1 true', 'hello replaced true'])
  })

  it('leaves a server alone when a function calls the app', async function () {
    const app = helloApp()
    const server = http.createServer((req, res) => app(req, res))
    assert.deepStrictEqual(await makers(server, app), SWAPPED)
  })

  it('leaves a server alone when something else listens to its requests too', async function () {
    const app = helloApp()
    for (const add of ['prependListener', 'on'] as const) {
      const protos: unknown[] = []
      const server = http.createServer(app)
      server[add]('request', (req) => protos.push(Object.getPrototypeOf(req)))
      assert.deepStrictEqual(await makers(server, app), SWAPPED)
      // the app has given req its own prototype by the time the second one is called
      const expected = add === 'on' ? app.request : http.IncomingMessage.prototype
      assert.deepStrictEqual(protos, Array(3).fill(expected))
    }
  })

  it('leaves a server alone whose one listener is another app', async function () {
    const app = helloApp()
    const outer = Object.assign((req: http.IncomingMessage, res: http.ServerResponse) => app(req, res), {})
    const server = http.createServer(outer)
    await makers(server, app)
    server.removeAllListeners('request')
    server.on('request', app)
    assert.deepStrictEqual(await makers(server, app), SWAPPED)
  })

  it('keeps the classes given to createServer()', async function () {
    class Mine extends http.IncomingMessage {}
    class Yours extends http.ServerResponse {}
    const app = helloApp()
    assert.deepStrictEqual(await makers(http.createServer({ IncomingMessage: Mine }, app), app), [
      'other node',
      'other app',
      'other app'
    ])
    assert.deepStrictEqual(await makers(http.createServer({ ServerResponse: Yours }, app), app), [
      'node other',
      'app other',
      'app other'
    ])
  })

  it('answers a made-up request, whose socket has no server', async function () {
    const app = express()
    app.get('/', (req, res) => void res.send('hello'))
    for (const socket of [undefined, new net.Socket(), Object.assign(new net.Socket(), { server: {} })]) {
      const req = new http.IncomingMessage(socket as net.Socket)
      Object.assign(req, { method: 'GET', url: '/' })
      const res = new http.ServerResponse(req)
      const sent = new Promise((resolve) => {
        res.end = function (this: http.ServerResponse, body: unknown) {
          resolve(body)
          return this
        } as typeof res.end
      })
      app(req as express.Request, res as express.Response)
      assert.strictEqual(String(await sent), 'hello')
    }
  })
})
