// Not from upstream. Some requests of a server never reach the app: Node gives them
// to an 'upgrade' (WebSocket), 'connect', 'checkContinue' or 'checkExpectation'
// listener. In Express 5.3.0 such a listener gets Node's own request, and can set
// any property on it. From 5.4.0 to 5.5.11, app.listen() gave it the app's, whose
// getters made `req.query = …` throw in strict mode.

import assert from 'node:assert'
import http from 'node:http'
import net from 'node:net'
import type { AddressInfo, Socket } from 'node:net'
import express from '..'

type Express = ReturnType<typeof express>

const baseline = require('express-baseline') as typeof express

const HEADS = {
  upgrade: 'GET /chat?room=1 HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  connect: 'CONNECT example.com:443 HTTP/1.1\r\nHost: x\r\n\r\n',
  checkContinue: 'POST /up HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nContent-Length: 1\r\n\r\n',
  checkExpectation: 'POST /up HTTP/1.1\r\nHost: x\r\nExpect: other\r\nContent-Length: 1\r\n\r\n'
}

const NAMES = ['query', 'path', 'ip', 'ips', 'host', 'hostname', 'protocol', 'secure', 'subdomains', 'fresh', 'stale']

const SERVERS: Record<string, (app: Express) => http.Server> = {
  'app.listen()': (app) => app.listen(0, '127.0.0.1'),
  'http.createServer(app)': (app) => http.createServer(app).listen(0, '127.0.0.1'),
  'app.serverOptions()': (app) => http.createServer(app.serverOptions?.() ?? {}, app).listen(0, '127.0.0.1')
}

function helloApp(create: typeof express): Express {
  const app = create()
  app.get('/', (req, res) => void res.send(`hello ${req.path}`))
  return app
}

function hello(server: http.Server): Promise<string> {
  const { port } = server.address() as AddressInfo
  return new Promise((resolve, reject) => {
    const req = http.get({ port, host: '127.0.0.1', agent: false }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => (text += chunk))
      res.on('end', () => resolve(text))
    })
    req.on('error', reject)
  })
}

/** What an `event` listener sees on its request, and what it can set there. */
async function look(app: Express, make: (app: Express) => http.Server, event: keyof typeof HEADS) {
  const server = make(app)
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    // two, as a server made with http.createServer(app) changes after its first
    const before = [await hello(server), await hello(server)]
    const seen = await new Promise((resolve, reject) => {
      server.on(event, (req: any, to: Socket | http.ServerResponse) => {
        const found = NAMES.filter((name) => name in req)
        try {
          for (const name of NAMES) req[name] = 'mine'
          resolve({ found, set: NAMES.filter((name) => req[name] === 'mine'), node: req.constructor.name })
        } catch (err) {
          reject(err)
        }
        to.end()
      })
      const { port } = server.address() as AddressInfo
      const socket = net.connect(port, '127.0.0.1', () => socket.end(HEADS[event]))
      socket.on('error', reject)
      socket.resume()
    })
    return { before, seen, after: await hello(server) }
  } finally {
    server.close()
  }
}

