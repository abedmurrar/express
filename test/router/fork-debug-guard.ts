// The router's per-request debug lines: the same lines with its debug
// section enabled, and none with it off. On master the calls are behind
// `debug.enabled`, read once per request (not in router 2.2.0 or 2.3.0). On the 6.x line they're
// plain calls: util.debuglog's `enabled` getter costs more than a disabled
// call (VENDORED.md).
//
// On the 6.x line the router logs through Node's util.debuglog, which reads
// NODE_DEBUG once, when the process starts, so each case runs in a child
// process (as test/fork-router-warnings.ts does).

import assert from 'node:assert'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = path.join(__dirname, '..', '..')

// Sends GET /api/users through a plain middleware, a middleware mounted at
// /api and a route, in a child process with NODE_DEBUG=router or without
// NODE_DEBUG, and returns the router's lines ("ROUTER <pid>: message" comes
// back as "router message"). The child keeps the rest of this process's
// environment, so its coverage is still collected.
function logged(enabled) {
  const env = Object.assign({}, process.env)
  if (enabled) env.NODE_DEBUG = 'router'
  else delete env.NODE_DEBUG
  const script = [
    'const http = require("node:http")',
    'const express = require(' + JSON.stringify(ROOT) + ')',
    'const app = express()',
    'app.use(function plain(req, res, next) { next() })',
    'app.use("/api", function mounted(req, res, next) { next() })',
    'app.get("/api/users", function (req, res) { res.end("users") })',
    'const server = app.listen(0, "127.0.0.1", function () {',
    '  http.get({ host: "127.0.0.1", port: server.address().port, path: "/api/users" }, function (res) {',
    '    let body = ""',
    '    res.on("data", function (chunk) { body += chunk })',
    '    res.on("end", function () { process.stdout.write(body); server.close() })',
    '  })',
    '})'
  ].join('\n')
  const child = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8', env: env })
  assert.strictEqual(child.status, 0, child.stdout + child.stderr)
  assert.strictEqual(child.stdout, 'users')
  return child.stderr
    .split(/^ROUTER \d+: /m)
    .slice(1)
    .map(function (message) {
      return 'router ' + message.replace(/\n$/, '')
    })
}

describe('router debug lines (fork)', function () {
  it('logs each step when the router section is enabled', function () {
    // the first two are app.use()'s, when the app is made, which the
    // section shows from the start
    assert.deepStrictEqual(logged(true), [
      "router use '/' plain",
      "router use '/api' mounted",
      'router dispatching GET /api/users',
      'router plain  : /api/users',
      'router trim prefix (/api) from url /api/users',
      'router mounted /api : /api/users'
    ])
  })

  it('logs nothing when it is not', function () {
    assert.deepStrictEqual(logged(false), [])
  })
})
