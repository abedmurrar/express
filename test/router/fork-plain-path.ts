// Not from upstream. A path of plain text and parameters that are whole parts,
// such as "/users/:id/posts", matches most requests without the route's regular
// expression (textMatcher in src/router/lib/layer.ts). What a handler sees is
// compared with Express 5.3.0's, for the paths and requests where the two could
// part: one that is the text of a pattern, another case, slashes at the end,
// encoded parameters, and mount paths. (A path of slashes alone differs from
// 5.3.0 on purpose: see fork-slash-mounts.ts.)

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import util from 'node:util'
import fc from 'fast-check'
import express from '../..'
import baseline from 'express-baseline'
import Layer from '../../lib/router/lib/layer'
import { check, timeout } from '../property/support'

const { PROPERTY_RUNS } = process.env
const RUNS = PROPERTY_RUNS ? Number(PROPERTY_RUNS) : 300

type Express = typeof express
type MatchLayer = {
  match(path: unknown): boolean
  matchers: Array<(path: unknown) => { path: string; params: object } | false>
  params?: Record<string, unknown>
  path?: string
  keys: unknown[]
}

const paths = [
  '/',
  '/a',
  '/a/',
  '/a//',
  '/a/b',
  '/a.b',
  '/a|b',
  '/a^$',
  '/a-b_c~',
  '/a%20b',
  '/é',
  'a',
  '',
  '/:id',
  '/a/:id',
  '/A/:id',
  '/a/b/:id',
  '/a.b/:id_1$',
  '/é/:id',
  '/a/:é',
  '/a/:"id"',
  '/a/:__proto__',
  '/a-:id',
  '/a/:id.b',
  '/a/:x/:y',
  '/:x/:y',
  '/:x/b',
  '/:x/:x',
  '/a/:x/b',
  '/a/:x/b/',
  '/a/:x/b/:y',
  '/a/:x//:y',
  '/a/:x/b.c',
  '/a/:x/b-:y',
  '/a/:x/*all',
  'a/:id',
  '/*all',
  '/a{/b}',
  '/\\:id',
  // other syntax, and then a part that is plain
  '/*all/b',
  '/a{/b}/c',
  '/:x-:y/b',
  '/a/:x.c/:y',
  '/\\:id/b'
]
const urls = [
  ...new Set([
    ...paths.filter((p) => p.startsWith('/')),
    '/A',
    '/a/B',
    '/x/y/b',
    '/a/c',
    '/x-y/b',
    '/a/x.c/y',
    '/:id/b',
    '/a/b/',
    '/a/b/c',
    '/ab',
    '/a-b',
    '/a/b.b',
    '/a.b/c',
    '/a//b',
    '/a/b%2Fc',
    '/a/%C3%A9',
    '/%C3%A9/a',
    '/a/%',
    '/a/b?x=/1',
    '/a/1/b',
    '/a/1/B',
    '/a/1/b/',
    '/a/1/b//',
    '/a/1/b/2',
    '/a/1/b/2/',
    '/a/1/b/2/3',
    '/a/1//2',
    '/a//b/2',
    '/a/%/b',
    '/a/%/c',
    '/a/%/b/2',
    '/a/1/b/%',
    '/a/b//',
    '/a//',
    '/a?x=1',
    '/%C3%A9',
    '/A%20B'
  ])
].map((url) => url.replaceAll('é', '%C3%A9'))

