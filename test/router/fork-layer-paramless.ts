// Not in router 2.2.0: layer.match() skips Object.keys() for a pattern that
// has no params, since its match has none: on path-to-regexp's null-prototype
// params object, Object.keys() costs more than the regular expression.

import assert from 'node:assert'
import express from '../../'
import Layer from '../../lib/router/lib/layer'
import pathRegexp from '../../lib/path-to-regexp'
import request from 'supertest'

describe('fork: layer.match() reads no params from a path that has none', function () {
  it('knows which patterns have params', function () {
    const handle = function handle() {}
    assert.deepStrictEqual(new Layer('/a{/b}', {}, handle).paramless, [true])
    assert.deepStrictEqual(new Layer('/a{/:b}', {}, handle).paramless, [false])
    assert.deepStrictEqual(new Layer('/files/*rest', {}, handle).paramless, [false])
    assert.deepStrictEqual(new Layer(['/a', /^\/b/, ['/c']], {}, handle).paramless, [true, false, false])
    // an escaped colon counts as a param: match() then calls Object.keys()
    const escaped = new Layer('/a\\:b', { end: true }, handle)
    assert.deepStrictEqual(escaped.paramless, [false])
    assert.strictEqual(escaped.match('/a:b'), true)
    assert.deepStrictEqual(escaped.keys, [])
  })

  it("tells them from the path's characters, without parsing it", function () {
    const parse = pathRegexp.parse
    let calls = 0
    pathRegexp.parse = function (...args: Parameters<typeof parse>) {
      calls++
      return parse(...args)
    }
    try {
      const handle = function handle() {}
      new Layer('/users/:id', {}, handle)
      new Layer('/about', { strict: true }, handle)
      new Layer(['/a{/b}', '/files/*rest'], {}, handle)
    } finally {
      pathRegexp.parse = parse
    }
    assert.strictEqual(calls, 0)
  })

  it('stores a new empty array of keys for each match of such a path', function () {
    const handle = function handle() {}
    const layer = new Layer('/about', { end: true }, handle)
    assert.strictEqual(layer.match('/about'), true)
    const keys = layer.keys
    // the params are path-to-regexp's own object: on the 6.x line, version
    // 9's, whose prototype is a null-prototype object (version 8's has none)
    const own = pathRegexp.match('/about')('/about')
    assert.ok(own)
    assert.deepStrictEqual(
      [keys, Object.getPrototypeOf(layer.params), layer.path],
      [[], Object.getPrototypeOf(own.params), '/about']
    )
    assert.strictEqual(layer.match('/ABOUT/'), true)
    assert.notStrictEqual(layer.keys, keys, 'a new array for each match, as Object.keys() returns')
  })

  it('still reads the params of the entry that matched in a path array', function () {
    const layer = new Layer(['/a', '/b/:id', /^\/c\/(?<n>\d+)/], { end: true }, function handle() {})
    assert.strictEqual(layer.match('/a'), true)
    assert.deepStrictEqual(layer.keys, [])
    assert.strictEqual(layer.match('/b/7'), true)
    assert.deepStrictEqual([layer.keys, layer.params.id], [['id'], '7'])
    assert.strictEqual(layer.match('/c/9'), true)
    assert.deepStrictEqual(layer.keys, ['n'])
    assert.strictEqual(layer.match('/d'), false)
    assert.deepStrictEqual([layer.keys, layer.params], [['n'], undefined])
  })

  describe('an app', function () {
    function createApp(options?) {
      const app = express()
      if (options) app.set('case sensitive routing', true)
      app.use('/admin', (req, res, next) => {
        if (req.get('authorization') !== 'yes') return res.status(401).send('guarded')
        next()
      })
      app.get('/admin/:page', (req, res) => res.send('page ' + req.params.page))
      app.get('/users/:id', (req, res) => res.send('user ' + req.params.id))
      app.get('/about', (req, res) => res.send('about'))
      return app
    }

    it('runs a mounted guard, which has no params, for the path in any letter case', async function () {
      const app = createApp()
      for (const path of ['/admin/x', '/ADMIN/x', '/Admin/x', '/aDmIn/x']) {
        await request(app).get(path).expect(401, 'guarded')
      }
      await request(app).get('/ADMIN/x').set('Authorization', 'yes').expect(200, 'page x')
    })

    it('matches routes in any letter case', async function () {
      const app = createApp()
      await request(app).get('/USERS/7').expect(200, 'user 7')
      await request(app).get('/About').expect(200, 'about')
      await request(app).get('/abou').expect(404)
    })

    it('runs app.param for the entry with a param in an array whose later paths have none', async function () {
      const app = express()
      app.param('id', (req, res, next, id) => {
        if (id !== '7') return res.status(403).send('refused ' + id)
        next()
      })
      app.get(['/users/:id', '/about', '/help'], (req, res) => res.send('ok'))
      await request(app).get('/users/8').expect(403, 'refused 8')
      await request(app).get('/users/7').expect(200, 'ok')
      await request(app).get('/about').expect(200, 'ok')
    })

    it('matches only the same case with case sensitive routing', async function () {
      const app = createApp(true)
      await request(app).get('/admin/x').expect(401, 'guarded')
      await request(app).get('/ADMIN/x').set('Authorization', 'yes').expect(404)
      await request(app).get('/About').expect(404)
      await request(app).get('/about').expect(200, 'about')
    })
  })
})
