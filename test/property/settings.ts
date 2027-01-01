// Settings, and apps inside apps: a random list of steps creates apps, mounts them,
// changes settings, engines, locals and what every request or response of an app has,
// and sends requests in between. After each step every app must have the same settings
// as on Express 5.3.0, and each answer must be the same, as it depends on the settings
// of the app that gives it at that moment.

import assert from 'node:assert'
import path from 'node:path'
import fc from 'fast-check'
import express from '../../'
import baseline from 'express-baseline'
import { normaliseBody } from '../differential/support'
import { addLine, FUZZ, listen, timeout } from './support'

const APPS = 4

// the values that a setting is for, by its name
const VALUES: Record<string, unknown[]> = {
  etag: [true, false, 'weak', 'strong', () => '"own"', 'other'],
  'trust proxy': [true, false, 'loopback', '127.0.0.1, 10.0.0.0/8', ['loopback', '10.0.0.1'], () => true, 'bad'],
  'query parser': [true, false, 'simple', 'extended', (text: string) => ({ text }), 'other'],
  'subdomain offset': [0, 1, 2, 3, -1, '1'],
  'json spaces': [0, 2, '\t', 'x'],
  'json escape': [true, false],
  'json replacer': [['a', 'list'], (_key: string, value: unknown) => (value === 1 ? 'one' : value), null],
  'jsonp callback name': ['callback', 'cb', 'x', ''],
  env: ['test', 'production', 'development'],
  'view cache': [true, false],
  'view engine': ['one', 'two', '.one'],
  views: ['/views', ['/views', '/other']],
  'etag fn': [undefined, () => '"fn"'],
  'query parser fn': [undefined, () => ({ fn: 1 })],
  'trust proxy fn': [() => true, () => false],
  mine: ['a', 0, {}]
}
const NAMES = Object.keys(VALUES)
const ODD = [undefined, null, '', 0, Number.NaN]
// not with "trust proxy fn": without a function for it, req.ip throws on both, for good;
// nor with "trust proxy", which takes no hop count on 6.x
const oddFor = (name: string) => (name.startsWith('trust proxy') ? VALUES[name] : ODD)

const app = fc.nat(APPS - 1)
const setting = fc.constantFrom(...NAMES)
const set = setting.chain((name) =>
  fc.record({
    step: fc.constant('set'),
    app,
    name: fc.constant(name),
    value: fc.oneof(
      { weight: 6, arbitrary: fc.constantFrom(...VALUES[name]) },
      { weight: 1, arbitrary: fc.constantFrom(...oddFor(name)) }
    )
  })
)
const mountAt = fc.constantFrom<any>(undefined, '/in', '/in', '/', ['/in', '/other'], '/:p', '/in/')
const kinds: { weight: number; arbitrary: fc.Arbitrary<any> }[] = [
  { weight: 8, arbitrary: set },
  {
    weight: 2,
    arbitrary: fc.record({
      step: fc.constantFrom('enable', 'disable'),
      app,
      name: fc.constantFrom(...NAMES.slice(0, -3))
    })
  },
  {
    weight: 1,
    arbitrary: fc.record({
      step: fc.constantFrom('write', 'delete'),
      app,
      name: fc.constantFrom('mine', 'json spaces', 'subdomain offset', 'jsonp callback name')
    })
  },
  {
    weight: 5,
    arbitrary: fc.record({ step: fc.constantFrom('mount', 'mount', 'mount', 'router'), app, other: app, at: mountAt })
  },
  {
    weight: 1,
    arbitrary: fc.record({
      step: fc.constantFrom('engine', 'locals', 'on mount'),
      app,
      name: fc.constantFrom('one', 'two')
    })
  },
  { weight: 2, arbitrary: fc.record({ step: fc.constantFrom('req', 'res', 'own ip', 'own send'), app }) },
  { weight: 1, arbitrary: fc.record({ step: fc.constant('route'), app }) },
  {
    weight: 3,
    arbitrary: fc.record({
      step: fc.constant('render'),
      app,
      name: fc.constantFrom('page', 'page', 'page.two'),
      options: fc.constantFrom({}, { cache: true }, { cache: true }, { mine: 'option', _locals: { two: 'local' } }),
      // what changes before it is rendered once more
      change: fc.constantFrom('nothing', 'views', 'view engine', 'engine')
    })
  },
  {
    weight: 7,
    arbitrary: fc.record({
      step: fc.constant('request'),
      app,
      // of the app itself, at the outermost app around it, or at any
      outermost: fc.constantFrom(true, true, true, false),
      path: fc.constantFrom('/see', '/see', '/see', '/SEE', '/see/', '/in/see', '/none'),
      query: fc.constantFrom('', '?a=1&b[c]=2', '?callback=f&cb=g', '?x=h&a=1&a=2'),
      how: fc.constantFrom('send', 'json', 'jsonp', 'render', 'next', 'next', 'next', 'error'),
      forwarded: fc.constantFrom('', '10.0.0.1', '8.8.8.8, 10.0.0.1', '1.1.1.1, 8.8.8.8')
    })
  }
]
const steps = fc.array(fc.oneof(...kinds), { minLength: 6, maxLength: 30, size: 'max' })

