'use strict'

const { registerInstrumentations } = require('@opentelemetry/instrumentation')
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express')
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http')
const { InMemorySpanExporter, SimpleSpanProcessor } = require('@opentelemetry/sdk-trace-base')
const { NodeTracerProvider } = require('@opentelemetry/sdk-trace-node')

const exporter = new InMemorySpanExporter()
const tracerProvider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] })
tracerProvider.register()
registerInstrumentations({
  tracerProvider,
  instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()]
})

const CLIENT = 2 // SpanKind.CLIENT: the requests of the client

module.exports = async function report(run) {
  const lines = await run()
  for (const span of exporter.getFinishedSpans()) {
    if (span.kind !== CLIENT) lines.push('span ' + span.name + ' route ' + span.attributes['http.route'])
  }
  return lines
}
