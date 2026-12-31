// Differential fuzzing against Express 5.3.0 of res.render() and app.render(): random
// view folders, engines, settings and locals, an app inside another, and names that
// are found, missing, in a folder, without an extension or outside of the root. The
// answers must be the same, and so must what the engine and the callback got.
//
// Left out is what the fork does differently on purpose (docs/fork/differences.md):
// extensions in another case, names that end in a dot, settings that change while
// views are cached, options that aren't an object, and rendering after an answer.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import fc from 'fast-check'
import baseline from 'express-baseline'
import ours from '../..'
import { close, onSixX, request, serve } from '../differential/support'
import { FUZZ, timeout } from './support'

const files = [
  ...['outside.t', 'one/page.t', 'one/page.h', 'one/index.t', 'one/admin/index.t', 'one/admin/list.t', 'one/only.h'],
  ...['one/user.profile', 'one/user.profile.t', 'one/dir.t/index.t', 'one/folder.t/x.t', 'one/sp ace.t', 'one/ü.t'],
  ...['one/.hidden.t', 'one/.t', 'one/none', 'two/page.t', 'two/extra.t', 'two/admin.t', 'two/admin/index.t'],
  ...['two/only.t', 'two/index.h', 'two/a.b.c.t', 'two/folder.t', 'sub/page.t', 'sub/own.t']
]
const names = [
  ...['page.t', 'page.h', 'index', 'admin', 'admin/', 'admin/index', 'admin/list', 'admin/list.t', 'only', 'only.h'],
  ...['user.profile', 'user.profile.t', 'dir', 'dir.t', 'folder', 'folder/x', 'sp ace', 'ü', '.hidden', '.t', '', '/'],
  ...['none', 'extra', 'link', 'broken', 'a.b.c', 'a.b.c.t', '../outside', '../outside.t', '../two/extra', './page'],
  ...['admin/../page', '/page', 'ROOT/outside.t', 'ROOT/two/extra', 'missing', 'missing.t', 'page.zz', 'page.fs'],
  ...['own', 'constructor', '__proto__', 'toString', 'page/', 'admin//list']
]
const folders = [
  ...[['one'], ['one'], ['two'], ['one', 'two'], ['two', 'one'], ['none', 'one'], ['one', 'two', 'none'], ['none']],
  ...['one', 'one', 'two', 'one/', 'relative', []]
]

const engines = {
  sync: (file, options, callback) => callback(null, `${file} ${told(options)}`),
  later: (file, options, callback) => setImmediate(() => callback(null, `later ${file} ${told(options)}`)),
  changes(file, options, callback) {
    options.title = 'changed'
    delete options.x
    callback(null, told(options))
  },
  context: (_file, _options, callback) => callback.call({ mine: 1 }, null, 'context'),
  promise: async (_file, _options, callback) => callback(null, 'promise'),
  error: (_file, _options, callback) => callback(new Error('of the engine')),
  text: (_file, _options, callback) => callback('text as an error'),
  throws() {
    throw new Error('thrown by the engine')
  },
  nothing: (_file, _options, callback) => callback(),
  number: (_file, _options, callback) => callback(null, 7),
  object: (_file, _options, callback) => callback(null, { a: 1 }),
  buffer: (_file, _options, callback) => callback(null, Buffer.from('b'))
}

/** What an engine or a callback was given. Without `settings`, which has functions. */
function told(value, depth = 0) {
  if (value instanceof Error) {
    const { view } = value as Error & { view?: Record<string, unknown> }
    const found = view && [view.name, view.ext, view.root, view.path, view.defaultEngine]
    // Node.js adds who required a missing module
    return `${value.name} ${value.message.split('\n')[0]} ${JSON.stringify(found)}`
  }
  if (value === null || typeof value !== 'object') return `${String(value)}:${typeof value}`
  if (value === globalThis) return 'global'
  if (depth > 3) return '…'
  const own = Object.keys(value).filter((key) => key !== 'settings' || depth > 0)
  return `{${own.map((key) => `${key}=${told(value[key], depth + 1)}`)}}`
}

const of = <T>(...options: T[]) => fc.constantFrom<T[]>(...options)
const engine = fc.oneof({ weight: 2, arbitrary: of('sync', 'sync', 'later') }, of(...Object.keys(engines)))
const locals = of<object | undefined>(
  ...[undefined, {}, { title: 'l' }, { title: 'l', x: 1 }, { settings: 1 }, { _locals: { deep: 1 } }, { filename: 'f' }]
)
const settings = fc.record(
  {
    views: of<unknown>(...folders),
    'view engine': of('t', 't', 't', '.t', 'h', 'fs', 'nomod')
  },
  { requiredKeys: ['views'] }
)

const app = fc.record({
  settings: fc.oneof({ weight: 4, arbitrary: settings.map((set) => ({ 'view engine': 't', ...set })) }, settings),
  engines: fc.record({ t: engine, h: engine, '.profile': engine }, { requiredKeys: ['t'] }),
  locals,
  // views are cached by the setting, by a local or by an option, or not at all, and
  // then a setting changes between requests
  cache: of('no', 'setting', 'locals', 'option', 'change', 'change'),
  sub: fc.option(
    fc.record({
      settings: fc.record({ views: of('sub', 'two'), 'view engine': of('t', 'h') }, { requiredKeys: [] }),
      engines: fc.record({ t: engine }, { requiredKeys: [] }),
      locals
    })
  )
})

