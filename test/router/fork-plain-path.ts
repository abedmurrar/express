// Not from upstream. A request for exactly the path of a route without path
// syntax, and one for a route with a single parameter at its end, match without
// the route's regular expression (textMatcher in src/router/lib/layer.ts). What
// a handler sees is compared with Express 5.3.0's, for the paths and requests
// where the two could part: one that is the text of a pattern, another case,
// slashes at the end, encoded parameters, and mount paths. (A path
// of slashes alone differs from 5.3.0 on purpose: see fork-slash-mounts.ts.)

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import util from 'node:util'
import express from '../..'
import baseline from 'express-baseline'

type Express = typeof express
type Layer = {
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
  'a/:id',
  '/*all',
  '/a{/b}',
  '/\\:id'
]
const urls = [
  ...new Set([
    ...paths.filter((p) => p.startsWith('/')),
    '/A',
    '/a/B',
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
    '/a?x=1',
    '/%C3%A9',
    '/A%20B'
  ])
].map((url) => url.replaceAll('é', '%C3%A9'))

describe('a path matched by its text (fork)', function () {
  for (const options of [{}, { strict: true }, { caseSensitive: true }, { strict: true, caseSensitive: true }]) {
    for (const kind of ['get', 'use'] as const) {
      it(`${kind}() matches as in Express 5.3.0 with ${JSON.stringify(options)}`, async function () {
        for (const list of [
          paths,
          [
            ['/a', '/:id', '/b'],
            ['/a/:id', '/b/:x', '/a/:id/:y'],
            ['/x{/y}', '/a/b']
          ]
        ]) {
          for (const path of list) {
            const answers = []
            for (const e of [express, baseline as unknown as Express]) {
              const app = e()
              const router = e.Router(options)
              router[kind](path as string, function (req: express.Request, res: express.Response) {
                const { url, baseUrl, params } = req
                // null in 5.3.0, and on 6.x an object without a prototype
                const plain = !('toString' in params)
                res.json({ url, baseUrl, path: req.path, params, plain })
              })
              app.use(router)
              app.use((_req, res) => void res.status(404).json('no match'))
              app.use(((err, _req, res, _next) => {
                res.status(err.status).json(err.message)
              }) as express.ErrorRequestHandler)
              const server = http.createServer(app).listen(0)
              const got: Record<string, unknown> = {}
              for (const url of urls) got[url] = await ask(server, url)
              server.close()
              server.closeAllConnections()
              answers.push(got)
            }
            assert.deepStrictEqual(answers[0], answers[1], JSON.stringify(path))
          }
        }
      })
    }
  }

  const layerOf = (path: string, register: 'get' | 'use' = 'get') => {
    const router = express.Router()
    router[register](path, (_req, _res, next) => next())
    return router.stack[0] as unknown as Layer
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

  it('runs no regular expression for exactly its path, or for one parameter', function () {
    const layers = [layerOf('/a'), layerOf('/a', 'use'), layerOf('/:id'), layerOf('/:id', 'use')]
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

function ask(server: http.Server, path: string) {
  return new Promise(function (resolve, reject) {
    const { port } = server.address() as AddressInfo
    http
      .get({ port, path, agent: false }, function (res) {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () => resolve([res.statusCode, JSON.parse(text)]))
      })
      .on('error', reject)
  })
}
