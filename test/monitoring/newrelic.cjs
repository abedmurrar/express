'use strict'

// Node 24.15 to 24.19, 25.8+ and 26.0 to 26.6 stop with "Assertion failed:
// (next_channel_index_) < (kMaxChannels)" as this agent loads, without Express
// too: it opens more diagnostics channels than those versions allow.

Object.assign(process.env, {
  NEW_RELIC_NO_CONFIG_FILE: 'true',
  NEW_RELIC_APP_NAME: 'monitoring',
  NEW_RELIC_LICENSE_KEY: 'x'.repeat(40),
  NEW_RELIC_HOST: '127.0.0.1',
  NEW_RELIC_LOG_ENABLED: 'false'
})
const { agent } = require('newrelic')
// as once it has reached New Relic: until then it records no requests
agent.setState('started')

function names(trace, segment, depth) {
  return trace
    .getChildren(segment.id)
    .flatMap((child) => ['>'.repeat(depth) + ' ' + child.name, ...names(trace, child, depth + 1)])
}

// Read as each request ends, before the agent clears its errors.
const transactions = []
agent.on('transactionFinished', ({ name, statusCode, exceptions, trace }) => {
  const errors = exceptions.map(({ error }) => error.message)
  transactions.push([name, statusCode, 'errors ' + errors, ...names(trace, trace.root, 1)].join(' '))
})

module.exports = async function report(run) {
  const lines = await run()
  await new Promise((resolve) => setTimeout(resolve, 200))
  return lines.concat(transactions)
}