const sent = fc.record({
  name: fc.oneof({ weight: 1, arbitrary: fc.constant('page') }, { weight: 2, arbitrary: of(...names) }),
  how: of('res', 'res', 'res', 'app', 'req.app'),
  // not one that throws: 6.x can call it after render() has returned, where nothing catches it
  call: of('none', 'none', 'none', 'callback', 'without options'),
  options: of<unknown>(
    ...[undefined, undefined, null, {}, { title: 'o' }, { x: 2 }, { _locals: { title: 'o' } }, { title: undefined }],
    ...[[1, 2], { cache: undefined }, { cache: null }]
  ),
  locals,
  before: of(undefined, undefined, 'type', 'status'),
  inside: fc.boolean(),
  change: fc.tuple(of('views', 'view engine', 'engine', 'none'), of<unknown>(...folders), engine),
  method: of('GET', 'GET', 'GET', 'HEAD')
})

describe('differential fuzzing of views against Express 5.3.0', function () {
  const runs = { seed: FUZZ.seed, numRuns: FUZZ.numRuns }
  this.timeout(timeout(runs.numRuns, 25))
  let dir: string

  before(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'views-'))
    for (const name of files) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
      fs.writeFileSync(path.join(dir, name), name)
    }
    // Windows lets only some users make links
    if (process.platform !== 'win32') {
      fs.symlinkSync(path.join(dir, 'two/extra.t'), path.join(dir, 'one/link.t'))
      fs.symlinkSync('gone', path.join(dir, 'one/broken.t'))
    }
  })

  after(function () {
    fs.rmSync(dir, { recursive: true })
  })

  function root(views) {
    if (views === 'relative') return path.relative(process.cwd(), path.join(dir, 'one'))
    return Array.isArray(views) ? views.map((view) => path.join(dir, view)) : `${dir}/${views}`
  }

  function setup(c, requests, log: string[]) {
    return function (outer, express) {
      function configure(app, { settings, engines: registered, locals }) {
        for (const [name, value] of Object.entries(settings)) app.set(name, name === 'views' ? root(value) : value)
        for (const [ext, name] of Object.entries<string>(registered)) app.engine(ext, engines[name])
        Object.assign(app.locals, locals)
        app.get('/:n', render)
      }

      outer.set('env', 'test')
      outer.disable('x-powered-by')
      if (c.cache === 'setting') outer.enable('view cache')
      if (c.cache === 'locals') outer.locals.cache = true
      configure(outer, c)
      if (c.sub) {
        const sub = express()
        outer.use('/sub', sub)
        configure(sub, c.sub)
      }

      function render(req, res, next) {
        const { name, how, call, options, locals, before, change } = requests[req.params.n]
        const [what, views, engine] = change
        if (c.cache === 'change' && what === 'views') outer.set('views', root(views))
        if (c.cache === 'change' && what === 'view engine') outer.set('view engine', 'h')
        if (c.cache === 'change' && what === 'engine') outer.engine('t', engines[engine])

        Object.assign(res.locals, locals)
        if (before === 'type') res.type('text/x-before')
        if (before === 'status') res.status(202)

        function callback(this: unknown, ...args) {
          log.push(`callback ${told(this)} ${args.map((arg) => told(arg))}`)
          if (!res.headersSent) res.status(args[0] ? 500 : 200).end()
        }

        const given: unknown[] = [name.replace('ROOT', dir)]
        // a copy: 5.3.0 adds `_locals` to it
        const own = options && { ...options }
        if (call !== 'without options') given.push(c.cache === 'option' ? { ...own, cache: true } : own)
        if (how !== 'res' || call !== 'none') given.push(callback)

        try {
          log.push(`returned ${told((how === 'res' ? res : req.app).render(...given))}`)
        } catch (err) {
          log.push(`threw ${told(err)}`)
          if (!res.headersSent) next(err)
        }
      }

      outer.use(function (err, _req, res, _next) {
        log.push(`error ${told(err)}`)
        res.status(500).end()
      })
    }
  }

  async function run(express, c, requests) {
    const log: string[] = []
    const server = await serve(express, setup(c, requests, log))
    const results = []
    for (const [n, { method, inside }] of requests.entries()) {
      const url = `${c.sub && inside ? '/sub' : ''}/${n}`
      const { rawHeaders, ...response } = await request(server, { method, path: url })
      // 6.x looks a view up asynchronously: an error comes after render() has returned
      results.push({ ...response, log: log.splice(0).sort() })
    }
    await close(server)
    return results
  }

  it(`render the same as on Express 5.3.0, for ${runs.numRuns} random apps`, async function () {
    await fc.assert(
      fc.asyncProperty(app, fc.array(sent, { minLength: 6, maxLength: 6 }), async function (c, requests) {
        const [expected, actual] = await Promise.all([run(onSixX(baseline), c, requests), run(ours, c, requests)])
        assert.deepStrictEqual(actual, expected)
      }),
      runs
    )
  })
})
