'use strict'

// Not from upstream. 6.x: the "json serializer" setting (#2422)
// replaces JSON.stringify in res.json(), res.jsonp() and
// res.send(object), so an app can use a schema-compiled serializer such as
// fast-json-stringify, or one that reads the response. It is called as
// serializer(value, res); "json escape" still applies to what it returns, and
// "json replacer" and "json spaces" are not used.

const assert = require('node:assert')
const express = require('../')
const request = require('supertest')

describe('"json serializer" setting (fork)', function () {
  it('serializes res.json() and gets the value and the response', async function () {
    const app = express()
    const calls = []
    app.set('json serializer', function (value, res) {
      calls.push([value, res])
      return '{"n":' + value.n + '}'
    })
    let response
    app.use(function (req, res) {
      response = res
      res.json({ n: 1, skipped: true })
    })
    await request(app).get('/').expect('Content-Type', 'application/json; charset=utf-8').expect(200, '{"n":1}')
    assert.strictEqual(calls.length, 1)
    assert.deepStrictEqual(calls[0][0], { n: 1, skipped: true })
    assert.strictEqual(calls[0][1], response)
  })

  it('serializes res.send(object) and res.jsonp()', async function () {
    const app = express()
    app.set('json serializer', () => '"custom"')
    app.get('/send', (req, res) => res.send({ a: 1 }))
    app.get('/jsonp', (req, res) => res.jsonp({ a: 1 }))
    await request(app).get('/send').expect('Content-Type', 'application/json; charset=utf-8').expect(200, '"custom"')
    await request(app).get('/jsonp?callback=cb').expect(200, '/**/ typeof cb === \'function\' && cb("custom");')
  })

  it('can read the request, through res.req', async function () {
    const app = express()
    app.set('json serializer', (value, res) => JSON.stringify(value, null, res.req.query.pretty ? 2 : 0))
    app.use((req, res) => res.json({ a: 1 }))
    await request(app).get('/').expect(200, '{"a":1}')
    await request(app).get('/?pretty=1').expect(200, '{\n  "a": 1\n}')
  })

  it('takes JSON.stringify itself: the response, as its replacer, is not used', async function () {
    const app = express()
    app.set('json serializer', JSON.stringify)
    app.use((req, res) => res.json({ a: [1, 'b'] }))
    await request(app).get('/').expect(200, '{"a":[1,"b"]}')
  })

  it('keeps "json escape" but not "json replacer" or "json spaces"', async function () {
    const app = express()
    app.set('json escape', true)
    app.set('json replacer', () => 'replaced')
    app.set('json spaces', 2)
    app.set('json serializer', () => '{"html":"<b>&</b>"}')
    app.use((req, res) => res.json({}))
    await request(app).get('/').expect(200, '{"html":"\\u003cb\\u003e\\u0026\\u003c/b\\u003e"}')
  })

  it('sends no body when the serializer returns undefined, as JSON.stringify(undefined) does', async function () {
    const app = express()
    app.set('json serializer', () => undefined)
    app.use((req, res) => res.json({ a: 1 }))
    const res = await request(app).get('/').expect('Content-Type', 'application/json; charset=utf-8').expect(200)
    assert.strictEqual(res.text, '')
  })

  it('goes to the error handler when the serializer throws', async function () {
    const app = express()
    app.set('json serializer', () => {
      throw new RangeError('no schema for this')
    })
    app.use((req, res) => res.json({ a: 1 }))
    app.use((err, req, res, next) => res.status(500).send(err.name + ': ' + err.message))
    await request(app).get('/').expect(500, 'RangeError: no schema for this')
  })

  it('is inherited by a sub-app, which can set its own', async function () {
    const app = express()
    const inherits = express()
    const own = express()
    app.set('json serializer', () => '"parent"')
    own.set('json serializer', () => '"own"')
    inherits.use((req, res) => res.json({}))
    own.use((req, res) => res.json({}))
    app.use('/inherits', inherits)
    app.use('/own', own)
    await request(app).get('/inherits').expect(200, '"parent"')
    await request(app).get('/own').expect(200, '"own"')
  })

  it('uses JSON.stringify again when the setting is unset', async function () {
    const app = express()
    app.set('json serializer', () => '"custom"')
    app.set('json serializer', undefined)
    app.use((req, res) => res.json({ a: 1 }))
    await request(app).get('/').expect(200, '{"a":1}')
  })
})
