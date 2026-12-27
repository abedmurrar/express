'use strict'

// node -r ./local-only.cjs run.cjs <tool> <folder with node_modules/express> [subscribe]
// Prints what the tool recorded, as JSON. scripts/monitoring-tools.js runs it.

const { tracingChannel } = require('node:diagnostics_channel')
const path = require('node:path')

const [tool, folder, subscribe] = process.argv.slice(2)

// the tool first: it patches Express as it loads
const report = require('./' + tool + '.cjs')
const run = require('./app.cjs')

if (subscribe) tracingChannel('express.router.request').subscribe({ start() {} })

report(() => run(require(path.join(folder, 'node_modules', 'express')))).then((lines) => {
  process.stdout.write(JSON.stringify(lines) + '\n', () => process.exit())
})
