// Not from upstream. In 6.x, a mounted app whose `request` and `response` add nothing
// but `app` doesn't change the prototypes of req and res: it sets `req.app` and
// `res.app` (app.handle in src/application.ts). Everything a handler reads through
// them is what Express 5.3.0 gives.

import assert from 'node:assert'
import express from '..'
import request from 'supertest'

type Express = ReturnType<typeof express>
type Create = typeof express

const baseline = require('express-baseline') as Create
const symbol = Symbol('mine')

/** An app with settings of its own, so that each getter of req tells whose it reads. */
function make(create: Create, name: string, proxy: unknown): Express {
  const app = create()
  app.set('name', name)
  app.set('trust proxy', proxy)
  app.set('subdomain offset', name.length)
  app.set('query parser', name === 'outer' ? 'extended' : 'simple')
  app.locals.name = name
  return app
}

/** What a handler sees. */
function look(where: string, req: any, res: any): unknown {
  return [
    where,
    req.app.get('name'),
    res.app.get('name'),
    res.app === req.app,
    req.ip,
    req.ips,
    req.protocol,
    req.hostname,
    req.subdomains,
    req.baseUrl,
    req.url,
    typeof req.mine === 'function' ? req.mine() : 'none',
    typeof res.mine === 'function' ? res.mine() : 'none',
    typeof req[symbol] === 'function' ? req[symbol]() : 'none',
    'app' in req
  ]
}

interface Tree {
  outer: Express
  middle: Express
  inner: Express
}

type Mount = (parent: Express, path: string, app: Express, create: Create) => void

/** outer, with middle mounted at /m, with inner mounted at /i, each looking before and after. */
function tree(
  create: Create,
  setUp: (apps: Tree) => void,
  mount: Mount = (parent, path, app) => void parent.use(path, app)
) {
  const seen: unknown[] = []
  const see =
    (where: string) =>
    (req: any, res: any, next: () => void): void => {
      seen.push(look(where, req, res))
      next()
    }
  const apps: Tree = {
    outer: make(create, 'outer', true),
    middle: make(create, 'middle', false),
    inner: make(create, 'inner', 'loopback')
  }
  const { outer, middle, inner } = apps
  setUp(apps)
  inner.use(see('inner'))
  inner.get('/answer', (req, res) => void res.json(look('answer', req, res)))
  inner.get('/fail', () => {
    throw new Error('failed')
  })
  middle.use(see('middle before'))
  mount(middle, '/i', inner, create)
  middle.use(see('middle after'))
  outer.use(see('outer before'))
  mount(outer, '/m', middle, create)
  outer.use(see('outer after'))
  outer.use((err: Error, req: any, res: any, next: (err: Error) => void) => {
    seen.push(err.message, look('outer error', req, res))
    next(err)
  })
  outer.use((_err: Error, _req: any, res: any, _next: unknown) => void res.status(500).send('error'))
  outer.use((_req, res) => void res.send('end'))
  return { apps, seen }
}

const mine = (name: string) => ({
  value: () => name,
  configurable: true,
  writable: true
})

const TREES: Record<string, (apps: Tree) => void> = {
  'apps that add nothing': () => {},
  'an outer app with a method of its own': ({ outer }) => {
    Object.defineProperty(outer.request, 'mine', mine('outer'))
    Object.defineProperty(outer.response, 'mine', mine('outer'))
  },
  'a mounted app with a method on its request': ({ middle }) => {
    Object.defineProperty(middle.request, 'mine', mine('middle'))
  },
  'a mounted app with a method on its response': ({ middle }) => {
    Object.defineProperty(middle.response, 'mine', mine('middle'))
  },
  'a method in an app mounted in a mounted app': ({ inner }) => {
    Object.defineProperty(inner.request, 'mine', mine('inner'))
  },
  'a response method in an app mounted in a mounted app': ({ inner }) => {
    Object.defineProperty(inner.response, 'mine', mine('inner'))
  },
  'a symbol on a mounted app': ({ middle }) => {
    Object.defineProperty(middle.request, symbol, mine('middle'))
  },
  // the innermost one: when an app that contains another has no `app` of its own,
  // 5.3.0 gives it back the wrong prototypes
  'a request put in the place of a mounted app\u2019s own': ({ inner }) => {
    inner.request = Object.create(inner.request, { mine: mine('inner') })
  }
}

