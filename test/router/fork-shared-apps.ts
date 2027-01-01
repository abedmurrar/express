// Not from upstream. Express apps mounted at the same path, as in
// `app.use('/api', usersApp)` and `app.use('/api', postsApp)`, are skipped like
// routers (test/router/fork-shared-mounts.ts) when they have no route for a
// request. Going into one changes the prototypes of `req` and `res` twice, and
// leaves `X-Powered-By` behind. So random apps run next to the same ones made
// with Express 5.3.0, and each rule has a test of its own.

import assert from 'node:assert'
import fc from 'fast-check'
import baseline from 'express-baseline'
import express from '../..'
import { check, timeout } from '../property/support'

const http = require('node:http')
const { PassThrough } = require('node:stream')

const { PROPERTY_RUNS } = process.env
const RUNS = PROPERTY_RUNS ? Number(PROPERTY_RUNS) : 300

type Answer = { status: number; headers: object; body: string; trace: string[]; entered: number }

/** What `app` answers, and how many mounted apps the request went into. */
function ask(app, url: string, method = 'GET'): Promise<Answer> {
  return new Promise(function (resolve) {
    const req = new http.IncomingMessage(new PassThrough())
    Object.assign(req, { method, url, headers: {}, complete: true, trace: [] })
    req.push(null)
    const res = new http.ServerResponse(req)
    // each app sets it once, as it starts
    let entered = 0
    let its: unknown
    Object.defineProperty(req, 'res', {
      get: () => its,
      set(value) {
        entered++
        its = value
      }
    })
    let body = ''
    res.end = function (chunk) {
      body += chunk ?? ''
      resolve({ status: res.statusCode, headers: res.getHeaders(), body, trace: req.trace, entered: entered - 1 })
    }
    app(req, res)
  })
}

const entered = async (app, url, method?) => (await ask(app, url, method)).entered

function record(name, app) {
  return function (req, res, next) {
    const state = [req.app === app, Object.getPrototypeOf(req) === app.request, typeof res.locals]
    const header = String(res.getHeader('X-Powered-By'))
    req.trace.push([name, req.method, req.baseUrl, req.url, JSON.stringify(req.params), ...state, header].join(' '))
    next()
  }
}

function create(lib: any = express) {
  const app = lib()
  app.set('env', 'test')
  return app
}

/** Apps `a`, `b` and `c` at `path`, each with a route for its own name. */
function mount(app, path = '/api', lib: any = express) {
  return ['a', 'b', 'c'].map(function (name) {
    const sub = lib()
    sub.get('/' + name, (req, res) => void res.end(name))
    app.use(path, sub)
    return sub
  })
}

/** Whether 5.3.0 answers `requests` to the app that `prepare` sets up as we do, and what we answer. */
async function same(prepare: (app, lib) => void, requests: Array<[string, string?]>): Promise<Answer[]> {
  const answers: Answer[] = []
  const theirs = create(baseline)
  const ours = create()
  prepare(theirs, baseline)
  prepare(ours, express)

  for (const [url, method] of requests) {
    const { entered: _, ...expected } = await ask(theirs, url, method)
    const { entered, ...actual } = await ask(ours, url, method)
    assert.deepStrictEqual(actual, expected, `${method ?? 'GET'} ${url}`)
    answers.push({ ...actual, entered })
  }

  return answers
}

