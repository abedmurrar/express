// Not in router 2.2.0 or 2.3.0: the router's per-request debug calls are
// made only when the `router` namespace is enabled, which handle() reads once
// per request (`debugging`), so a request with DEBUG off doesn't build their
// arguments or run debug's `enabled` getter for every middleware. With it
// on, including when it is turned on after the app is made, the lines are the
// same as before.

import assert from 'node:assert'
import util from 'node:util'
import debug from 'debug'
import express from '../../'
import request from 'supertest'

// Sends GET /api/users through a plain middleware, a middleware mounted at
// /api and a route, with the `router` namespace enabled or not, and returns
// the lines it logged through debug, without their dates.
async function logged(enabled) {
  const app = express()
  app.use(function plain(req, res, next) {
    next()
  })
  app.use('/api', function mounted(req, res, next) {
    next()
  })
  app.get('/api/users', function (req, res) {
    res.end('users')
  })

  const previous = debug.disable()
  const log = debug.log
  const lines = []
  debug.log = function () {
    lines.push(util.format.apply(util, arguments).replace(/^\S+ /, ''))
  }
  if (enabled) debug.enable('router')

  try {
    await request(app).get('/api/users').expect(200, 'users')
  } finally {
    debug.disable()
    if (previous) debug.enable(previous)
    debug.log = log
  }

  return lines
}

describe('router debug lines (fork)', function () {
  it('logs each step when the router namespace is enabled after the app is made', async function () {
    assert.deepStrictEqual(await logged(true), [
      'router dispatching GET /api/users',
      'router plain  : /api/users',
      'router trim prefix (/api) from url /api/users',
      'router mounted /api : /api/users'
    ])
  })

  it('logs nothing when it is not', async function () {
    assert.deepStrictEqual(await logged(false), [])
  })
})
