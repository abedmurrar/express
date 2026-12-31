// Not from upstream (expressjs/express#7625). With "view cache" on, a cached
// view is found again once what it was found with changes: its engine
// (app.engine()), or the "views", "view engine", "view engines" or "view"
// settings. In Express 5.3.0 the cached view kept the old ones.

import assert from 'node:assert'
import path from 'node:path'
import { promisify } from 'node:util'
import express from '..'
import tmpl from './support/tmpl'

const fixtures = path.join(__dirname, 'fixtures')

function createApp() {
  const app = express()
  app.enable('view cache')
  app.set('views', fixtures)
  app.engine('tmpl', tmpl)
  app.locals.user = { name: 'tobi' }
  return app
}

function renderOf(app: express.Application) {
  return promisify(app.render.bind(app)) as (name: string, options?: object) => Promise<string>
}

// the real View, counting the views it makes
function countingView(app: express.Application) {
  const View = app.get('view')
  const counter = { count: 0, View }
  counter.View = class extends View {
    constructor(name: string, options: object) {
      super(name, options)
      counter.count++
    }
  }
  return counter
}

describe('app.render() with "view cache" (fork, #7625)', function () {
  it('uses an engine that app.engine() replaced', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.engine('tmpl', (file, options, done) => done(null, 'first'))
    assert.strictEqual(await render('user.tmpl'), 'first')

    app.engine('tmpl', (file, options, done) => done(null, 'second'))
    assert.strictEqual(await render('user.tmpl'), 'second')
    assert.strictEqual(await render('user.tmpl', { cache: false }), 'second')
  })

  it('looks the view up again in a new "views" folder', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.set('views', path.join(fixtures, 'default_layout'))
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')

    app.set('views', path.join(fixtures, 'local_layout'))
    assert.strictEqual(await render('user.tmpl'), '<span>tobi</span>')
  })

  it('looks the view up again when a "views" array changes in place', async function () {
    const app = createApp()
    const render = renderOf(app)
    const views = [path.join(fixtures, 'default_layout'), path.join(fixtures, 'local_layout')]
    app.set('views', views)
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')

    views.reverse()
    app.set('views', views)
    assert.strictEqual(await render('user.tmpl'), '<span>tobi</span>')
  })

  it('keeps a view found with a "views" array that is set again unchanged', async function () {
    const app = createApp()
    const render = renderOf(app)
    const counter = countingView(app)
    app.set('view', counter.View)
    app.set('views', [path.join(fixtures, 'default_layout'), path.join(fixtures, 'local_layout')])
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')

    app.set('views', [path.join(fixtures, 'default_layout'), path.join(fixtures, 'local_layout')])
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')
    // fewer folders, then one folder as a string: each is looked up again
    app.set('views', [path.join(fixtures, 'default_layout')])
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')
    app.set('views', path.join(fixtures, 'default_layout'))
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')
    assert.strictEqual(counter.count, 3)
  })

  it('uses a new "view engine"', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.engine('ejs', (file, options, done) => done(null, 'ejs'))
    app.set('view engine', 'tmpl')
    assert.strictEqual(await render('user'), '<p>tobi</p>')

    app.set('view engine', 'ejs')
    assert.strictEqual(await render('user'), 'ejs')
  })

  it('uses new "view engines"', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.engine('ejs', (file, options, done) => done(null, 'ejs'))
    app.set('view engines', ['tmpl'])
    assert.strictEqual(await render('user'), '<p>tobi</p>')

    app.set('view engines', ['ejs'])
    assert.strictEqual(await render('user'), 'ejs')
  })

  // 6.x finds the file, and with it the extension, on the first render: the
  // engine is checked for the extension that lookup chose
  it('uses a replaced engine for a view found through "view engines"', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.set('view engines', ['tmpl'])
    assert.strictEqual(await render('user'), '<p>tobi</p>')

    app.engine('tmpl', (file, options, done) => done(null, 'second'))
    assert.strictEqual(await render('user'), 'second')
  })

  it('uses a new "view" class', async function () {
    const app = createApp()
    const render = renderOf(app)
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')

    class Other {
      path = 'other'
      render(options: object, done: (err: Error | null, str?: string) => void) {
        done(null, 'other view')
      }
    }
    app.set('view', Other)
    assert.strictEqual(await render('user.tmpl'), 'other view')
  })

  it("uses a parent app's new engine in a mounted app", async function () {
    const parent = createApp()
    const app = express()
    app.enable('view cache')
    app.set('views', fixtures)
    parent.use('/sub', app)
    const render = renderOf(app)
    parent.engine('tmpl', (file, options, done) => done(null, 'first'))
    assert.strictEqual(await render('user.tmpl'), 'first')

    parent.engine('tmpl', (file, options, done) => done(null, 'second'))
    assert.strictEqual(await render('user.tmpl'), 'second')
  })

  it('keeps using a cached view when nothing it was found with changed', async function () {
    const app = createApp()
    const render = renderOf(app)
    const counter = countingView(app)
    app.set('view', counter.View)
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')
    assert.strictEqual(counter.count, 1)

    // another extension's engine, and a setting views don't use
    app.engine('ejs', (file, options, done) => done(null, 'ejs'))
    app.set('etag', false)
    assert.strictEqual(await render('user.tmpl'), '<p>tobi</p>')
    assert.strictEqual(counter.count, 1)
  })

  it('uses a view put in app.cache by hand as it is', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.cache['user.tmpl'] = {
      path: 'by hand',
      render(options: object, done: (err: Error | null, str?: string) => void) {
        done(null, 'by hand')
      }
    }
    app.engine('tmpl', (file, options, done) => done(null, 'other'))
    assert.strictEqual(await render('user.tmpl'), 'by hand')
  })

  it('gives the callback the error alone when no file is found, as without the cache', async function () {
    const app = createApp()
    for (const cache of [true, false]) {
      const args = await new Promise<unknown[]>((resolve) => {
        app.render('nothing.tmpl', { cache }, (...given) => resolve(given))
      })
      assert.strictEqual(args.length, 1)
      assert.match(String(args[0]), /^Error: Failed to lookup view "nothing\.tmpl"/)
    }
  })

  it('keeps a view whose file was found when its engine fails', async function () {
    const app = createApp()
    const render = renderOf(app)
    const counter = countingView(app)
    app.set('view', counter.View)
    app.engine('tmpl', (file, options: any, done) => (options.fail ? done(new Error('oops')) : done(null, 'fine')))
    await assert.rejects(render('user.tmpl', { fail: true }), /^Error: oops$/)
    assert.strictEqual(await render('user.tmpl'), 'fine')
    assert.strictEqual(counter.count, 1)
  })

  it('calls back on a later tick when the engine of a cached view calls back at once', async function () {
    const app = createApp()
    const render = renderOf(app)
    app.engine('tmpl', (file, options, done) => done(null, 'at once'))
    assert.strictEqual(await render('user.tmpl'), 'at once')

    const order = []
    await new Promise<void>(function (resolve, reject) {
      app.render('user.tmpl', function (err, str) {
        order.push(str)
        err ? reject(err) : resolve()
      })
      order.push('after app.render()')
    })
    assert.deepStrictEqual(order, ['after app.render()', 'at once'])
  })

  it('calls back in the same tick when the engine called back on a later one', async function () {
    const app = createApp()
    const render = renderOf(app)
    const order = []
    app.engine('tmpl', function (file, options, done) {
      setImmediate(function () {
        done(null, 'later')
        order.push('after done()')
      })
    })
    await render('user.tmpl')
    order.length = 0
    await new Promise<void>(function (resolve, reject) {
      app.render('user.tmpl', function (err, str) {
        order.push(str)
        // after the rest of the engine's own tick
        setImmediate(() => (err ? reject(err) : resolve()))
      })
    })
    assert.deepStrictEqual(order, ['later', 'after done()'])
  })
})

describe('View (fork)', function () {
  it('looks a view up again after a lookup that found nothing', async function () {
    const View = express().get('view')
    const view = new View('nothing.tmpl', { root: fixtures, engines: { '.tmpl': tmpl } })
    const render = promisify(view.render.bind(view)) as (options: object) => Promise<string>
    for (let i = 0; i < 2; i++) {
      await assert.rejects(render({}), /^Error: Failed to lookup view "nothing\.tmpl" in views directory /)
      assert.strictEqual(view.path, undefined)
    }

    view.name = 'user.tmpl'
    assert.strictEqual(await render({ user: { name: 'tobi' } }), '<p>tobi</p>')
    assert.strictEqual(view.path, path.join(fixtures, 'user.tmpl'))
  })
})