const PATHS = ['/m/i/answer?a[b]=1', '/m/i/nothing', '/m/i/fail', '/m/nothing', '/nothing']

async function ask(app: Express, path: string): Promise<unknown> {
  const { status, text } = await request(app)
    .get(path)
    .set({ 'X-Forwarded-For': '203.0.113.9, 203.0.113.10', 'X-Forwarded-Proto': 'https', Host: 'a.b.example.com' })
  return [status, text]
}

// ways to run an app in another that don't mount it: its prototypes don't inherit from the other's
const UNMOUNTED: Record<string, Mount> = {
  'in a router': (parent, path, app, create) => {
    const router = create.Router()
    router.use(path, app)
    parent.use(router)
  },
  'called by a function': (parent, path, app) => {
    parent.use(path, (req, res, next) => void app(req, res, next))
  }
}

describe('apps mounted in apps (fork)', function () {
  for (const [name, setUp] of Object.entries(TREES)) {
    it(`read what they do in Express 5.3.0: ${name}`, async function () {
      const all = []
      for (const create of [express, baseline]) {
        const { apps, seen } = tree(create, setUp)
        const answers = []
        for (const path of PATHS) answers.push(await ask(apps.outer, path))
        all.push({ answers, seen })
      }
      assert.strictEqual(all[0]?.seen.length, 19)
      assert.deepStrictEqual(all[0], all[1])
    })
  }

  it('read a method that a mounted app gets between two requests', async function () {
    const all = []
    for (const create of [express, baseline]) {
      const { apps, seen } = tree(create, () => {})
      const answers = [await ask(apps.outer, '/m/i/answer')]
      Object.defineProperty(apps.middle.request, 'mine', mine('middle'))
      answers.push(await ask(apps.outer, '/m/i/answer'))
      Object.defineProperty(apps.inner.response, 'mine', mine('inner'))
      answers.push(await ask(apps.outer, '/m/i/answer'))
      all.push({ answers, seen })
    }
    assert.deepStrictEqual(all[0], all[1])
  })

  it('can call another app, or the one around them, without next', async function () {
    const all = []
    for (const create of [express, baseline]) {
      const outer = make(create, 'outer', true)
      const middle = make(create, 'middle', false)
      const plain = make(create, 'plain', false)
      const adds = make(create, 'adds', 'loopback')
      Object.defineProperty(adds.request, 'mine', mine('adds'))
      for (const app of [plain, adds]) app.use((req, res) => void res.json(look('called', req, res)))
      outer.get('/outer', (req, res) => void res.json(look('outer', req, res)))
      middle.get('/plain', (req, res) => void plain(req, res))
      middle.get('/adds', (req, res) => void adds(req, res))
      middle.get('/outer', (req, res) => void outer(req, res))
      outer.use('/m', middle)
      const answers = []
      for (const path of ['/m/plain', '/m/adds', '/m/outer']) answers.push(await ask(outer, path))
      all.push(answers)
    }
    assert.deepStrictEqual(all[0], all[1])
  })

  it('leave no app on a request that no mounted app has seen', async function () {
    const outer = express()
    outer.use('/m', express())
    outer.use((req, res) => void res.json([Object.hasOwn(req, 'app'), Object.hasOwn(res, 'app')]))
    await request(outer).get('/').expect(200, [false, false])
    await request(outer).get('/m').expect(200, [true, true])
  })

  it('keep the prototypes of the app around them, unless they add something', async function () {
    const outer = express()
    const plain = express()
    const adds = express()
    Object.defineProperty(adds.request, 'mine', mine('adds'))
    const protos: string[] = []
    for (const [name, app] of Object.entries({ plain, adds })) {
      app.use((req, res, next) => {
        const whose = (o: object, key: 'request' | 'response') =>
          Object.getPrototypeOf(o) === app[key]
            ? 'its own'
            : Object.getPrototypeOf(o) === outer[key]
              ? 'outer'
              : 'other'
        protos.push(`${name}: ${whose(req, 'request')}, ${whose(res, 'response')}`)
        next()
      })
      outer.use(app)
    }
    outer.use((req, res) => {
      protos.push(String(Object.getPrototypeOf(req) === outer.request && Object.getPrototypeOf(res) === outer.response))
      res.send('ok')
    })
    // the second time, `plain.request` has been read
    for (let i = 0; i < 2; i++) {
      protos.length = 0
      await request(outer).get('/').expect(200, 'ok')
      assert.deepStrictEqual(protos, ['plain: outer, outer', 'adds: its own, its own', 'true'])
    }
  })

  it('give req and res the app that they name', async function () {
    const all = []
    for (const create of [express, baseline]) {
      const [outer, app, named] = [create(), create(), create()]
      named.set('name', 'named')
      app.request.app = named
      app.response.app = named
      app.use((req, res) => void res.json([req.app.get('name'), res.app.get('name'), req.app === app]))
      outer.use(app)
      all.push(await ask(outer, '/'))
    }
    assert.deepStrictEqual(all[0], all[1])
  })

  it('inherit from the app they were mounted in last', async function () {
    const all = []
    for (const create of [express, baseline]) {
      const [first, last, app] = [create(), create(), create()]
      first.use(app)
      last.use(app)
      Object.defineProperty(first.request, 'mine', mine('first'))
      Object.defineProperty(last.request, 'mine', mine('last'))
      app.use((req: any, res) => void res.json([req.mine(), req.app === app, res.app === app]))
      const answers = [await ask(first, '/'), await ask(last, '/')]
      all.push([
        answers,
        Object.getPrototypeOf(app.request) === last.request,
        Object.getPrototypeOf(app.response) === last.response
      ])
    }
    assert.deepStrictEqual(all[0], all[1])
  })
})

