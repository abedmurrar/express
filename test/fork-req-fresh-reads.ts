// Not in Express 5.3.0: req.fresh reads the response's ETag and Last-Modified
// only when the request has a conditional header, since fresh() is false
// without one whatever they are. Most requests have none, and res.send reads
// req.fresh on every response.

import assert from 'node:assert'
import express from '../'
import request from 'supertest'

function createApp() {
  const app = express()
  const reads: string[] = []
  app.use((req, res, next) => {
    const get = res.get
    res.get = function (field) {
      reads.push(field.toLowerCase())
      return get.call(this, field)
    } as typeof res.get
    next()
  })
  app.get('/', (req, res) => {
    res.set('Last-Modified', 'Tue, 22 Dec 2026 10:00:00 GMT')
    res.send('hello')
  })
  return { app, reads }
}

function validatorReads(reads: string[]) {
  return reads.filter((name) => name === 'etag' || name === 'last-modified')
}

describe('fork: req.fresh reads the response only for a conditional request', function () {
  it('reads neither validator without a conditional header', async function () {
    const { app, reads } = createApp()
    await request(app).get('/').expect(200, 'hello')
    // res.send's own ETag check, before it makes one
    assert.deepStrictEqual(validatorReads(reads), ['etag'])
  })

  it('reads both with If-None-Match, and answers 304 when it matches', async function () {
    const { app, reads } = createApp()
    const first = await request(app).get('/').expect(200)
    reads.length = 0
    await request(app).get('/').set('If-None-Match', first.headers.etag).expect(304)
    assert.deepStrictEqual(validatorReads(reads), ['etag', 'etag', 'last-modified'])
  })

  it('reads both with If-Modified-Since, and answers 304 when not modified since', async function () {
    const { app, reads } = createApp()
    await request(app).get('/').set('If-Modified-Since', 'Wed, 23 Dec 2026 10:00:00 GMT').expect(304)
    assert.deepStrictEqual(validatorReads(reads), ['etag', 'etag', 'last-modified'])
    reads.length = 0
    await request(app).get('/').set('If-Modified-Since', 'Mon, 21 Dec 2026 10:00:00 GMT').expect(200, 'hello')
  })

  it('answers as before for an empty conditional header and for Cache-Control: no-cache', async function () {
    const { app } = createApp()
    await request(app).get('/').set('If-None-Match', '').expect(200, 'hello')
    await request(app).get('/').set('If-None-Match', '*').expect(304)
    await request(app).get('/').set('If-None-Match', '*').set('Cache-Control', 'no-cache').expect(200, 'hello')
  })

  it('is false without a conditional header when read directly', async function () {
    const app = express()
    app.get('/', (req, res) => {
      res.set('ETag', '"x"')
      res.json([req.fresh, req.stale])
    })
    await request(app).get('/').expect(200, [false, true])
    await request(app).get('/').set('If-None-Match', '"x"').expect(304)
  })
})
