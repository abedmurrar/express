// Apps, middleware and monitoring tools replace Express's public methods
// (res.send, res.set, Router.prototype.handle, ...) and count on Express to
// call theirs. This wraps every method and getter of the five public
// prototypes, on Express 5.3.0 and on this repository, runs the differential
// scenarios on both, and requires the same calls to set up each app and to
// answer its request.

import assert from 'node:assert'
import http from 'node:http'
import baseline from 'express-baseline'
import ours from '../..'
import { allowed as allowedGenerated, scenarios as generated } from './generated'
import { allowed, scenarios } from './scenarios'
import { close, sequence, useFixedClock } from './support'

const { helperMethods, methods } = require('../../lib/router/lib/methods')

// Calls 5.3.0 makes and the fork may leave out, and the other way round.
const FEWER: Record<string, string> = {
  'app.enable("x-powered-by")': 'Express 6.x does not send X-Powered-By',
  'app.set("x-powered-by", boolean)': 'the same (app.enable calls app.set)',
  'app.enabled("x-powered-by")': 'the same',
  'app.set("x-powered-by")': 'the same (app.enabled calls app.set)',
  'app.get("json escape")': '6.x keeps one JSON serializer for the three settings',
  'app.set("json escape")': 'the same (app.get calls app.set)',
  'res.set("ETag", string)': '6.x makes an ETag only where a 304 can follow',
  'res.get("ETag")': 'req.fresh reads it only when the request has a condition',
  'res.get("Last-Modified")': 'req.fresh reads it only when the request has a condition'
}
const MORE: Record<string, string> = {
  'app.enabled("case sensitive routing")': 'a mounted app inherits the routing settings',
  'app.set("case sensitive routing")': 'the same (app.enabled calls app.set)',
  'app.enabled("strict routing")': 'a mounted app inherits the routing settings',
  'app.set("strict routing")': 'the same (app.enabled calls app.set)',
  'app.get("json serializer")': '6.x keeps one JSON serializer for the three settings',
  'app.set("json serializer")': 'the same (app.get calls app.set)',
  'app.enabled("strict mount routing")': 'a setting 5.3.0 does not have',
  'app.set("strict mount routing")': 'the same (app.enabled calls app.set)',
  'res.get("Transfer-Encoding")': 'res.redirect: no Content-Length next to it',
  'app.get("view engines")': 'the engines of a mounted app',
  'app.set("view engines")': 'the same (app.get calls app.set)'
}

// Scenarios with another response on 6.x (MIGRATING-6.md), by their name up to the first " | "
const OTHER_ON_SIX = new Set([
  // res.redirect() throws
  'res.redirect ""',
  'res.redirect undefined',
  'res.redirect 42',
  'res.redirect "/foo", 301',
  'res.redirect "301", "/foo"',
  // a 400
  'express.json proto key',
  // no ETag for an error
  'custom etag calls: throws, then again for the error handler'
])

// app.all(): on 6.x only the common HTTP methods have a helper
for (const method of methods) {
  if (helperMethods.includes(method)) continue
  FEWER['Route.' + method + '(function)'] = '6.x has no helper for it'
  MORE['Route.method(' + JSON.stringify(method) + ', function)'] = '6.x adds it with route.method()'
}

let calls: Map<string, number>

function describeArgument(value: unknown, index: number) {
  if (value === null) return 'null'
  if (typeof value === 'string' && index === 0) return JSON.stringify(value)
  return typeof value
}

function count(name: string) {
  calls.set(name, (calls.get(name) ?? 0) + 1)
}

/** Wraps `target`'s own methods and getters. Returns a function that puts them back. */
function wrap(target: object, label: string) {
  const originals = Object.getOwnPropertyDescriptors(target)
  for (const [name, original] of Object.entries(originals)) {
    const { value, get } = original
    if (name === 'constructor' || !original.configurable) continue
    if (typeof value === 'function') {
      const wrapped = function (this: unknown, ...args: unknown[]) {
        // the names of a scenario's own data are in the first argument of these
        const shown = name === 'send' || name === 'json' || name === 'jsonp' ? args.map(() => 'body') : args
        count(label + '.' + name + '(' + shown.map(describeArgument).join(', ') + ')')
        return value.apply(this, args)
      }
      Object.defineProperty(wrapped, 'length', { value: value.length })
      Object.defineProperty(target, name, { ...original, value: wrapped })
    } else if (get) {
      Object.defineProperty(target, name, {
        ...original,
        get() {
          count(label + '.' + name)
          return get.call(this)
        }
      })
    }
  }
  return () => Object.defineProperties(target, originals)
}

function wrapAll(express) {
  const restore = [
    wrap(express.application, 'app'),
    wrap(express.request, 'req'),
    wrap(express.response, 'res'),
    wrap(express.Router.prototype, 'Router'),
    wrap(express.Route.prototype, 'Route')
  ]
  return () => restore.forEach((f) => f())
}

function listen() {
  const side: { app: unknown; server: http.Server } = {
    app: null,
    server: http.createServer((req, res) => (side.app as http.RequestListener)(req, res))
  }
  return new Promise<typeof side>((resolve) => side.server.listen(0, '127.0.0.1', () => resolve(side)))
}

describe('differential: the public methods Express calls are the ones 5.3.0 calls', function () {
  useFixedClock()

  // Every scenario written by hand, and one in seven of the generated ones,
  // which cross the same calls with settings and headers. Not those that give
  // another response on purpose.
  const compared = [
    ...scenarios.filter((s) => !Object.hasOwn(allowed, s.name)),
    ...generated.filter((s, i) => i % 7 === 0 && !Object.hasOwn(allowedGenerated, s.name.split(' | ')[0]))
  ].filter((s) => s.setup && s.req && !OTHER_ON_SIX.has(s.name.split(' | ')[0]))

  const seen = new Set<string>()
  const log = console.error
  let restore: Array<() => void> = []
  let sides

  before(async function () {
    sides = [
      [await listen(), baseline],
      [await listen(), ours]
    ]
    restore = [wrapAll(baseline), wrapAll(ours)]
    console.error = () => {}
  })

  after(async function () {
    console.error = log
    restore.forEach((f) => f())
    for (const [side] of sides) await close(side.server)
  })

  async function callsOf([side, express], scenario) {
    calls = new Map()
    side.app = express()
    scenario.setup(side.app, express)
    await sequence(side.server, [scenario.req])
    await new Promise(setImmediate)
    return calls
  }

  for (const scenario of compared) {
    it(scenario.name, async function () {
      const expected = await callsOf(sides[0], scenario)
      const actual = await callsOf(sides[1], scenario)
      const differ: string[] = []
      for (const name of new Set([...expected.keys(), ...actual.keys()])) {
        const before = expected.get(name) ?? 0
        const now = actual.get(name) ?? 0
        if (before === now) continue
        if (Object.hasOwn(now < before ? FEWER : MORE, name)) seen.add((now < before ? 'fewer ' : 'more ') + name)
        else differ.push(name + ': ' + before + ' on 5.3.0, ' + now + ' here')
      }
      assert.deepStrictEqual(differ, [])
    })
  }

  // runs after the scenarios above (tests in a file run in order)
  it('differs for every allowed call', function () {
    const listed = [...Object.keys(FEWER).map((n) => 'fewer ' + n), ...Object.keys(MORE).map((n) => 'more ' + n)]
    assert.deepStrictEqual([...seen].sort(), listed.sort())
  })
})
