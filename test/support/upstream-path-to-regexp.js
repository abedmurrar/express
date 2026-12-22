'use strict'

// "Routes match with path-to-regexp 9" (MIGRATING-6.md): 6.x's router
// matches paths with path-to-regexp 9.0.1, and the `router` 2.2.0 that
// Express 5.3.0 installs uses 8.x. Loading this module gives that upstream
// router npm's 9.0.1 (the path-to-regexp-9.0.1 alias, not the vendored copy
// under test) in place of 8.x, so the tests that compare with upstream see
// only the differences 6.x makes on purpose. router/lib/layer.js reads
// `match` from its module's exports on each layer it builds, and those
// exports are plain properties. Each test file runs in its own worker, so
// only the files that load this module (through test/differential/support.js
// or test/router/support/trace.js) see the change.

const path = require('node:path')

const upstreamRouter = require.resolve('router', {
  paths: [path.dirname(require.resolve('express-baseline/package.json'))]
})
const upstreamPathToRegexp = require.resolve('path-to-regexp', { paths: [path.dirname(upstreamRouter)] })

Object.assign(require(upstreamPathToRegexp), require('path-to-regexp-9.0.1'))