describe('apps that run in another without being mounted (fork)', function () {
  for (const [way, mount] of Object.entries(UNMOUNTED)) {
    for (const [name, setUp] of Object.entries(TREES)) {
      it(`read what they do in Express 5.3.0, ${way}: ${name}`, async function () {
        const all = []
        for (const create of [express, baseline]) {
          const { apps, seen } = tree(create, setUp, mount)
          const inside = []
          for (const path of PATHS) {
            seen.length = 0
            const answer = await ask(apps.outer, path)
            if (path.endsWith('answer?a[b]=1')) inside.push(answer)
            const looks = seen.filter((entry): entry is unknown[] => Array.isArray(entry))
            inside.push(looks.filter(([where]) => /before|inner/.test(String(where))))
            if (create === baseline) continue
            // 5.3.0 leaves the outer app with the prototypes of the inner one
            for (const [where, ...after] of looks) {
              const before = looks.find(([at]) => at === String(where).replace(/after|error/, 'before'))
              assert.deepStrictEqual(after, before?.slice(1), `${path}: ${where}`)
            }
          }
          all.push(inside)
        }
        assert.strictEqual(all[0]?.flat().length, 12 + 2)
        assert.deepStrictEqual(all[0], all[1])
      })
    }

    it(`keep the prototypes of the app around them, ${way}, unless either adds something`, async function () {
      const outer = express()
      const app = express()
      const seen: unknown[] = []
      const see = (req: any, res: any, next: () => void) => {
        for (const [message, key] of [
          [req, 'request'],
          [res, 'response']
        ] as const) {
          const proto = Object.getPrototypeOf(message)
          seen.push(proto === outer[key] ? 'outer' : proto === app[key] ? 'its own' : 'other')
        }
        next()
      }
      app.use(see)
      mount(outer, '/', app, express)
      outer.use(see)
      outer.use((_req, res) => void res.send('ok'))
      const steps: Array<[() => void, string[]]> = [
        [() => {}, ['outer', 'outer', 'outer', 'outer']],
        // the second time, `app.request` has been read
        [() => {}, ['outer', 'outer', 'outer', 'outer']],
        [
          () => void Object.defineProperty(outer.response, 'mine', mine('outer')),
          ['its own', 'its own', 'outer', 'outer']
        ],
        [() => void Reflect.deleteProperty(outer.response, 'mine'), ['outer', 'outer', 'outer', 'outer']],
        [() => void Object.defineProperty(app.request, 'mine', mine('app')), ['its own', 'its own', 'outer', 'outer']]
      ]
      for (const [change, expected] of steps) {
        change()
        seen.length = 0
        await request(outer).get('/').expect(200, 'ok')
        assert.deepStrictEqual(seen, expected)
      }
    })
  }
})

