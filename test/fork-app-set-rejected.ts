// Not in Express 5.3.0, which stored a value for "etag", "query parser" or
// "trust proxy" before compiling it, so a value that throws was kept: the
// settings stay as they were.

import assert from 'node:assert'
import express from '..'
import request from 'supertest'

describe('app.set() with a value it rejects (fork)', function () {
  it('keeps "etag" and "etag fn"', function () {
    const app = express()
    app.disable('etag')
    assert.throws(() => app.set('etag', 'invalid'), /unknown value/)
    assert.strictEqual(app.get('etag'), false)
    assert.strictEqual(app.get('etag fn'), undefined)
  })

  it('keeps "query parser" and "query parser fn"', function () {
    const app = express()
    const fn = app.get('query parser fn')
    assert.throws(() => app.set('query parser', 'invalid'), /unknown value/)
    assert.strictEqual(app.get('query parser'), 'simple')
    assert.strictEqual(app.get('query parser fn'), fn)
  })

  it('keeps "trust proxy" and "trust proxy fn"', function () {
    const app = express()
    app.set('trust proxy', 'loopback')
    const fn = app.get('trust proxy fn')
    assert.throws(() => app.set('trust proxy', 'not-an-ip'), /invalid IP address/)
    assert.strictEqual(app.get('trust proxy'), 'loopback')
    assert.strictEqual(app.get('trust proxy fn'), fn)
  })

  it('leaves a mounted app inheriting "trust proxy"', function () {
    const app = express()
    const child = express()
    app.use(child)
    assert.throws(() => child.set('trust proxy', 'not-an-ip'), /invalid IP address/)
    assert.strictEqual(Object.hasOwn(child.settings, 'trust proxy'), false)

    app.set('trust proxy', 'loopback')
    assert.strictEqual(child.get('trust proxy'), 'loopback')
  })

  it('sends no ETag from res.sendFile after a rejected "etag"', async function () {
    const app = express()
    app.disable('etag')
    assert.throws(() => app.set('etag', 'invalid'))
    app.get('/', (req, res) => res.sendFile(__filename))
    const res = await request(app).get('/').expect(200)
    assert.strictEqual(res.headers.etag, undefined)
  })
})