describe('a path matched by its text (fork)', function () {
  for (const options of [{}, { strict: true }, { caseSensitive: true }, { strict: true, caseSensitive: true }]) {
    for (const kind of ['get', 'use'] as const) {
      it(`${kind}() matches as in Express 5.3.0 with ${JSON.stringify(options)}`, async function () {
        const lists: Array<string | string[]> = [
          ...paths,
          ['/a', '/:id', '/b'],
          ['/a/:id', '/b/:x', '/a/:id/:y'],
          ['/x{/y}', '/a/b']
        ]
        const servers = [express, baseline as unknown as Express].map((e) => {
          const routers = lists.map((path) => {
            const router = e.Router(options)
            router[kind](path as string, function (req: express.Request, res: express.Response) {
              const { url, baseUrl, params } = req
              // null in 5.3.0, and on 6.x an object without a prototype
              const plain = !('toString' in params)
              res.json({ url, baseUrl, path: req.path, params, plain })
            })
            return router
          })
          const app = e()
          app.use((req, res, next) => (routers[Number(req.headers['x-list'])] as express.Router)(req, res, next))
          app.use((_req, res) => void res.status(404).json('no match'))
          app.use(((err, _req, res, _next) => {
            res.status(err.status).json(err.message)
          }) as express.ErrorRequestHandler)
          return http.createServer(app).listen(0)
        })
        const agent = new http.Agent({ keepAlive: true, maxSockets: 10 })
        try {
          for (const [i, path] of lists.entries()) {
            const [ours, theirs] = await Promise.all(
              servers.map((server) => Promise.all(urls.map(async (url) => [url, await ask(server, url, i, agent)])))
            )
            assert.deepStrictEqual(ours, theirs, JSON.stringify(path))
          }
        } finally {
          agent.destroy()
          for (const server of servers) {
            server.close()
            server.closeAllConnections()
          }
        }
      })
    }
  }

  const layerOf = (path: string, register: 'get' | 'use' = 'get') => {
    const router = express.Router()
    router[register](path, (_req, _res, next) => next())
    return router.stack[0] as unknown as MatchLayer
  }

  it('gives each request params of its own', function () {
    const layer = layerOf('/a')
    assert.strictEqual(layer.match('/a'), true)
    const first = layer.params as Record<string, unknown>
    first.added = true
    assert.strictEqual(layer.match('/a'), true)
    assert.notStrictEqual(layer.params, first)
    assert.deepStrictEqual(Object.keys(layer.params as object), [])
    assert.deepStrictEqual(layer.keys, [])
  })

  it('gives what the regular expression gives, for the same path in another form', function () {
    const [match] = layerOf('/a/b').matchers
    assert.ok(match)
    const own = match('/a/b')
    assert.deepStrictEqual(own, match(['/a/b']))
    assert.ok(own && !('toString' in own.params))
    assert.deepStrictEqual(match('/a/B'), { ...(own as object), path: '/a/B' })
    assert.strictEqual(match('/a/b/c'), false)
  })

  it('gives what the regular expression gives for a parameter', function () {
    const [match] = layerOf('/a/:id').matchers
    assert.ok(match)
    for (const path of [
      '/a/b',
      '/a/b%20c',
      '/a/ ',
      '/a/\n',
      '/a/\ud800',
      '/a/:id',
      '/a/',
      '/a',
      '/a/b/c',
      '/a/b/',
      ''
    ]) {
      const own = match(path)
      assert.deepStrictEqual(own, match([path]), JSON.stringify(path))
      if (own) assert.ok(!('toString' in own.params))
      assert.strictEqual(util.inspect(own), util.inspect(match([path])))
    }
    assert.throws(() => match('/a/%'), { message: "Failed to decode param '%'", status: 400 })
  })

  describe('gives what the regular expression gives', function () {
    this.timeout(timeout(RUNS, 40))

    const parts = (...texts: string[]) =>
      fc.array(fc.constantFrom(...texts), { minLength: 1, maxLength: 5 }).map((all) => '/' + all.join('/'))

    const value = fc.constantFrom('a', 'B', '1', 'é', 'a.b', ':p', '%41', '%', '')

    it('for random paths and requests that share their parts', async function () {
      let matched = 0
      await check(
        fc.property(
          parts('a', 'b', 'A', 'é', 'a.b', '', ':p', ':q', ':__proto__'),
          fc.record({ sensitive: fc.boolean(), strict: fc.boolean(), end: fc.boolean() }),
          fc.array(
            fc.oneof(
              // the path with something for each parameter, and something after it
              fc.record({
                values: fc.array(value, { minLength: 5, maxLength: 5 }),
                after: fc.constantFrom('', '', '/', '//', '/a', '/a/', 'a'),
                upper: fc.boolean()
              }),
              parts('a', 'b', 'A', 'é', 'É', 'a.b', 'axb', '', '1', ':p', '%')
            ),
            { minLength: 1, maxLength: 20 }
          ),
          function (path, options, requests) {
            const [match] = (new Layer(path, options, () => {}) as unknown as MatchLayer).matchers
            assert.ok(match)
            // an array of one path is not a string, and a regular expression reads it as one
            const answer = (request: unknown) => {
              try {
                const found = match(request)
                return found && [found.path, Object.entries(found.params), Object.getPrototypeOf(found.params)]
              } catch (err) {
                return (err as Error).message
              }
            }
            for (const made of requests) {
              let n = 0
              const request =
                typeof made === 'string'
                  ? made
                  : (made.upper ? path.toUpperCase() : path).replace(/:\w+/g, () => made.values[n++] as string) +
                    made.after
              const own = answer(request)
              assert.deepStrictEqual(own, answer([request]), JSON.stringify([path, options, request]))
              if (own) matched++
            }
          }
        )
      )
      assert.ok(matched > RUNS, matched + ' matched')
    })
  })

  it('runs no regular expression for its text and parameters, or below a mount path', function () {
    for (const [path, register, request] of [
      ['/a', 'get', '/a'],
      ['/a', 'use', '/a/1/b'],
      ['/a/b', 'use', '/a/b/1'],
      ['/:id', 'get', '/A'],
      ['/:id', 'use', '/A/1'],
      ['/a/:id/b', 'get', '/a/1/b'],
      ['/a/:id/b/:x', 'use', '/a/1/b/2/c'],
      ['/:x/:y/:z', 'get', '/1/2/3']
    ] as const) {
      const layer = layerOf(path, register)
      const { exec } = RegExp.prototype
      let runs = 0
      // eslint-disable-next-line no-extend-native
      RegExp.prototype.exec = function (text) {
        runs++
        return exec.call(this, text)
      }
      try {
        assert.strictEqual(layer.match(request), true)
      } finally {
        RegExp.prototype.exec = exec
      }
      assert.strictEqual(runs, 0, path)
    }
  })

  it('runs no regular expression for a request with another text, or with more or fewer parts', function () {
    const { exec } = RegExp.prototype
    for (const [path, register, requests] of [
      ['/', 'get', ['/a', '/7/b', '']],
      ['/users', 'get', ['/', '/user', '/posts', '/usersx', '/users/7', '/users//', '/posts/']],
      ['/users', 'use', ['/', '/user', '/posts', '/posts/7', '/USERZ/7']],
      ['/users/:id', 'get', ['/', '/users', '/users/', '/posts/7', '/users//', '/users/7/posts', '/users/%/posts']],
      ['/:id', 'get', ['/', '/users/7', '/%/7']],
      ['/users/:id/posts', 'get', ['/users/7', '/users/7/', '/users/7/likes', '/users/%/likes', '/users/7/posts/8']],
      ['/users/:id/posts', 'use', ['/users/7', '/users/7/likes', '/users/7/likes/8', '/posts/7/posts']]
    ] as const) {
      const layer = layerOf(path, register)
      const run: string[] = []
      // eslint-disable-next-line no-extend-native
      RegExp.prototype.exec = function (text) {
        run.push(text)
        return exec.call(this, text)
      }
      try {
        for (const request of requests) assert.strictEqual(layer.match(request), false, path + ' ' + request)
      } finally {
        RegExp.prototype.exec = exec
      }
      assert.deepStrictEqual(run, [], path)
    }
  })

  it('runs no regular expression for exactly its path, or for one parameter', function () {
    const layers = [layerOf('/a'), layerOf('/a', 'get'), layerOf('/:id'), layerOf('/:id', 'use')]
    const { exec } = RegExp.prototype
    let runs = 0
    // eslint-disable-next-line no-extend-native
    RegExp.prototype.exec = function (text) {
      runs++
      return exec.call(this, text)
    }
    try {
      for (const layer of layers) assert.strictEqual(layer.match('/a'), true)
      assert.strictEqual(runs, 0)
      for (const layer of layers) assert.strictEqual(layer.match('/A'), true)
      // the parameters take "/A" as it is
      assert.strictEqual(runs, 2)
    } finally {
      RegExp.prototype.exec = exec
    }
  })
})

function ask(server: http.Server, path: string, list: number, agent: http.Agent) {
  return new Promise(function (resolve, reject) {
    const { port } = server.address() as AddressInfo
    http
      .get({ port, path, agent, headers: { 'x-list': list } }, function (res) {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () => resolve([res.statusCode, JSON.parse(text)]))
      })
      .on('error', reject)
  })
}
