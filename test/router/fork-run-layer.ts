// Not in router 2.2.0: next() runs a matched layer without params itself, and
// one with params through a callback made outside next() (runLayer and
// afterParams in src/router/index.ts), so next() allocates no closure. These
// check what 2.2.0's callback did and the move must keep: which error goes on
// when an error handler's param callback fails too, and that a layer with
// params still gets the values it matched after an asynchronous callback.

import assert from 'node:assert'
import Router from '../../lib/router'

function handle(router: InstanceType<typeof Router>, url: string): Promise<unknown> {
  return new Promise((resolve) => {
    router.handle({ url, method: 'GET' } as never, {} as never, resolve)
  })
}

describe('fork: running a matched layer', function () {
  it('keeps the pending error when an error handler with params has a failing param callback', async function () {
    const router = new Router()
    router.param('id', function (req, res, next) {
      next(new Error('param'))
    })
    router.use(function (req, res, next) {
      next(new Error('first'))
    })
    router.use('/:id', function (err: Error, req: unknown, res: unknown, next: (err?: unknown) => void) {
      next(err)
    })
    const err = (await handle(router, '/x')) as Error
    // router 2.2.0 gives the same: next(layerError || err)
    assert.strictEqual(err.message, 'first')
  })

  it('passes a failing param callback on when no error is pending', async function () {
    const router = new Router()
    router.param('id', function (req, res, next) {
      next(new Error('param'))
    })
    router.use('/:id', function (req, res, next) {
      next(new Error('not reached'))
    })
    const err = (await handle(router, '/x')) as Error
    assert.strictEqual(err.message, 'param')
  })

  it('runs a layer with params after an asynchronous param callback, with its own match', async function () {
    const router = new Router()
    const seen: string[] = []
    router.param('id', function (req, res, next, id) {
      setImmediate(next)
      seen.push('param ' + id)
    })
    router.get('/a/:id', function (req: { params: { id: string } }, res: unknown, next: () => void) {
      seen.push('a ' + req.params.id)
      next()
    })
    router.get('/:x/:id', function (req: { params: { id: string; x: string } }, res: unknown, next: () => void) {
      seen.push(req.params.x + ' ' + req.params.id)
      next()
    })
    await handle(router, '/a/7')
    // the param callback runs once per request for the same value
    assert.deepStrictEqual(seen, ['param 7', 'a 7', 'a 7'])
  })
})
