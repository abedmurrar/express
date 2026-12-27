// The fork remembers parsed headers and the answers made from them. Whatever a
// handler does to an object it got from one request must not reach the next one:
// 5.5.2 remembered the array of req.accepts(''), so a change to it did.
//
// Each case gets a value, damages it as deep as it goes, and sends the same
// request again. Every answer must be the first one, from objects no earlier
// request had.

import assert from 'node:assert'
import express from '..'
import { listen } from './property/support'

const NEGOTIATE = ['accepts', 'acceptsCharsets', 'acceptsEncodings', 'acceptsLanguages']
const ARGUMENTS = [[], [''], [undefined], [[]], ['html'], ['*/*'], ['utf-8', 'en'], [['gzip', 'json']]]

const cases: Record<string, (req) => unknown> = {
  'req.range(10)': (req) => req.range(10),
  'req.range(100, { combine: true })': (req) => req.range(100, { combine: true })
}
for (const method of NEGOTIATE) {
  for (const args of ARGUMENTS) {
    const written = args.map((arg) => (arg === undefined ? 'undefined' : JSON.stringify(arg))).join(', ')
    cases[`req.${method}(${written})`] = (req) => req[method](...args)
  }
}
for (const property of ['query', 'params', 'body', 'subdomains', 'ips', 'headers']) {
  cases['req.' + property] = (req) => req[property]
}

const HEADERS = [
  {},
  {
    accept: 'text/html;level=1, application/json;q=0.5',
    'accept-charset': 'utf-8, x;q=0.1',
    'accept-encoding': 'gzip, br;q=0.5',
    'accept-language': 'en, fr;q=0.2',
    range: 'bytes=0-1,3-4'
  },
  { accept: '', 'accept-charset': '', 'accept-encoding': '', 'accept-language': '', range: 'bytes=x' },
  { accept: '*/*', 'accept-charset': '*', 'accept-encoding': '*', 'accept-language': '*', range: 'items=1-2' }
]
const REQUESTS = [
  { path: '/users/a%20b?a=1&b=2&b=3' },
  { path: '/users/1?a[b]=1&c[]=2' },
  { method: 'POST', path: '/users/1', type: 'application/json', body: '{"a":[1,{"b":2}]}' },
  { method: 'POST', path: '/users/1', type: 'application/x-www-form-urlencoded', body: 'a=1&b=2&b=3' }
]

// `value` and every object in it
function objectsIn(value, found = new Set<object>()): Set<object> {
  if (value !== null && typeof value === 'object' && !found.has(value)) {
    found.add(value)
    for (const key of Object.keys(value)) objectsIn(value[key], found)
  }
  return found
}

function damage(object) {
  for (const key of Object.keys(object)) object[key] = 'damaged'
  if (Array.isArray(object)) object.push('damaged')
  object.damaged = true
}

describe('what a handler does to a value stays in its request', function () {
  let current: (req) => unknown
  let given: Set<object>
  let server

  before(async function () {
    const app = express()
    app.set('query parser', 'extended')
    app.set('trust proxy', true)
    app.use(express.json(), express.urlencoded({ extended: true }))
    app.all('/users/:id', function (req, res) {
      const value = current(req)
      const answer = JSON.stringify(value) ?? 'undefined'
      for (const object of objectsIn(value)) {
        assert.ok(!given.has(object), 'an earlier request had this object')
        given.add(object)
        damage(object)
      }
      res.end(answer)
    })
    server = await listen(app)
  })

  after(function () {
    return server.close()
  })

  for (const name of Object.keys(cases)) {
    it(name, async function () {
      current = cases[name]
      for (const headers of HEADERS) {
        for (const { type, ...request } of REQUESTS) {
          given = new Set()
          const answers = []
          for (let i = 0; i < 3; i++) {
            const { status, body } = await server.request({
              ...request,
              headers: {
                host: 'a.b.example.com',
                'x-forwarded-for': '1.2.3.4, 5.6.7.8',
                ...(type && { 'content-type': type, 'content-length': request.body.length }),
                ...headers
              }
            })
            answers.push(status + ' ' + body)
          }
          assert.match(answers[0], /^200 /)
          assert.deepStrictEqual(answers, [answers[0], answers[0], answers[0]])
        }
      }
    })
  }
})