// made when something first reads them (src/app-prototypes.ts)
describe('app.request and app.response (fork)', function () {
  const NAMES = ['request', 'response'] as const

  it('are plain properties once read, as in Express 5.3.0', function () {
    for (const name of NAMES) {
      const app = express()
      const keys = Object.keys(app)
      const value = app[name]
      assert.deepStrictEqual(Object.getOwnPropertyDescriptor(app, name), {
        configurable: true,
        enumerable: true,
        writable: true,
        value
      })
      assert.strictEqual(app[name], value)
      assert.strictEqual(Object.getPrototypeOf(value), express[name])
      assert.deepStrictEqual(Object.keys(app), keys)
    }
  })

  const MOUNTED: Mount = (parent, path, app) => void parent.use(path, app)
  for (const [way, mount] of Object.entries({ mounted: MOUNTED, ...UNMOUNTED })) {
    it(`are not made by a request through an app that is ${way}`, async function () {
      const outer = express()
      const [app, inner] = [express(), express()]
      inner.use((req, res) => void res.json([req.app === inner, res.app === inner]))
      mount(outer, '/m', app, express)
      app.use('/i', inner)
      await request(outer).get('/m/i').expect(200, [true, true])
      for (const each of [app, inner]) {
        for (const name of NAMES) assert.ok(Object.getOwnPropertyDescriptor(each, name)?.get, name)
      }
    })
  }

  it('can be replaced before anything reads them', async function () {
    const all = []
    for (const create of [express, baseline]) {
      const outer = create()
      const app = create()
      outer.use(app)
      app.request = Object.create(create.request, { app: { value: app }, mine: mine('replaced') })
      app.use((req: any, res) => void res.json([req.mine(), res.app === app]))
      all.push([await ask(outer, '/'), Object.getPrototypeOf(app.response) === outer.response])
    }
    assert.deepStrictEqual(all[0], all[1])
  })

  it('inherit from what replaced those of the app around them, unless read before (MIGRATING-6.md)', function () {
    for (const name of NAMES) {
      const outer = express()
      const [unread, read] = [express(), express()]
      outer.use(unread)
      outer.use(read)
      const old = outer[name]
      assert.strictEqual(Object.getPrototypeOf(read[name]), old)
      const replacement = Object.create(express[name])
      outer[name] = replacement
      assert.strictEqual(Object.getPrototypeOf(unread[name]), replacement)
      assert.strictEqual(Object.getPrototypeOf(read[name]), old)
    }
  })

  it('can be made while a tool that wraps Object.setPrototypeOf reads them', function () {
    const app = express()
    const original = Object.setPrototypeOf
    let reads = 0
    Object.setPrototypeOf = function setPrototypeOf(object: any, proto: object | null) {
      if (proto === app.request || proto === app.response) reads++
      return original(object, proto)
    }
    try {
      assert.strictEqual(app.request.app, app)
      assert.strictEqual(app.response.app, app)
    } finally {
      Object.setPrototypeOf = original
    }
    assert.strictEqual(reads, 0)
  })

  it('stay those of the app when an object made from it, or a copy, uses them', function () {
    for (const name of NAMES) {
      const app = express()
      const copy = Object.defineProperties({}, Object.getOwnPropertyDescriptors(app)) as Express
      const made = Object.create(app) as Express
      const other = {} as never
      made[name] = other
      assert.strictEqual(made[name], other)
      assert.strictEqual(app[name].app, app)
      assert.strictEqual(copy[name], app[name])
    }
  })
})
