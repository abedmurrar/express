'use strict'

// path-to-regexp 8.4.2's src/redos.spec.ts, on node:test: recheck finds no
// catastrophic backtracking in the regular expression of each string path in
// the match cases.

const assert = require('node:assert')
const { check } = require('recheck')
const { pathToRegexp } = require('../../lib/path-to-regexp')
const { MATCH_TESTS } = require('./support/cases.js')

describe('redos', { concurrency: true }, () => {
  // Array regex currently has false positives.
  const cases = MATCH_TESTS.filter((x) => typeof x.path === 'string').map((x) => [x.path, pathToRegexp(x.path).regexp])

  for (const [path, regexp] of cases) {
    it(`${path} - ${regexp}`, { timeout: 10_000 }, async () => {
      const result = await check(regexp.source, regexp.flags)
      assert.strictEqual(result.status, 'safe')
    })
  }
})