/** The names in `object`, with those it has from an outer app. */
function names(object: object): string[] {
  const all: string[] = []
  for (const name in object) all.push(name)
  return all
}

/**
 * `app` for a router of Express 5.3.0, which leaves the request with that app after it
 * called next(). The fork gives it back to the outer app (docs/fork/differences.md).
 */
const givingBack = (app) => (req, res, next) => {
  const [reqProto, resProto] = [Object.getPrototypeOf(req), Object.getPrototypeOf(res)]
  app(req, res, (err) => {
    Object.setPrototypeOf(req, reqProto)
    Object.setPrototypeOf(res, resProto)
    next(err)
  })
}

// the settings for the routers, the same for all apps, as an app inside another takes the
// outer one's on 6.x (MIGRATING-6.md), and which apps have their route from the start,
// before any app is mounted on them
const starts = fc.record({
  strict: fc.boolean(),
  caseSensitive: fc.boolean(),
  routed: fc.array(fc.constantFrom(true, true, true, false), { minLength: APPS, maxLength: APPS })
})

/** What `value` is, for two apps that have functions of their own for the same setting. */
function about(name: string, value: any): unknown {
  if (typeof value !== 'function') return value
  if (name === 'trust proxy fn') return ['127.0.0.1', '10.0.0.1', '8.8.8.8'].map((ip, i) => Boolean(value(ip, i)))
  if (name === 'etag fn') return value('text', 'utf8')
  if (name === 'query parser fn') return { ...value('a=1&b[c]=2&a=3') }
  return `a function of ${value.length}`
}

/**
 * One server, with one connection, for all the apps of a copy of Express: a server and a
 * connection for each would use up the machine's ports.
 */
async function serveAll() {
  let app
  const server = await listen((req, res) => app(req, res))
  return {
    close: server.close,
    async ask(asked, path: string, headers: Record<string, string>) {
      app = asked
      const answer = await server.request({ path, headers })
      const body = normaliseBody(answer.body.toString())
      delete answer.headers.date
      // that of an error page counts the stack trace, which has the files of each copy
      if (answer.status === 500) delete answer.headers['content-length']
      return [answer.status, answer.headers, body]
    }
  }
}

