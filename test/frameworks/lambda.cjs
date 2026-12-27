'use strict'

// An app behind the two adapters that run Express on AWS Lambda. They call it
// with a request and a response that came from no socket, and read the answer
// from the response's headers and what was written to it.
//
// Not asked here: a path without a route, for which serverless-express answers
// 500 on Express 5.3.0 and 404 on the fork (test/fork-plain-object-socket.ts),
// and a 204, which has no ETag on the fork.

const { Readable } = require('node:stream')
const serverlessExpress = require('@codegenie/serverless-express')
const express = require('express')
const serverlessHttp = require('serverless-http')

const BINARY = ['application/octet-stream']

function createApp() {
  const app = express()
  app.set('trust proxy', '192.0.2.1')
  app.use(express.json(), express.urlencoded(), express.text())
  app.get('/text', (_req, res) => res.send('héllo'))
  app.get('/binary', (_req, res) => res.send(Buffer.from([0, 255, 1])))
  app.get('/request', (req, res) => {
    res.json({ ip: req.ip, protocol: req.protocol, host: req.host, query: req.query, path: req.path })
  })
  app.get('/cookies', (_req, res) => res.cookie('a', '1', { httpOnly: true }).cookie('b', '2').send('two'))
  app.get('/moved', (_req, res) => res.redirect(301, '/text'))
  app.get('/file', (_req, res) => res.sendFile('request.cjs', { root: __dirname }))
  app.get('/stream', (_req, res) => Readable.from(['one ', 'two']).pipe(res))
  app.get('/head', (_req, res) => res.set('X-First', '1').writeHead(201, { 'X-Second': '2' }).end('made'))
  app.get('/late', (_req, res) => setTimeout(() => res.type('txt').send('late'), 5))
  app.get('/thrown', async () => {
    throw Object.assign(new Error('refused'), { status: 403 })
  })
  app.post('/body', (req, res) => res.json({ body: req.body }))
  // the last handler, so that no request is left without one
  app.use((req, res) => res.status(404).json({ none: req.originalUrl }))
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }))
  return app
}

const REQUESTS = [
  ['GET', '/text'],
  ['HEAD', '/text'],
  ['GET', '/text', { 'if-none-match': '*' }],
  ['GET', '/binary'],
  ['GET', '/request?a=1&b=2'],
  ['GET', '/request', { 'x-forwarded-for': '198.51.100.7', 'x-forwarded-proto': 'http' }],
  ['GET', '/cookies'],
  ['GET', '/moved'],
  ['GET', '/file'],
  ['GET', '/file', { range: 'bytes=1-10' }],
  ['GET', '/stream'],
  ['GET', '/head'],
  ['GET', '/late'],
  ['GET', '/thrown'],
  ['GET', '/none'],
  ['POST', '/body', { 'content-type': 'application/json' }, '{"a":[1]}'],
  ['POST', '/body', { 'content-type': 'application/json' }, '{"a"'],
  ['POST', '/body', { 'content-type': 'application/x-www-form-urlencoded' }, 'a=1&b=2'],
  ['POST', '/body', { 'content-type': 'text/plain' }, 'té']
]

/** The event API Gateway sends for a request (payload format 2.0). */
function createEvent(method, url, headers, body) {
  const [path, query = ''] = url.split('?')
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: query,
    headers: { host: 'app.test', ...headers },
    requestContext: { domainName: 'app.test', http: { method, path, protocol: 'HTTP/1.1', sourceIp: '192.0.2.1' } },
    body,
    isBase64Encoded: false
  }
}

module.exports = async function run() {
  const adapters = {
    'serverless-http': serverlessHttp(createApp(), { binary: BINARY }),
    'serverless-express': serverlessExpress({ app: createApp(), binarySettings: { contentTypes: BINARY } })
  }
  const lines = []
  for (const [name, handler] of Object.entries(adapters)) {
    for (const [method, url, headers, body] of REQUESTS) {
      const answer = await handler(createEvent(method, url, headers, body), {})
      delete answer.headers['x-powered-by']
      lines.push([name, method, url, JSON.stringify(answer)].join(' | '))
    }
  }
  return lines
}
