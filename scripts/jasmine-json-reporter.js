'use strict'

// A Jasmine reporter for scripts/ecosystem-suites.js: writes the name and the
// status of each test that ran, and why it failed, to the file ECOSYSTEM_REPORT
// names, as Jasmine has no JSON reporter of its own.

const fs = require('node:fs')

module.exports = class JsonReporter {
  constructor() {
    this.tests = []
  }

  specDone(result) {
    if (result.status === 'passed' || result.status === 'failed') {
      const failure = result.failedExpectations[0]
      this.tests.push({ fullName: result.fullName, status: result.status, message: failure && failure.message, stack: failure && failure.stack })
    }
  }

  jasmineDone() {
    fs.writeFileSync(process.env.ECOSYSTEM_REPORT, JSON.stringify(this.tests))
  }
}
