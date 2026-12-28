// Not in router 2.2.0: layer.handleRequest() reads a handler's length once,
// not for every request. V8 keeps a function's length behind an accessor in
// C++, which even optimized code calls for each read.

import assert from 'node:assert'
import express from '../../'
import Layer from '../../lib/router/lib/layer'
import request from 'supertest'

/** `fn`, counting the reads of its length. */
function counted(fn) {
  const reads = { length: 0 }
  const proxy = new Proxy(fn, {
    get(target, key, receiver) {
      if (key === 'length') reads.length++
      return Reflect.get(target, key, receiver)
    }
  })
  return { proxy, reads }
}

describe("fork: a handler's length is read once", function () {
  it('for a handler of a request, on its first one', function () {
    let runs = 0
    const { proxy, reads } = counted(function (req, res, next) {
      runs++
      next()
    })
    const layer = new Layer('/', { end: false }, proxy)
    assert.strictEqual(reads.length, 0, 'not when it is registered')
    let nexts = 0
    for (let i = 0; i < 3; i++) layer.handleRequest({}, {}, () => nexts++)
    assert.deepStrictEqual([reads.length, runs, nexts], [1, 3, 3])
  })

  it('and never runs an error handler for a request without an error', function () {
    let runs = 0
    const layer = new Layer('/', { end: false }, function (err, req, res, next) {
      runs++
    })
    const args: unknown[][] = []
    for (let i = 0; i < 3; i++) layer.handleRequest({}, {}, (...a) => args.push(a))
    assert.deepStrictEqual([runs, args], [0, [[], [], []]])
  })

  it('again when another handler has taken its place', function () {
    const ran: string[] = []
    const layer = new Layer('/', { end: false }, function first(req, res, next) {
      ran.push('first')
    })
    const next = () => ran.push('next')
    layer.handleRequest({}, {}, next)

    // what monitoring tools do: wrap the handler of a layer that has run
    layer.handle = function errors(err, req, res, next) {
      ran.push('errors')
    }
    layer.handleRequest({}, {}, next)
    layer.handle = function second(req, res) {
      ran.push('second')
    }
    layer.handleRequest({}, {}, next)
    assert.deepStrictEqual(ran, ['first', 'next', 'second'])
  })

  it('for a frozen layer too, and every time for an object that only looks like a layer', function () {
    let runs = 0
    const { proxy, reads } = counted(function (req, res, next) {
      runs++
    })
    const next = () => assert.fail('the handler takes at most three arguments')
    const frozen = Object.freeze(new Layer('/', { end: false }, proxy))
    for (let i = 0; i < 3; i++) frozen.handleRequest({}, {}, next)
    assert.deepStrictEqual([runs, reads.length], [3, 1], 'a frozen layer still remembers')

    for (let i = 0; i < 3; i++) Layer.prototype.handleRequest.call({ handle: proxy }, {}, {}, next)
    assert.deepStrictEqual([runs, reads.length], [6, 4])
  })

  it('for a length set after the handler was registered, before the first request', function () {
    let runs = 0
    const handler = function (...args) {
      runs++
    }
    const layer = new Layer('/', { end: false }, handler)
    Object.defineProperty(handler, 'length', { value: 4 })
    let nexts = 0
    layer.handleRequest({}, {}, () => nexts++)
    assert.deepStrictEqual([runs, nexts], [0, 1])
  })

  it('and router.error() handlers of any length run for errors only', async function () {
    const app = express()
    let errors = 0
    app.error(function (err) {
      errors++
      throw err
    })
    app.get('/ok', (req, res) => res.send('ok'))
    app.get('/fail', () => {
      throw new Error('failed')
    })
    app.error((err, req, res) => res.status(500).send(err.message))
    for (let i = 0; i < 2; i++) {
      await request(app).get('/ok').expect(200, 'ok')
      await request(app).get('/fail').expect(500, 'failed')
    }
    assert.strictEqual(errors, 0, 'registered before the routes, so no error reaches it')
  })

  it('with one handler registered twice, in an app', async function () {
    const app = express()
    let runs = 0
    const both = function (req, res, next) {
      runs++
      next()
    }
    app.use(both)
    app.use('/a', both)
    app.get('/a', (req, res) => res.send(String(runs)))
    await request(app).get('/a').expect(200, '2')
    await request(app).get('/a').expect(200, '4')
  })
})
