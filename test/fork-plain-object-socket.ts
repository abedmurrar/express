import assert from 'node:assert'
import http from 'node:http'

const express = require('..')
const onFinished = require('../lib/on-finished')

// AWS Lambda adapters call the app with a request that came from no socket.
// The one @codegenie/serverless-express 5.0.0 makes has a plain object there,
// without `on`, where on-finished 2.4.2 threw: the adapter then answered 500
// for what should be a 404 or a 415.
describe('a request whose socket is a plain object', () => {
  function createRequest(method: string, url: string, headers = {}, body?: string) {
    const socket = { encrypted: true, readable: true, remoteAddress: '127.0.0.1', destroy() {} }
    const req: any = new http.IncomingMessage(socket as any)
    Object.assign(req, { complete: true, httpVersion: '1.1', method, url, headers })
    req._read = () => {
      if (body) req.push(body)
      req.push(null)
    }
    return req
  }

  /** Calls the app as the adapter does, and gives the status it answers with. */
  function handle(app: any, req: any): Promise<number> {
    return new Promise((resolve, reject) => {
      const res = new http.ServerResponse(req)
      res.end = function end(this: http.ServerResponse) {
        resolve(this.statusCode)
        return this
      } as any
      try {
        app.handle(req, res)
      } catch (err) {
        reject(err)
      }
    })
  }

  function createApp() {
    const app = express()
    app.set('env', 'test')
    app.use(express.json())
    app.post('/', (_req: any, res: any) => res.end())
    app.get('/thrown', () => {
      throw Object.assign(new Error('refused'), { status: 403 })
    })
    return app
  }

  it('should get a 404 for a path without a route', async () => {
    assert.strictEqual(await handle(createApp(), createRequest('GET', '/none')), 404)
  })

  it('should get the status of an error', async () => {
    assert.strictEqual(await handle(createApp(), createRequest('GET', '/thrown')), 403)
  })

  it('should get a 415 for a body that is refused unread', async () => {
    const headers = { 'content-type': 'application/json', 'content-encoding': 'other', 'content-length': '2' }
    assert.strictEqual(await handle(createApp(), createRequest('POST', '/', headers, '{}')), 415)
  })

  it('should call an onFinished listener once, when the request ends', async () => {
    const req = createRequest('GET', '/')
    let calls = 0
    await new Promise<void>((resolve) => {
      onFinished(req, (err: unknown) => {
        assert.strictEqual(err, null)
        calls++
        resolve()
      })
      assert.strictEqual(calls, 0)
      req.resume()
    })
    req.emit('end')
    assert.strictEqual(calls, 1)
  })
})