describe('apps mounted at the same path', function () {
  it('answer as in 5.3.0, for random apps', async function () {
    timeout(this, 60000)
    const route = fc.record({
      method: fc.constantFrom('get', 'get', 'post', 'all'),
      path: fc.constantFrom('/', '/a', '/b', '/:id', '/a/:id', '/b{/:x}'),
      ends: fc.boolean()
    })
    const rarely = fc.integer({ min: 0, max: 4 }).map((n) => n === 0)
    const sub = fc.record({
      kind: fc.constantFrom('app', 'app', 'app', 'router', 'middleware'),
      at: fc.constantFrom('/api', '/api', '/', '/API', '/v/:id'),
      quiet: rarely,
      guard: rarely,
      strict: rarely,
      sensitive: rarely,
      late: rarely,
      read: rarely,
      fails: rarely,
      routes: fc.array(route, { maxLength: 3 })
    })
    const tree = fc.record({
      quiet: fc.boolean(),
      strip: rarely,
      subs: fc.array(sub, { minLength: 2, maxLength: 6 }),
      requests: fc.array(
        fc.tuple(
          fc.constantFrom(
            '/',
            '/a',
            '/api',
            '/api/',
            '/api/a',
            '/API/A',
            '/api/a/7',
            '/api/b/3?q=1',
            '/api/x',
            '/v/1/a'
          ),
          fc.constantFrom('GET', 'GET', 'POST', 'OPTIONS')
        ),
        { minLength: 1, maxLength: 5 }
      )
    })

    await check(
      fc.asyncProperty(tree, async function ({ quiet, strip, subs, requests }) {
        const late: Array<() => void> = []

        const prepare = function (app, lib) {
          if (quiet) app.disable('x-powered-by')
          if (strip) app.use((req, res, next) => (res.removeHeader('X-Powered-By'), next()))

          subs.forEach(function (plan, i) {
            if (plan.kind === 'middleware') {
              app.use(plan.at, record('middleware ' + i, app))
              if (plan.fails) app.use(plan.at, (req, res, next) => next(new Error('by ' + i)))
              // one that goes on after an error, and one that passes it on
              if (plan.guard) app.use(plan.at, (err, req, res, next) => record('handler ' + i, app)(req, res, next))
              if (plan.late) app.use(plan.at, (err, req, res, next) => next(err))
              return
            }
            const isApp = plan.kind === 'app'
            const inner = isApp ? lib() : lib.Router({ strict: plan.strict, caseSensitive: plan.sensitive })
            if (isApp && plan.quiet) inner.disable('x-powered-by')
            if (isApp && plan.strict) inner.enable('strict routing')
            if (isApp && plan.sensitive) inner.enable('case sensitive routing')
            if (plan.guard) inner.use(record('guard ' + i, isApp ? inner : app))
            if (plan.guard && plan.fails) inner.use((req, res, next) => next(new Error('by ' + i)))
            const add = () =>
              plan.routes.forEach(({ method, path, ends }, j) =>
                inner[method](
                  path,
                  record(`route ${i} ${j}`, isApp ? inner : app),
                  ends ? (req, res) => void res.end('by ' + i) : (req, res, next) => next()
                )
              )
            if (plan.late) late.push(add)
            else add()
            app.use(plan.at, inner)
            if (plan.read) void (isApp ? inner.router : inner).stack.length
          })
          app.use(record('end', app))
          app.use((err, req, res, next) => void res.end(err.message))
        }

        const pair = [create(baseline), create()]
        prepare(pair[0], baseline)
        prepare(pair[1], express)
        for (let round = 0; round < 2; round++) {
          for (const [url, method] of requests) {
            const { entered: theirCount, ...expected } = await ask(pair[0], url, method)
            const { entered: ourCount, ...actual } = await ask(pair[1], url, method)
            assert.deepStrictEqual(actual, expected, `${method} ${url}`)
            assert.ok(ourCount <= theirCount)
          }
          late.splice(0).forEach((add) => add())
        }
      }),
      { numRuns: RUNS }
    )
  })

  describe('are only gone into when they have a route for the path', function () {
    for (const path of ['/api', '/']) {
      it('at ' + path, async function () {
        const app = create()
        mount(app, path)
        const at = path === '/' ? '' : path
        assert.strictEqual((await ask(app, at + '/c')).body, 'c')
        assert.strictEqual(await entered(app, at + '/a'), 1)
        assert.strictEqual(await entered(app, at + '/c'), 1)
        assert.strictEqual(await entered(app, at + '/x'), 0)
      })
    }

    it('with router.use(), which gives req and res back as app.use() does', async function () {
      const app = create()
      const router = express.Router()
      app.use(router)
      app.use(record('end', app))
      mount(router)
      assert.strictEqual((await ask(app, '/api/c')).body, 'c')
      assert.strictEqual(await entered(app, '/api/c'), 1)
      const none = await ask(app, '/api/x')
      assert.strictEqual(none.entered, 0)
      assert.match(none.trace[0]!, /^end GET \S* \/api\/x {} true true /)
    })

    it('and always at a path with an optional part: they are at two paths', async function () {
      const optional = (app, lib) => void mount(app, '/api{/v1}', lib)
      const [short, long, none] = await same(optional, [['/api/c'], ['/api/v1/c'], ['/api/v2/c']])
      assert.deepStrictEqual([short!.body, long!.body, none!.status], ['c', 'c', 404])
    })

    it('next to routers', async function () {
      const app = create()
      app.use(
        '/api',
        express.Router().get('/r', (req, res) => void res.end('r'))
      )
      mount(app)
      assert.strictEqual(await entered(app, '/api/r'), 0)
      assert.strictEqual(await entered(app, '/api/c'), 1)
    })

    it('without X-Powered-By, which they set all the same', async function () {
      const quiet = (app, lib) => (app.disable('x-powered-by'), mount(app, '/api', lib))
      const [last, none, outside] = await same(quiet, [['/api/c'], ['/api/x'], ['/x']])
      assert.deepStrictEqual([last!.entered, none!.entered, outside!.entered], [1, 0, 0])
      assert.strictEqual(none!.headers['x-powered-by'], 'Express')
      assert.strictEqual(outside!.headers['x-powered-by'], undefined)
    })

    it('without X-Powered-By, when they have it off too', async function () {
      const allQuiet = function (app, lib) {
        for (const each of [app, ...mount(app, '/api', lib)]) each.disable('x-powered-by')
      }
      const [none] = await same(allQuiet, [['/api/x']])
      assert.strictEqual(none!.entered, 0)
      assert.strictEqual(none!.headers['x-powered-by'], undefined)
    })

    it('without an X-Powered-By that was taken away after others', async function () {
      const taken = function (app, lib) {
        mount(app, '/api', lib)
        app.use((req, res, next) => (res.removeHeader('X-Powered-By'), next()))
        for (const each of mount(app, '/api', lib)) each.disable('x-powered-by')
      }
      const [none] = await same(taken, [['/api/x']])
      assert.strictEqual(none!.entered, 0)
      assert.strictEqual(none!.headers['x-powered-by'], undefined)
    })

    // 5.3.0 goes into the first one, where setting X-Powered-By fails (upstream PR #7685)
    it('after the headers are sent, when they set nothing', async function () {
      // with the header off in the app around them, it isn't there to stop the look at them
      for (const [around, quiet] of [
        [true, false],
        [false, false],
        [true, true]
      ] as const) {
        const answers: Answer[] = []
        for (const lib of [baseline, express] as any[]) {
          const app = create(lib)
          app.set('x-powered-by', around)
          app.use(function (req, res, next) {
            res.writeHead(200)
            next()
          })
          for (const sub of mount(app, '/api', lib)) if (quiet) sub.disable('x-powered-by')
          app.use((req, res) => void res.end('no error'))
          app.use((err, req, res, next) => void res.end(err.code))
          answers.push(await ask(app, '/api/x'))
        }
        const [theirs, ours] = answers as [Answer, Answer]
        assert.strictEqual(theirs.body, quiet ? 'no error' : 'ERR_HTTP_HEADERS_SENT')
        assert.strictEqual(ours.body, 'no error')
        assert.strictEqual(ours.entered, 0)
      }
    })

    it('with another X-Powered-By, which they replace', async function () {
      const other = function (app, lib) {
        app.use((req, res, next) => (res.setHeader('X-Powered-By', 'me'), next()))
        mount(app, '/api', lib)
      }
      const [none, outside] = await same(other, [['/api/x'], ['/x']])
      assert.deepStrictEqual([none!.entered, none!.headers['x-powered-by']], [0, 'Express'])
      assert.strictEqual(outside!.headers['x-powered-by'], 'me')
    })
  })

  // as in 5.3.0, where an app isn't started after an error
  it('set no X-Powered-By after an error, until one is handled', async function () {
    const fails = function (app, lib) {
      app.disable('x-powered-by')
      app.use((req, res, next) => next(new Error('failed')))
      mount(app, '/api', lib)
      app.use((err, req, res, next) => (req.url.includes('?on') ? next() : void res.end(err.message)))
      mount(app, '/api', lib)
    }
    const [failed, handled] = await same(fails, [['/api/x'], ['/api/x?on']])
    assert.deepStrictEqual([failed!.body, Object.keys(failed!.headers)], ['failed', []])
    assert.strictEqual(handled!.headers['x-powered-by'], 'Express')
  })

  // The final handler closes the connection then. In 5.3.0 that is a turn after
  // the error, in which Node.js sends what there is
  it('let out what was written before an error', async function () {
    for (const lib of [baseline, express]) {
      const app = create(lib)
      app.use(function (req, res, next) {
        res.write('half an answer')
        next(new Error('failed'))
      })
      mount(app, '/', lib)
      const server = http.createServer(app)
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const answer = await new Promise(function (resolve) {
        http
          .get({ port: server.address().port, host: '127.0.0.1', agent: false }, function (res) {
            let body = ''
            res.on('data', (chunk) => (body += chunk))
            res.on('error', (err) => resolve([res.statusCode, body, err.code]))
          })
          .on('error', (err) => resolve(err.message))
      })
      await new Promise((resolve) => server.close(resolve))
      assert.deepStrictEqual(answer, [200, 'half an answer', 'ECONNRESET'])
    }
  })

  describe('are gone into', function () {
    it('when they have middleware', async function () {
      const app = create()
      const subs = mount(app)
      subs[1].use((req, res, next) => next())
      assert.strictEqual(await entered(app, '/api/c'), 2)

      // as many as routers with only middleware for a path are passed through without going in
      const prepare = function (app, lib) {
        for (const name of ['a', 'b', 'c', 'd', 'e']) {
          const sub = lib()
          sub.use(record(name, sub))
          sub.get('/' + name, (req, res) => void res.end(name))
          app.use('/api', sub)
        }
      }
      const [none, last] = await same(prepare, [['/api/none'], ['/api/e']])
      assert.strictEqual(none!.trace.length, 5)
      assert.strictEqual(none!.entered, 5)
      assert.strictEqual(last!.entered, 5)
    })

    it('when one has a `handle` of its own, before or after the first request', async function () {
      const app = create()
      const [first, second] = mount(app)
      let calls = 0
      const wrap = function (sub) {
        const { handle } = sub
        sub.handle = function (...args) {
          calls++
          return handle.apply(this, args)
        }
      }
      wrap(first)
      await ask(app, '/api/c')
      assert.strictEqual(calls, 1)
      wrap(second)
      await ask(app, '/api/c')
      assert.strictEqual(calls, 3)
    })

    it('when one is given another router', async function () {
      const app = create()
      const [first] = mount(app)
      await ask(app, '/api/c')
      const router = express.Router().get('/c', (req, res) => void res.end('the new one'))
      Object.defineProperty(first, 'router', { value: router })
      assert.strictEqual((await ask(app, '/api/c')).body, 'the new one')
    })

    it('when one had no router yet, which is not made to look', async function () {
      const app = create()
      const empty = express()
      app.use('/api', empty)
      mount(app)
      assert.strictEqual((await ask(app, '/api/c')).body, 'c')
      empty.get('/c', (req, res) => void res.end('late'))
      assert.strictEqual((await ask(app, '/api/c')).body, 'late')
    })

    it('with the routing settings that one has when it gets its first route', async function () {
      const lateSettings = function (app, lib) {
        const late = lib()
        app.use('/api', late)
        mount(app, '/api', lib)
        app.get('/set', function (req, res) {
          late.enable('case sensitive routing')
          late.get('/late', (req, res) => void res.end('late'))
          res.end()
        })
      }
      const [, lower, upper] = await same(lateSettings, [['/set'], ['/api/late'], ['/api/LATE']])
      assert.deepStrictEqual([lower!.body, upper!.status], ['late', 404])
    })

    it('when one gets a route after the first request', async function () {
      const app = create()
      const [first] = mount(app)
      assert.strictEqual((await ask(app, '/api/x')).status, 404)
      first.get('/x', (req, res) => void res.end('new'))
      assert.strictEqual((await ask(app, '/api/x')).body, 'new')
    })

    it('when res.locals is gone, which they make', async function () {
      const noLocals = function (app, lib) {
        app.use((req, res, next) => ((res.locals = undefined), next()))
        mount(app, '/api', lib)
        app.use(record('end', app))
      }
      const [none] = await same(noLocals, [['/api/x']])
      assert.match(none!.trace[0]!, / object Express$/)
    })

    it('when req and res are not each other’s, which they make them', async function () {
      for (const lib of [baseline, express] as any[]) {
        for (const change of ['req', 'res']) {
          const app = create(lib)
          const seen: unknown[] = []
          app.use(function (req, res, next) {
            if (change === 'req') res.req = {}
            else req.res = {}
            next()
          })
          mount(app, '/api', lib)
          app.use((req, res, next) => (seen.push(req.res === res, res.req === req), next()))
          await ask(app, '/api/x')
          assert.deepStrictEqual(seen, [true, true])
        }
      }
    })
  })
})
