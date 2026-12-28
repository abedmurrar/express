// Not from upstream. On a server with Node's `optimizeEmptyRequests` option
// (Node 24.12), a request without a body never emits 'end'. The default 404
// and error pages waited for it, so such a request got no answer at all, on
// Express 5.3.0 too. Node versions without the option ignore it.

import assert from 'node:assert'
import { once } from 'node:events'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import express from '..'

const options = { optimizeEmptyRequests: true } as http.ServerOptions

describe('requests without a body on a server with optimizeEmptyRequests (fork)', function () {
  let agent: http.Agent
  let server: http.Server

  function ask(method: string, path: string, body?: string) {
    return new Promise<[status: number | undefined, text: string]>(function (resolve, reject) {
      const { port } = server.address() as AddressInfo
      const headers = body === undefined ? {} : { 'Content-Type': 'application/json' }
      const req = http.request({ agent, port, method, path, headers }, function (res) {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () => resolve([res.statusCode, text]))
      })
      req.setTimeout(2000, () => req.destroy(new Error(`no answer to ${method} ${path}`)))
      req.on('error', reject)
      req.end(body)
    })
  }

  for (const kind of ['http.createServer(options, app)', 'with app.serverOptions()']) {
    describe(kind, function () {
      beforeEach(async function () {
        const app = express()
        app.set('env', 'test')
        app.use(express.json(), express.urlencoded(), express.text(), express.raw())
        app.use('/files', express.static(path.join(__dirname, 'fixtures')))
        app.get('/error', function () {
          throw Object.assign(new Error('teapot'), { status: 418 })
        })
        app.get('/later', (_req, _res, next) => void setTimeout(next, 5))
        app.all('/body', (req, res) => void res.json({ body: req.body ?? null }))
        agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
        server = http.createServer(kind.startsWith('http') ? options : { ...app.serverOptions(), ...options }, app)
        await once(server.listen(0), 'listening')
      })

      afterEach(async function () {
        agent.destroy()
        server.closeAllConnections()
        await once(server.close(), 'close')
      })

      it('get the 404 page, one after another on a connection', async function () {
        for (const path of ['/missing', '/later', '/missing?again']) {
          const [status, text] = await ask('GET', path)
          assert.strictEqual(status, 404)
          assert.match(text, new RegExp(`Cannot GET ${path.replace(/\?.*/, '')}`))
        }
        assert.deepStrictEqual(await ask('HEAD', '/missing'), [404, ''])
        assert.strictEqual((await ask('DELETE', '/missing'))[0], 404)
      })

      it('get the error page', async function () {
        const [status, text] = await ask('GET', '/error')
        assert.strictEqual(status, 418)
        assert.match(text, /teapot/)
      })

      it('reach handlers, files and body parsers as usual', async function () {
        assert.deepStrictEqual(await ask('GET', '/body'), [200, '{"body":null}'])
        assert.deepStrictEqual(await ask('POST', '/body', '{"a":1}'), [200, '{"body":{"a":1}}'])
        assert.strictEqual((await ask('POST', '/body', '{'))[0], 400)
        assert.strictEqual((await ask('POST', '/missing', '{"a":1}'))[0], 404)
        assert.deepStrictEqual(await ask('GET', '/files/name.txt'), [200, 'tobi'])
        assert.strictEqual((await ask('GET', '/files/missing.txt'))[0], 404)
      })
    })
  }
})
