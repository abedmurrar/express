// Not in Express 5.3.0: req.accepts() remembers its answer for an Accept
// header and a list of types (src/request.ts). Every answer must be the one
// negotiating gives, on the first request and on the ones after it, so each
// handler here also asks the vendored accepts directly, which keeps nothing.

import assert from 'node:assert'
import request from 'supertest'
import express from '../'
import accepts from '../lib/accepts'

// each entry is the arguments of one req.accepts() call
function app(calls: unknown[][]) {
  const app = express()
  app.use(function (req, res) {
    res.json(
      calls.map(function (args) {
        const accept = accepts(req)
        return { ours: (req.accepts as any)(...args), negotiated: (accept.types as any)(...args) }
      })
    )
  })
  return app
}

async function answers(calls: unknown[][], accept: string, times = 3) {
  const server = app(calls)
  const all = []
  for (let i = 0; i < times; i++) {
    const res = await request(server).get('/').set('Accept', accept).expect(200)
    for (const { ours, negotiated } of res.body) assert.deepStrictEqual(ours, negotiated)
    all.push(res.body.map((answer) => answer.ours))
  }
  return all
}

describe('req.accepts() remembered answers', function () {
  it('gives each list its own answer under the same Accept header', async function () {
    // the last list ends as the first does
    const all = await answers(
      [[['html', 'json']], [['json', 'html']], ['json', 'html'], [['html', 'json']], [['xml', 'json']]],
      '*/*'
    )
    for (const got of all) assert.deepStrictEqual(got, ['html', 'json', 'json', 'html', 'xml'])
  })

  it('gives each Accept header its own answer for the same list', async function () {
    const list = [['json', 'html']]
    assert.deepStrictEqual(await answers(list, 'application/json'), [['json'], ['json'], ['json']])
    assert.deepStrictEqual(await answers(list, 'text/html'), [['html'], ['html'], ['html']])
    assert.deepStrictEqual(await answers(list, 'image/png'), [[false], [false], [false]])
  })

  it('negotiates a type with a NUL in it, which joins like two types', async function () {
    // the second list's one type joins to the first list's key
    const all = await answers(
      [['text/html', 'application/json'], ['text/html\u0000application/json']],
      'application/json'
    )
    for (const got of all) assert.deepStrictEqual(got, ['application/json', false])
  })

  it('negotiates a String object, which joins as its text', async function () {
    // eslint-disable-next-line no-new-wrappers
    const all = await answers([['application/json'], [new String('application/json')]], 'application/json')
    for (const got of all) assert.deepStrictEqual(got, ['application/json', false])
  })

  it('answers a header longer than it keeps as negotiating does', async function () {
    const accept = 'text/x-' + 'a'.repeat(1100) + ', application/json;q=0.5'
    const all = await answers([[['html', 'json']], ['json']], accept)
    for (const got of all) assert.deepStrictEqual(got, ['json', 'json'])
  })

  it('answers an empty Accept header with the first type', async function () {
    const all = await answers([[['html', 'json']], ['json', 'html']], '')
    for (const got of all) assert.deepStrictEqual(got, ['html', 'json'])
  })

  it('gives a new array of every accepted type each time', async function () {
    const server = express()
    server.use(function (req, res) {
      const first = req.accepts() as string[]
      first.push('changed')
      res.json([first, req.accepts()])
    })
    for (let i = 0; i < 2; i++) {
      await request(server)
        .get('/')
        .set('Accept', 'text/html, application/json')
        .expect(200, [
          ['text/html', 'application/json', 'changed'],
          ['text/html', 'application/json']
        ])
    }
  })

  it('throws for a list with a number in it, every time, as negotiating does', async function () {
    const server = express()
    server.use(function (req, res) {
      const errors = []
      for (let i = 0; i < 2; i++) {
        try {
          ;(req.accepts as any)(['html', 1])
        } catch (err) {
          errors.push(err.constructor.name)
        }
      }
      res.json(errors)
    })
    await request(server).get('/').set('Accept', 'text/html').expect(200, ['TypeError', 'TypeError'])
  })
})
