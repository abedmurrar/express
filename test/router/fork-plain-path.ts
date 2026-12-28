// Not from upstream. A request for exactly the path of a route without path
// syntax matches without its regular expression (plainMatcher in
// src/router/lib/layer.ts). What a handler sees is compared with Express
// 5.3.0's, for the paths and requests where the two could part: one that is the
// text of a pattern, another case, slashes at the end, and mount paths. (A path
// of slashes alone differs from 5.3.0 on purpose: see fork-slash-mounts.ts.)

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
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
    '/a?x=1',
    '/%C3%A9',
    '/A%20B'
  ])
].map((url) => (url === '/é' ? '/%C3%A9' : url))

describe('a path without syntax (fork)', function () {
  for (const options of [{}, { strict: true }, { caseSensitive: true }, { strict: true, caseSensitive: true }]) {
    for (const kind of ['get', 'use'] as const) {
      it(`${kind}() matches as in Express 5.3.0 with ${JSON.stringify(options)}`, async function () {
        for (const list of [
          paths,
          [
            ['/a', '/:id', '/b'],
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
                const plain = Object.getPrototypeOf(params) === null
                res.json({ url, baseUrl, path: req.path, params, plain })
              })
              app.use(router)
              app.use((_req, res) => void res.status(404).json('no match'))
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
    assert.deepStrictEqual(own && Object.getPrototypeOf(own.params), null)
    assert.deepStrictEqual(match('/a/B'), { ...(own as object), path: '/a/B' })
    assert.strictEqual(match('/a/b/c'), false)
  })

  it('runs no regular expression for exactly its path', function () {
    const layers = [layerOf('/a'), layerOf('/a', 'use')]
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
