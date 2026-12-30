// Not from upstream. After a layer mounted at a path, the router puts back the
// very `req.url` it cut the path from, when the layer left the rest alone. Router
// 2.2.0 joins the two parts again, which V8 has to copy and compare for the next
// layer. The URL has to read the same as there in every case: after a layer that
// changed it, and for the URLs that `url.parse()` reads in another way than they
// are written, where the path that was cut isn't what the URL starts with. So
// random routers run next to the same ones made with the router of Express 5.3.0.

import assert from 'node:assert'
import fc from 'fast-check'
import baseline from 'express-baseline'
import express from '../..'
import { check, timeout } from '../property/support'

const { PROPERTY_RUNS } = process.env
const RUNS = PROPERTY_RUNS ? Number(PROPERTY_RUNS) : 500

/** Every `req.url` and `req.baseUrl` that the layers of a router see, and the last ones. */
function seen(Router, layers, url): Promise<string[]> {
  const router = Router()
  const urls: string[] = []
  const see = (req) => urls.push(JSON.stringify(req.url) + ' at ' + JSON.stringify(req.baseUrl))

  for (const { path, to, nested } of layers) {
    let whole = ''
    router.use(function (req, res, next) {
      whole = req.url
      next()
    })
    const layer = function (req, res, next) {
      see(req)
      // not where the router added a slash, which is another matter (fork-url-rewrites.ts)
      const ownSlash = !/[\s\\]/.test(whole) && (whole.endsWith(req.url) || req.url.startsWith('http:'))
      if (to !== undefined && ownSlash) req.url = to
      next()
    }
    router.use(path, nested ? Router().use(nested, layer) : layer)
  }

  return new Promise(function (resolve) {
    const req = { method: 'GET', url, headers: {}, baseUrl: '' }
    router(req, {}, function (err) {
      see(req)
      resolve(urls.concat(err ? String(err.message) : 'done'))
    })
  })
}

describe('req.url after a layer mounted at a path', function () {
  this.timeout(timeout(RUNS, 40))

  const path = fc.constantFrom('/', '/a', '/a', '/a/b', '/A', '/a%20b', '/a%09', '/%C3%A9', '/:p')
  const url = fc
    .tuple(
      fc.constantFrom('', '', '', '', ' ', 'http://h', '\t'),
      fc.constantFrom('/a', '/a', '/A', '/a/b', '/a b', '/a\t', '/a%20b', '/é', '\\a', '//a', '/x', '*'),
      fc.constantFrom('', '/', '/b', '/b/c', '/long/enough/to/be/joined/later'),
      fc.constantFrom('', '', '?q=1', '?')
    )
    .map((parts) => parts.join(''))
  const layer = fc.record({
    path,
    nested: fc.option(path, { nil: undefined, freq: 3 }),
    to: fc.option(fc.constantFrom('/a', '/b', '/a/b?q=2', '/a b', '/'), { nil: undefined, freq: 4 })
  })

  it('is the one of Express 5.3.0', async function () {
    await check(
      fc.asyncProperty(fc.array(layer, { minLength: 1, maxLength: 5 }), url, async function (layers, url) {
        assert.deepStrictEqual(await seen(express.Router, layers, url), await seen(baseline.Router, layers, url))
      }),
      { numRuns: RUNS }
    )
  })

  const plain = { path: '/a', nested: undefined, to: undefined }

  it('is the same after a layer that left it alone', async function () {
    assert.deepStrictEqual(await seen(express.Router, [plain, plain], '/a/b?q=1'), [
      '"/b?q=1" at "/a"',
      '"/b?q=1" at "/a"',
      '"/a/b?q=1" at ""',
      'done'
    ])
  })

  it('is what the layer made of it', async function () {
    assert.deepStrictEqual(await seen(express.Router, [{ ...plain, to: '/c' }, plain], '/a/b?q=1'), [
      '"/b?q=1" at "/a"',
      '"/c" at "/a"',
      '"/a/c" at ""',
      'done'
    ])
  })

  it('is joined when the URL is written in another way than the path that matched', async function () {
    const layers = [{ ...plain, path: '/a%20b' }]
    const urls = ['"/" at "/a%20b"', '"/a%20b" at ""', 'done']
    assert.deepStrictEqual(await seen(baseline.Router, layers, '/a b/c'), urls)
    assert.deepStrictEqual(await seen(express.Router, layers, '/a b/c'), urls)
  })
})
