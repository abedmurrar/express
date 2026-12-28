'use strict'

const records = []
const keep = (type) => (record, done) => {
  records.push([type, record])
  done?.()
}
const nothing = () => {}

require('elastic-apm-node').start({
  serviceName: 'monitoring',
  // in place of the client that sends to an APM server
  transport: () => ({
    config: nothing,
    addMetadataFilter: nothing,
    setExtraMetadata: nothing,
    lambdaStart: nothing,
    sendSpan: nothing,
    sendTransaction: keep('transaction'),
    sendError: keep('error'),
    sendMetricSet: nothing,
    flush: (options, done) => (done ?? options)?.(),
    supportsKeepingUnsampledTransaction: () => true,
    destroy: nothing
  }),
  centralConfig: false,
  cloudProvider: 'none',
  metricsInterval: '0s',
  logLevel: 'off'
})

module.exports = async function report(run) {
  const lines = await run()
  // errors are sent once their stack has been read
  await new Promise((resolve) => setTimeout(resolve, 500))
  const names = new Map()
  for (const [type, record] of records) {
    if (type !== 'transaction') continue
    names.set(record.id, record.name)
    lines.push('transaction ' + record.name + ' ' + record.result)
  }
  for (const [type, record] of records) {
    if (type === 'error') lines.push('error ' + record.exception.message + ' in ' + names.get(record.transaction_id))
  }
  return lines
}
