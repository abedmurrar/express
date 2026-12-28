'use strict'

Object.assign(process.env, {
  DD_INSTRUMENTATION_TELEMETRY_ENABLED: 'false',
  DD_REMOTE_CONFIGURATION_ENABLED: 'false',
  DD_CRASHTRACKING_ENABLED: 'false'
})
require('dd-trace').init({ experimental: { exporter: 'log' }, startupLogs: false, runtimeMetrics: false })

// The log exporter writes each finished trace to stdout, as a line of JSON.
const traces = []
const write = process.stdout.write
process.stdout.write = function (chunk, ...args) {
  if (!String(chunk).startsWith('{"traces":')) return write.call(this, chunk, ...args)
  for (const trace of JSON.parse(chunk).traces) traces.push(trace)
  return true
}

module.exports = async function report(run) {
  const lines = await run()
  await new Promise((resolve) => setTimeout(resolve, 200))
  for (const trace of traces) {
    // the other traces are the requests of the client
    if (trace[0].name !== 'express.request') continue
    lines.push(
      trace
        .map((span) => span.name + ' ' + span.resource + ' route ' + span.meta['http.route'] + ' error ' + span.error)
        .join(', ')
    )
    // with datadog-code-security.cjs
    const found = trace[0].meta['_dd.iast.json']
    if (!found) continue
    for (const { type, location } of JSON.parse(found).vulnerabilities) {
      const file = location?.path?.replace(/^.*(?=node_modules)/, '') ?? 'the response'
      lines.push('weakness ' + type + ' in ' + file + ' at ' + trace[0].resource)
    }
  }
  return lines
}
