'use strict'

// Datadog with its App and API Protection on, and every one of its default
// rules set to block: a request with an attack in it gets a 403.

const fs = require('node:fs')
const path = require('node:path')

const tracer = path.dirname(require.resolve('dd-trace/package.json'))
const rules = JSON.parse(
  fs.readFileSync(path.join(tracer, 'packages', 'dd-trace', 'src', 'appsec', 'recommended.json'), 'utf8')
)
for (const rule of rules.rules) rule.on_match = ['block']
const file = path.join(__dirname, 'datadog-rules.json')
fs.writeFileSync(file, JSON.stringify(rules))

Object.assign(process.env, { DD_APPSEC_ENABLED: 'true', DD_APPSEC_RULES: file, DD_APPSEC_SCA_ENABLED: 'false' })

module.exports = require('./datadog.cjs')
