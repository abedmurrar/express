// Not in router 2.2.0: layer.match() skips the regular expression when the
// path doesn't start with the pattern's leading text. Skipping a guard such as app.use('/admin', auth)
// for a path its expression would match is how other routers' fast paths
// shipped authorization bypasses, so the first tests compare every decision
// with the layer's own matchers, which still run the expression on any path.

import assert from 'node:assert'
import Layer from '../../lib/router/lib/layer'

const PATTERNS = [
  '/',
  '',
  '/admin',
  '/admin/',
  '/Admin/Users',
  '/users/:id',
  '/users/:id/posts',
  '/a{/b}',
  '{/x}/y',
  '/a{/:b}',
  '/files/*rest',
  '/:id',
  '/\\:literal',
  '/caf\u00e9/:x',
  '/\u03c3/:x',
  '/k',
  '/s',
  '/i',
  '/a\\[b\\]',
  '/a@b',
  'abc'
]

const INPUTS = [
  '',
  '/',
  '/admin',
  '/ADMIN',
  '/Admin/x',
  '/aDmIn/',
  '/admin2',
  '/admi',
  '/admin%2Fx',
  '/admin users',
  '/Admin/Users',
  '/admin/users',
  '/users/1',
  '/USERS/1',
  '/Users/1/posts',
  '/user/1',
  '/a',
  '/A/B',
  '/a/b',
  '/a/c',
  '/x/y',
  '/X/Y',
  '/y',
  '/files/a/b',
  '/FILES/a',
  '/:literal',
  '/:LITERAL',
  '/caf\u00e9/1',
  '/CAF\u00c9/1',
  '/caf/1',
  '/\u03c3/1',
  '/\u03a3/1',
  '/\u03c2/1',
  '/\u212a',
  '/\u017f',
  '/\u0131',
  '/\u0130',
  '/K',
  '/S',
  '/I',
  '/a[b]',
  '/A[B]',
  '/a{b}',
  '/a@b',
  '/a`b',
  'abc',
  'ABC',
  '//admin'
]

// what match() decided before: a layer mounted at / matches any path
// (router 2.2.0's own fast path), any other runs its expressions
function unfiltered(layer, path) {
  return layer.slash || layer.matchers.some((m) => m(path) !== false)
}

describe('fork: layer.match() skips what its pattern rules out', function () {
  for (const sensitive of [false, true]) {
    for (const strict of [false, true]) {
      for (const end of [true, false]) {
        it(`decides as its expression does (sensitive: ${sensitive}, strict: ${strict}, end: ${end})`, function () {
          let matched = 0
          for (const pattern of PATTERNS) {
            const layer = new Layer(pattern, { sensitive, strict, end }, function handle() {})
            for (const input of INPUTS) {
              const got = layer.match(input)
              assert.strictEqual(got, unfiltered(layer, input), JSON.stringify([pattern, input]))
              if (got) matched++
            }
          }
          // the comparison means something only if both answers occur
          assert.ok(matched > 20, String(matched))
        })
      }
    }
  }

  it('decides as its expression does for each entry of a path array', function () {
    const layer = new Layer(['/a', /^\/b/i, ['/c', '/d/:id'], '/E/:x'], { end: true }, function handle() {})
    for (const input of ['/a', '/A', '/b', '/B/x', '/c', '/C', '/d/1', '/D/1', '/e/1', '/E/1', '/f']) {
      assert.strictEqual(layer.match(input), unfiltered(layer, input), input)
    }
  })

  it('keeps the leading text in lower case unless case sensitive, up to its first non-ASCII character', function () {
    const handle = function handle() {}
    assert.deepStrictEqual(new Layer('/Admin/Users/', {}, handle).literals, ['/admin/users'])
    assert.deepStrictEqual(new Layer('/Admin/Users/', { strict: true }, handle).literals, ['/admin/users/'])
    assert.deepStrictEqual(new Layer('/Admin/:id', { sensitive: true }, handle).literals, ['/Admin/'])
    assert.deepStrictEqual(new Layer('/Caf\u00e9s/:x', {}, handle).literals, ['/caf'])
    assert.deepStrictEqual(new Layer('{/x}/y', {}, handle).literals, [''])
    assert.deepStrictEqual(new Layer(['/a', /b/, ['/c']], {}, handle).literals, ['/a', '', ''])
  })
})