async function run(express, server, list, first) {
  const log: unknown[] = []
  let how = ''
  const apps = Array.from({ length: APPS }, (_, n) => {
    const app = express()
    app.set('env', 'test')
    app.set('views', '/views')
    app.nr = n
    // 5.3.0 keeps a view after the settings that it was made with have changed, the fork
    // makes a new one (docs/fork/differences.md)
    if (express === baseline) {
      // 6.x doesn't have this setting
      delete app.settings['x-powered-by']
      const { render } = app
      app.render = function (...args) {
        app.cache = Object.create(null)
        return render.apply(this, args)
      }
    }
    return app
  })

  // a view that is always there, whose text says what it was made with
  function View(this: any, name: string, options) {
    const { defaultEngine, root, engines } = options
    const ext = path.extname(name) || `.${defaultEngine}`.replace('..', '.')
    const engine = engines[ext]?.(name, {}, (_err, text) => text)
    this.name = name
    // as Express's own class has it: the fork compares the engine for it
    this.ext = ext
    this.path = JSON.stringify([name, defaultEngine, root, ext, engine])
  }
  View.prototype.render = function (options, callback) {
    const { settings, _locals, cache, ...rest } = options
    callback(null, JSON.stringify([this.path, cache, settings.mine, { ..._locals }, rest]))
  }

  const see = (req, res, next) => {
    const seen = {
      app: req.app.nr,
      same: res.app === req.app && req.app.locals.settings === req.app.settings,
      base: req.baseUrl,
      query: { ...req.query },
      ip: req.ip,
      ips: req.ips,
      from: [req.protocol, req.secure, req.hostname, req.host, req.subdomains],
      own: [req.own, res.own],
      fresh: req.fresh
    }
    addLine(log, seen)
    if (how === 'send') res.send(`from ${req.app.nr}`)
    else if (how === 'json') res.json({ a: 1, list: ['<&>'], b: 2 })
    else if (how === 'jsonp') res.jsonp({ a: 1, list: ['<&>'] })
    else if (how === 'render') res.render('page')
    else if (how === 'error') next(new Error('from a handler'))
    else next()
  }
  const passed = (req, _res, next) => {
    addLine(log, ['after', req.app.nr, req.baseUrl, req.ip, req.own])
    next()
  }

  let engines = 0
  function addEngine(app, name: string): void {
    const text = `${name} ${engines++} of ${app.nr}`
    app.engine(name, (_path, _options, callback) => callback(null, text))
  }
  function render(app, { name, options }): Promise<void> {
    return new Promise((resolve) => {
      const done = (err, text?: string) => {
        log.push(['rendered', err?.message.split('\n')[0], text])
        resolve()
      }
      // an error before the view is rendered is thrown by 5.3.0, and goes to the callback
      // on 6.x (MIGRATING-6.md)
      try {
        app.render(name, { ...options }, done)
      } catch (err) {
        done(err)
      }
    })
  }
  function route(app): void {
    app.set('view', View)
    app.get('/see', see)
    app.use(passed)
  }
  // an app inside another answers only what comes past the outer app's own route
  for (const app of apps) {
    const { strict, caseSensitive, routed } = first
    if (strict) app.enable('strict routing')
    if (caseSensitive) app.enable('case sensitive routing')
    if (routed[app.nr]) route(app)
  }

  const inside = (outer, inner): boolean => outer === inner || inner.holds?.some((app) => inside(outer, app))

  for (const s of list) {
    const app = apps[s.app]
    try {
      if (s.step === 'set') {
        const before = Object.getOwnPropertyDescriptor(app.settings, s.name)
        try {
          app.set(s.name, s.value)
        } catch (err) {
          // 5.3.0 keeps a value it has refused, the fork doesn't (docs/fork/differences.md)
          if (express === baseline && before) app.settings[s.name] = before.value
          else if (express === baseline) delete app.settings[s.name]
          throw err
        }
      } else if (s.step === 'enable' || s.step === 'disable') app[s.step](s.name)
      else if (s.step === 'write') app.settings[s.name] = 'x'
      else if (s.step === 'delete') delete app.settings[s.name]
      else if (s.step === 'engine') addEngine(app, s.name)
      else if (s.step === 'locals') app.locals[s.name] = app.nr
      else if (s.step === 'on mount')
        app.on('mount', (parent) => log.push(['mounted', app.nr, parent.nr, app.get('mine')]))
      else if (s.step === 'req') app.request.own = `req ${app.nr}`
      else if (s.step === 'res') app.response.own = `res ${app.nr}`
      else if (s.step === 'own ip') {
        Object.defineProperty(app.request, 'ip', { configurable: true, get: () => `own ${app.nr}` })
      } else if (s.step === 'own send') {
        const { send } = app.response
        app.response.send = function (body) {
          log.push(['send', app.nr])
          return send.call(this, body)
        }
      } else if (s.step === 'route') {
        route(app)
      } else if (s.step === 'render') {
        await render(app, s)
        if (s.change === 'engine') addEngine(app, 'two')
        else if (s.change !== 'nothing') app.set(s.change, s.change === 'views' ? ['/new'] : 'two')
        await render(app, s)
      } else if (s.step === 'mount' || s.step === 'router') {
        const other = apps[s.other]
        // an app inside itself never ends
        if (inside(app, other)) continue
        ;(app.holds ??= []).push(other)
        other.outer = { app, at: [s.at ?? ''].flat()[0].replace(':p', 'in').replace(/\/$/, '') }
        const at = s.at === undefined ? [] : [s.at]
        if (s.step === 'mount') app.use(...at, other)
        else app.use(express.Router().use(...at, express === baseline ? givingBack(other) : other))
      } else {
        how = s.how
        let asked = app
        let path = s.path + s.query
        while (s.outermost && asked.outer) {
          path = asked.outer.at + path
          asked = asked.outer.app
        }
        const headers: Record<string, string> = { host: 'a.b.example.com:80' }
        if (s.forwarded) {
          headers['x-forwarded-for'] = s.forwarded
          headers['x-forwarded-proto'] = 'https'
          headers['x-forwarded-host'] = 'x.y.example.org'
        }
        log.push(await server.ask(asked, path, headers))
      }
    } catch (err) {
      // without the files that required a module, which each copy has its own of
      log.push([s.step, err.message.split('\n')[0]])
    }

    for (const app of apps) {
      const settings = NAMES.map((name) => about(name, app.get(name)))
      const { mountpath, parent, engines, locals } = app
      // 5.3.0 has two slashes between two mount paths, and one at the end for an app
      // mounted at "/" (docs/fork/differences.md)
      const path = app
        .path()
        .replace(/\/{2,}/g, '/')
        .replace(/\/$/, '')
      log.push([
        settings,
        Object.keys(app.settings),
        path,
        mountpath,
        parent?.nr,
        names(engines),
        { ...locals, settings: 0 }
      ])
    }
  }
  return log
}

// 6.x changes an inner app's prototypes only when it has something of its own, which
// fewer lists have
const RUNS = FUZZ.numRuns * 2

describe('property: settings, and apps inside apps', function () {
  this.timeout(timeout(RUNS, 40))

  it('are the same as on Express 5.3.0 after each step, for ' + RUNS + ' random lists', async function () {
    const { error } = console
    console.error = () => {}
    const [theirs, ours] = await Promise.all([serveAll(), serveAll()])
    try {
      await fc.assert(
        fc.asyncProperty(steps, starts, async function (list, first) {
          const [expected, actual] = await Promise.all([
            run(baseline, theirs, list, first),
            run(express, ours, list, first)
          ])
          // the first difference, rather than one of two long lists
          for (const [n, one] of expected.entries()) assert.deepStrictEqual(actual[n], one)
          assert.strictEqual(actual.length, expected.length)
        }),
        { ...FUZZ, numRuns: RUNS }
      )
    } finally {
      console.error = error
      await Promise.all([theirs.close(), ours.close()])
    }
  })
})
