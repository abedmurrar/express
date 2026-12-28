// Not in router 2.2.0: a layer lists the names of its path's params on the
// first match only, and the router goes straight on for a layer whose params
// have no router.param() callback.

import assert from 'node:assert'
import express from '../../'
import Layer from '../../lib/router/lib/layer'
import request from 'supertest'

function handle(): void {}

describe('fork: the names of the params are listed once per path', () => {
  // path, then requests that match it
  const PATHS: Array<[path: unknown, ...requests: string[]]> = [
    ['/user/:id', '/user/1', '/user/two'],
    ['/:b/:a', '/1/2', '/3/4'],
    ['/:a/:a', '/1/2', '/3/4'],
    ['/:"10"/:"9"/:x', '/1/2/3', '/4/5/6'],
    ['/:constructor/:__proto__', '/1/2', '/3/4'],
    ['/files/*rest', '/files/a', '/files/a/b/c'],
    ['/a\\:b', '/a:b', '/a:b'],
    ['/a{/:b}', '/a', '/a/1', '/a', '/a/2'],
    ['/:a{/:b}{/:c}', '/1/2/3', '/1', '/1/2', '/1/2/3'],
    [/^\/(?<n>\d+)(?:\/(\w+))?$/, '/1', '/1/b', '/2'],
    [['/a/:x', '/b/:y{/:z}', /^\/c\/(\d+)$/], '/b/1', '/a/1', '/b/1/2', '/c/3', '/a/2', '/b/1'],
    [[['/n/:p', '/m/:q']], '/m/1', '/n/1', '/m/2']
  ]

  for (const [path, ...requests] of PATHS) {
    it(`${String(path)} has the names of the params it matched`, () => {
      const layer = new Layer(path, { end: true }, handle)
      for (const url of requests) {
        assert.strictEqual(layer.match(url), true, url)
        assert.deepStrictEqual(layer.keys, Object.keys(layer.params), url)
      }
    })
  }

  it('lists them on the first match of a path without an optional part', () => {
    const paths = ['/a/:x', '/b/:y', '/c/:z{/:optional}', '/{d}', /^\/e\/(\d+)$/]
    const layer = new Layer(paths, { end: true }, handle)
    assert.deepStrictEqual(layer.paramNames, [null, null, undefined, undefined, undefined])
    layer.match('/b/1')
    assert.deepStrictEqual(layer.paramNames, [null, ['y'], undefined, undefined, undefined])
    for (const url of ['/a/1', '/c/1/2', '/d', '/e/1']) assert.strictEqual(layer.match(url), true, url)
    assert.deepStrictEqual(layer.paramNames, [['x'], ['y'], undefined, undefined, undefined])
    assert.deepStrictEqual(new Layer('/a/:x', { end: true }, handle).paramNames, [null])
    assert.deepStrictEqual(new Layer('/a{/:x}', { end: true }, handle).paramNames, [undefined])
  })

  it('gives each match an array of its own', () => {
    const layer = new Layer('/user/:id', { end: true }, handle)
    for (let i = 0; i < 3; i++) {
      layer.match('/user/1')
      assert.deepStrictEqual(layer.keys, ['id'])
      layer.keys.length = 0
    }
  })

  it('does not learn the names from a param it could not decode', () => {
    const layer = new Layer('/:a/:b', { end: true }, handle)
    assert.throws(() => layer.match('/1/%zz'), /Failed to decode param/)
    assert.strictEqual(layer.match('/1/2'), true)
    assert.deepStrictEqual(layer.keys, ['a', 'b'])
  })
})

describe('fork: a layer whose params have no callback', () => {
  it('runs the callback of any of its params', async () => {
    const calls: string[] = []
    const app = express()
    app.param('c', (_req, _res, next, value, name) => {
      calls.push(`${name}=${String(value)}`)
      next()
    })
    app.get('/:a/:b/:c', (req, res) => void res.json(req.params))
    app.get('/:a/:b', (req, res) => void res.json(req.params))
    assert.deepStrictEqual((await request(app).get('/1/2/3')).body, { a: '1', b: '2', c: '3' })
    assert.deepStrictEqual((await request(app).get('/1/2')).body, { a: '1', b: '2' })
    assert.deepStrictEqual(calls, ['c=3'])
  })

  it('goes straight to the handler without one, and through the callbacks with one', async () => {
    const app = express()
    app.get('/:a/:b', (_req, res) => void res.json(String(new Error('stack').stack).includes('nextParam')))
    assert.strictEqual((await request(app).get('/1/2')).body, false)
    app.param('b', (_req, _res, next) => next())
    assert.strictEqual((await request(app).get('/1/2')).body, true)
  })

  it('runs a callback added after the route has answered', async () => {
    const app = express()
    app.get('/user/:id', (req, res) => void res.json(req.params))
    assert.deepStrictEqual((await request(app).get('/user/1')).body, { id: '1' })
    app.param('id', (_req, res) => void res.status(403).json({ denied: true }))
    assert.strictEqual((await request(app).get('/user/1')).status, 403)
  })

  it('answers for params named as Object.prototype properties', async () => {
    const app = express()
    app.get('/:constructor/:toString', (req, res) => void res.json(Object.keys(req.params)))
    assert.deepStrictEqual((await request(app).get('/1/2')).body, ['constructor', 'toString'])
  })

  it('goes on to the next route, and to a mounted app', async () => {
    const app = express()
    const sub = express()
    sub.get('/:item', (req, res) => void res.json(req.params))
    app.get('/:list/:item', (_req, _res, next) => next())
    app.use('/:list', sub)
    assert.deepStrictEqual((await request(app).get('/a/b')).body, { item: 'b' })
  })
})
