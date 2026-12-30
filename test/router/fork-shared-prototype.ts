// Not from upstream. Routers inherit from `Router.prototype` itself, and so have
// one hidden class in V8. Router 2.2.0 puts the object that `new Router()` makes in
// between, an empty one for each router, which gives each a class of its own: in an
// app with more than four, V8 then has no fast way to read their properties. An
// app can only tell by Object.getPrototypeOf(). A subclass has to work as before.

import assert from 'node:assert'
import baseline from 'express-baseline'
import express from '../..'

const { Router } = express as any

/** What `router` answers for `GET /`. */
function answer(router): Promise<unknown> {
  return new Promise((resolve) => router({ method: 'GET', url: '/', headers: {} }, { end: resolve }, resolve))
}

describe('the prototype of a router', function () {
  it('is Router.prototype, for every router', function () {
    const app = express()
    for (const router of [Router(), new Router(), Router({ strict: true }), app.router]) {
      assert.strictEqual(Object.getPrototypeOf(router), Router.prototype)
      assert.ok(router instanceof Router)
    }
  })

  for (const [name, { Router }] of Object.entries({ fork: express as any, 'Express 5.3.0': baseline as any })) {
    describe('of a subclass, with ' + name, function () {
      it('is the one of the class', async function () {
        class Named extends Router {
          label = 'field'
          constructor(options?) {
            super(options)
            ;(this as any).options = options
          }
          hello() {
            return (this as any).get('/', (req, res) => res.end('hello ' + this.label))
          }
        }
        const router: any = new Named({ strict: true })
        assert.ok(router instanceof Named && router instanceof Router)
        assert.strictEqual(router.strict, true)
        assert.deepStrictEqual(router.options, { strict: true })
        assert.strictEqual(await answer(router.hello()), 'hello field')
      })

      it('has what an old-style constructor puts on `this`', async function () {
        function Named(this: any) {
          this.before = 1
          const router = Router.call(this)
          this.after = 2
          return router
        }
        Named.prototype = Object.create(Router.prototype)
        Named.prototype.hello = function () {
          return this.get('/', (req, res) => res.end('hello'))
        }
        const router: any = new (Named as any)()
        assert.deepStrictEqual([router instanceof Named, router instanceof Router], [true, true])
        assert.deepStrictEqual([router.before, router.after], [1, 2])
        assert.strictEqual(await answer(router.hello()), 'hello')
      })
    })
  }
})
