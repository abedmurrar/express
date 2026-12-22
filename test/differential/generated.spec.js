'use strict'

// Runs the generated scenarios (./generated.js) on Express 5.3.0 and on this
// repository, and requires byte-identical status, headers and body, like the
// hand-written scenarios in ./index.js.
//
// Two servers (one per side) stay up for the whole run, and each scenario
// swaps in a freshly built app, so a few thousand scenarios take seconds.

const assert = require('node:assert')
const http = require('node:http')
const util = require('node:util')
const baseline = require('express-baseline')
const ours = require('../..')
const { scenarios, groups, allowed } = require('./generated')
const { onSixX, loggedOnSixX, sequence, close, useFixedClock } = require('./support')

// res.cookie({ maxAge }) sets Expires to "now + maxAge", so the two servers
// stamp it a few milliseconds apart and it can fall on different seconds.
// Max-Age is still compared exactly, and Expires is only replaced when it is
// within two seconds of now + Max-Age. Any other value is kept, so a wrong
// Expires still shows up as a difference.
function normalise(name, value) {
  if (name !== 'set-cookie') return value
  const maxAge = /Max-Age=(-?\d+)/.exec(value)
  const expires = /Expires=([^;]+)/.exec(value)
  if (!maxAge || !expires) return value
  const drift = Date.parse(expires[1]) - (Date.now() + maxAge[1] * 1000)
  return Math.abs(drift) <= 2000 ? value.replace(expires[0], 'Expires=<now + Max-Age>') : value
}

function listen() {
  const side = { app: null }
  side.server = http.createServer(function (req, res) {
    side.app(req, res)
  })
  return new Promise(function (resolve) {
    side.server.listen(0, '127.0.0.1', function () {
      resolve(side)
    })
  })
}

// The error page and the error log (outside the test env) print the stack
// trace, whose file paths and line numbers always differ between the two
// copies. ./support.js strips it from the body, but a HEAD response has no
// body, only a Content-Length that counts it. So while a scenario runs,
// errors carry no stack frames: their "stack" is just "Name: message", and
// the error page and its length are compared exactly on every method.
//
// What the app logs with console.error is compared too. A logged message is
// cut to its first line, because some messages go on to list file paths
// (a failed require prints its "Require stack"). Express logs from a
// setImmediate scheduled just before the error page is sent, so the capture
// stays on for one more turn of the event loop after the response.
async function respond(side, express, scenario) {
  const logged = []
  const log = console.error
  const limit = Error.stackTraceLimit
  console.error = function (message) {
    // what 5.3.0 logs that 6.x doesn't (./support.js)
    if (express === baseline && !loggedOnSixX(message)) return
    logged.push(String(message).split('\n')[0])
  }
  Error.stackTraceLimit = 0
  let response
  try {
    const ex = onSixX(express)
    side.app = ex()
    scenario.setup(side.app, ex)
    response = (await sequence(side.server, [scenario.req], normalise))[0]
    await new Promise(setImmediate)
  } finally {
    console.error = log
    Error.stackTraceLimit = limit
  }
  response.logged = logged
  return response
}

describe('differential: generated scenarios match Express 5.3.0', function () {
  useFixedClock()

  let a
  let b
  // allowed calls whose responses differed
  const differed = new Set()

  before(async function () {
    a = await listen()
    b = await listen()
  })

  after(async function () {
    await close(a.server)
    await close(b.server)
  })

  scenarios.forEach(function (scenario) {
    it(scenario.name, async function () {
      const expected = await respond(a, baseline, scenario)
      const actual = await respond(b, ours, scenario)
      const call = scenario.name.split(' | ')[0]

      if (Object.hasOwn(allowed, call)) {
        if (!util.isDeepStrictEqual(actual, expected)) differed.add(call)
        return
      }

      assert.deepStrictEqual(actual, expected)
    })
  })

  // runs after the scenarios above (tests in a file run in order)
  it('differs from 5.3.0 for every allowed call', function () {
    Object.keys(allowed).forEach(function (call) {
      assert.ok(
        differed.has(call),
        'expected a difference for ' +
          call +
          ' (' +
          allowed[call] +
          '), but every response matched; remove it from `allowed`'
      )
    })
  })

  it('generates 1,000+ scenarios with unique names', function () {
    const names = scenarios.map(function (s) {
      return s.name
    })
    assert.ok(names.length >= 1000, 'only ' + names.length + ' scenarios')
    assert.strictEqual(new Set(names).size, names.length)
  })

  it('covers every pair of values in every group', function () {
    groups.forEach(function (g) {
      const sizes = g.factors.map(function (f) {
        return f.length
      })
      for (let i = 0; i < sizes.length; i++) {
        for (let j = i + 1; j < sizes.length; j++) {
          const seen = new Set(
            g.rows.map(function (row) {
              return row[i] * sizes[j] + row[j]
            })
          )
          assert.strictEqual(seen.size, sizes[i] * sizes[j], g.name + ': factors ' + i + ' and ' + j)
        }
      }
    })
  })
})
