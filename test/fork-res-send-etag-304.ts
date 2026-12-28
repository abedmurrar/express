// 6.x: res.send() makes an ETag only where a 304 can follow (MIGRATING-6.md).
// Which answers those are isn't written here: Express 5.3.0, which sends an
// ETag with every answer, is asked again with that ETag in If-None-Match.

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import baseline from 'express-baseline'
import express from '..'

// 204, 205 and 304 have no body to hash (test/fork-res-send-no-body-etag.ts)
const STATUSES = [200, 201, 206, 299, 300, 400, 404, 500]

async function listen(create: typeof express) {
  const app = create()
  app.use((req, res) => void res.status(Number(req.query['status'])).send('hello'))
  const server = http.createServer(app).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address() as AddressInfo
  return {
    server,
    ask: (method: string, status: number, etag?: string) =>
      new Promise<{ status: number | undefined; etag: string | undefined }>((resolve, reject) => {
        const headers = etag === undefined ? {} : { 'if-none-match': etag }
        http
          .request({ host: '127.0.0.1', port, method, path: '/?status=' + status, headers, agent: false }, (res) => {
            res.resume()
            res.on('end', () => resolve({ status: res.statusCode, etag: res.headers.etag }))
          })
          .on('error', reject)
          .end()
      })
  }
}

describe('res.send(): an ETag where a 304 can follow', () => {
  let theirs: Awaited<ReturnType<typeof listen>>
  let ours: Awaited<ReturnType<typeof listen>>

  before(async () => {
    theirs = await listen(baseline as unknown as typeof express)
    ours = await listen(express)
  })

  after(() => {
    theirs.server.close()
    ours.server.close()
  })

  for (const method of http.METHODS) {
    if (method === 'CONNECT') continue

    it(method, async () => {
      for (const status of STATUSES) {
        const { etag } = await theirs.ask(method, status)
        assert.ok(etag)
        const again = await theirs.ask(method, status, etag)
        const expected = again.status === 304 ? etag : undefined

        assert.deepStrictEqual(await ours.ask(method, status), { status, etag: expected }, `${method} ${status}`)
        assert.deepStrictEqual(await ours.ask(method, status, etag), { status: again.status, etag: expected })
      }
    })
  }

  it('has methods and statuses of both kinds', async () => {
    const statuses: (number | undefined)[] = []
    for (const [method, status] of [
      ['GET', 200],
      ['HEAD', 299],
      ['QUERY', 201],
      ['POST', 200],
      ['GET', 300],
      ['QUERY', 404]
    ] as const) {
      statuses.push((await theirs.ask(method, status, '*')).status)
    }
    assert.deepStrictEqual(statuses, [304, 304, 304, 200, 300, 404])
  })
})
