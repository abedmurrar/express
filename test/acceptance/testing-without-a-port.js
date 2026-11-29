'use strict'

const assert = require('node:assert')
const childProcess = require('node:child_process')
const path = require('node:path')

const example = path.join(__dirname, '..', '..', 'examples', 'testing-without-a-port')

describe('testing-without-a-port', function () {
  it('should pass its own tests, run as documented', function () {
    const run = childProcess.spawnSync(process.execPath, ['--test', path.join(example, 'test.js')], {
      encoding: 'utf8'
    })

    assert.strictEqual(run.status, 0, run.stdout + run.stderr)
    assert.match(run.stdout, /pass 5\n/)
    assert.match(run.stdout, /fail 0\n/)
  })
})
