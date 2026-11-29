'use strict'

// test/support/vitest-setup.js gives beforeEach and afterEach mocha's
// this.currentTest: the test, with its title, and its state once it has run.

const assert = require('node:assert')

describe('this.currentTest on Vitest', function () {
  const seen = []

  beforeEach(function () {
    seen.push(['before', this.currentTest.title, this.currentTest.state])
  })

  afterEach(function () {
    seen.push(['after', this.currentTest.title, this.currentTest.state])
  })

  it('a test that passes', function () {})

  it('a test with a done callback', function (done) {
    setImmediate(done)
  })

  it('names each test, with no state before it runs and "passed" after', function () {
    assert.deepStrictEqual(seen, [
      ['before', 'a test that passes', undefined],
      ['after', 'a test that passes', 'passed'],
      ['before', 'a test with a done callback', undefined],
      ['after', 'a test with a done callback', 'passed'],
      ['before', 'names each test, with no state before it runs and "passed" after', undefined]
    ])
  })
})
