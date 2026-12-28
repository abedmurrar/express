'use strict'

// Datadog with its Code Security on, for every request and every weakness it
// finds: request input that reaches open(), weak hashes, unsafe cookies.

Object.assign(process.env, {
  DD_IAST_ENABLED: 'true',
  DD_IAST_REQUEST_SAMPLING: '100',
  DD_IAST_MAX_CONCURRENT_REQUESTS: '100',
  DD_IAST_VULNERABILITIES_PER_REQUEST: '100',
  DD_IAST_DEDUPLICATION_ENABLED: 'false',
  DD_APPSEC_SCA_ENABLED: 'false'
})

module.exports = require('./datadog.cjs')