describe('requests that never reach the app (fork)', function () {
  for (const [name, make] of Object.entries(SERVERS)) {
    for (const event of Object.keys(HEADS) as (keyof typeof HEADS)[]) {
      it(`are Node's own in ${event} listeners on ${name}, as in Express 5.3.0`, async function () {
        const got = await look(helloApp(express), make, event)
        assert.deepStrictEqual(got.seen, { found: [], set: NAMES, node: 'IncomingMessage' })
        assert.deepStrictEqual(got, await look(helloApp(baseline), make, event))
        assert.deepStrictEqual(got.before, ['hello /', 'hello /'])
        assert.strictEqual(got.after, 'hello /')
      })
    }
  }

  it("are Node's own with an app.request that the app replaced", async function () {
    const app = helloApp(express)
    app.request = Object.create(app.request)
    const got = await look(app, SERVERS['app.listen()'] as (app: Express) => http.Server, 'upgrade')
    assert.deepStrictEqual(got.seen, { found: [], set: NAMES, node: 'IncomingMessage' })
    assert.strictEqual(got.after, 'hello /')
  })

  it('can be made without a socket, or with one that is no server\u2019s', function () {
    const app = helloApp(express)
    const { IncomingMessage } = app.serverOptions()
    for (const socket of [undefined, new net.Socket()]) {
      const req = new (IncomingMessage as unknown as new (socket?: net.Socket) => http.IncomingMessage)(socket)
      assert.strictEqual(Object.getPrototypeOf(req), app.request)
      assert.strictEqual(req.socket, socket)
    }
  })

  // Node 22.21 and 24.9 added the option, and @types/node doesn't have it yet
  const asks = 'shouldUpgradeCallback' in http.createServer()

  it("leave the server's other requests the app's from the start, where Node asks before an upgrade", async function () {
    for (const make of Object.values(SERVERS)) {
      const app = helloApp(express)
      const server = make(app).on('upgrade', (_req, socket) => socket.destroy())
      await new Promise((resolve) => server.once('listening', resolve))
      try {
        await hello(server)
        const protos: unknown[] = []
        server.prependListener('request', (req) => protos.push(Object.getPrototypeOf(req)))
        assert.strictEqual(await hello(server), 'hello /')
        assert.deepStrictEqual(protos, [asks ? app.request : http.IncomingMessage.prototype])
      } finally {
        server.close()
      }
    }
  })

  it("change the server's shouldUpgradeCallback once, and only for a server that has an upgrade listener", async function () {
    const app = helloApp(express)
    const server = http.createServer(app.serverOptions(), app).listen(0, '127.0.0.1') as http.Server & {
      shouldUpgradeCallback?: unknown
    }
    await new Promise((resolve) => server.once('listening', resolve))
    try {
      const own = server.shouldUpgradeCallback
      await hello(server)
      assert.strictEqual(server.shouldUpgradeCallback, own)

      server.on('upgrade', (_req, socket) => socket.destroy())
      await hello(server)
      const changed = server.shouldUpgradeCallback
      assert.strictEqual(changed === own, !asks)
      await hello(server)
      assert.strictEqual(server.shouldUpgradeCallback, changed)
    } finally {
      server.close()
    }
  })

  it("leave the server's other requests Node's own until the app gets them, where Node doesn't ask", async function () {
    const app = helloApp(express)
    const server = app.listen(0, '127.0.0.1').on('upgrade', (_req, socket) => socket.destroy())
    await new Promise((resolve) => server.once('listening', resolve))
    // as on Node 22.20
    Object.assign(server, { shouldUpgradeCallback: undefined })
    const protos: unknown[] = []
    server.prependListener('request', (req) => protos.push(Object.getPrototypeOf(req)))
    try {
      assert.strictEqual(await hello(server), 'hello /')
      assert.deepStrictEqual(protos, [http.IncomingMessage.prototype])
    } finally {
      server.close()
    }
  })

  it('go to the app when shouldUpgradeCallback says no, as in Express 5.3.0', async function () {
    if (!asks) return
    for (const create of [express, baseline]) {
      const app = create()
      app.get('/chat', (req, res) => void res.json([req.query, req.app === app]))
      const calls: unknown[] = []
      const server = http.createServer(
        {
          shouldUpgradeCallback(this: http.Server, req: http.IncomingMessage) {
            calls.push([this === server, req.url, Object.getPrototypeOf(req) === http.IncomingMessage.prototype])
            return req.url === '/yes'
          }
        } as http.ServerOptions,
        app
      )
      server.on('upgrade', (req: any, socket) => {
        req.query = 'mine'
        calls.push([req.url, req.query])
        socket.end('done')
      })
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const ask = (path: string) =>
        new Promise<string>((resolve, reject) => {
          const { port } = server.address() as AddressInfo
          let text = ''
          const socket = net.connect(port, '127.0.0.1', () =>
            socket.write(HEADS.upgrade.replace('/chat?room=1', path).replace('Upgrade: websocket', 'Upgrade: x'))
          )
          socket.setEncoding('utf8')
          socket.on('data', (chunk: string) => {
            text += chunk
            if (/done$|\]$/.test(text)) socket.destroy()
          })
          socket.on('error', reject)
          socket.on('close', () => resolve(text))
        })
      try {
        await hello(server)
        assert.match(await ask('/chat?room=1'), /^HTTP\/1\.1 200 OK[^]*\[\{"room":"1"\},true\]$/)
        assert.strictEqual(await ask('/yes'), 'done')
        assert.deepStrictEqual(
          calls.map((call) => (call as unknown[]).slice(0, 2)),
          [
            [true, '/chat?room=1'],
            [true, '/yes'],
            ['/yes', 'mine']
          ]
        )
      } finally {
        server.close()
      }
    }
  })
})
