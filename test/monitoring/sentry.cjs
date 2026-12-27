'use strict'

const Sentry = require('@sentry/node')

const items = []
Sentry.init({
  dsn: 'http://key@127.0.0.1:1/1',
  tracesSampleRate: 1,
  sendClientReports: false,
  transport: () => ({
    async send([, envelope]) {
      for (const [header, payload] of envelope) items.push([header.type, payload])
      return {}
    },
    flush: async () => true
  })
})

module.exports = async function report(run) {
  const lines = await run()
  await Sentry.flush(5000)
  for (const [type, payload] of items) {
    if (type === 'event') {
      lines.push('error ' + payload.exception.values[0].value + ' in ' + payload.transaction)
    }
    if (type !== 'span') continue
    for (const span of payload.items) {
      lines.push('span ' + span.name + ' route ' + span.attributes['http.route']?.value)
    }
  }
  // errors and spans are sent in batches of their own
  return lines.sort()
}
