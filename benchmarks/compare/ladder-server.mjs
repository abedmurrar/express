// node ladder-server.mjs <step> <port> [express dir]: one server per rung.
import http from 'node:http'
import { hash } from 'node:crypto'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const [step, port, dir] = process.argv.slice(2)
const BODY = 'Hello World!'
const TAG = 'W/"c-Lve95gjOVATpfV8EL5X4nxwjKHE"'
const four = (res, tag, len) => {
  res.setHeader('X-Powered-By', 'Express')
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Content-Length', String(len))
  res.setHeader('ETag', tag)
}
const sha = (b) => 'W/"c-' + hash('sha1', b, 'base64').substring(0, 27) + '"'
const plain = {
  'node: 1 header, string': (_q, res) => { res.setHeader('Content-Type', 'text/plain'); res.end(BODY) },
  'node: 4 headers, string': (_q, res) => { four(res, TAG, 12); res.end(BODY) },
  'node: 4 headers, Buffer': (_q, res) => { four(res, TAG, 12); res.end(Buffer.from(BODY)) },
  'node: 4 headers, sha1, Buffer': (_q, res) => { const b = Buffer.from(BODY); four(res, sha(b), b.length); res.end(b) },
  'node: 4 headers, sha1, latin1 string': (_q, res) => { four(res, sha(BODY), Buffer.byteLength(BODY)); res.end(BODY, 'latin1') }
}
const ex = {
  'app: use(res.end), no x-powered-by': (e, a) => { a.disable('x-powered-by'); a.use((_q, res) => { res.end(BODY) }) },
  'app: get(res.end), no x-powered-by': (e, a) => { a.disable('x-powered-by'); a.get('/', (_q, res) => { res.end(BODY) }) },
  'app: get(res.send), no etag, no x-powered-by': (e, a) => { a.disable('x-powered-by'); a.disable('etag'); a.get('/', (_q, res) => { res.send(BODY) }) },
  'app: get(res.send), no x-powered-by': (e, a) => { a.disable('x-powered-by'); a.get('/', (_q, res) => { res.send(BODY) }) },
  'app: get(res.send), defaults': (e, a) => { a.get('/', (_q, res) => { res.send(BODY) }) }
}
const ready = () => process.send('ready')
for (const name of (process.env.PRELOAD ?? '').split(',').filter(Boolean)) await import(name)
if (plain[step]) http.createServer(plain[step]).listen(port, '127.0.0.1', ready)
else if (step.startsWith('classes: ')) {
  const { withPrototype } = require(dir + '/lib/utils.js')
  const IM = withPrototype(http.IncomingMessage, Object.create(http.IncomingMessage.prototype))
  const SR = withPrototype(http.ServerResponse, Object.create(http.ServerResponse.prototype))
  http.createServer({ IncomingMessage: IM, ServerResponse: SR }, plain[step.slice(9)]).listen(port, '127.0.0.1', ready)
} else if (step === 'fastify') {
  const { default: Fastify } = await import('fastify'); const a = Fastify(); a.get('/', async () => BODY); await a.listen({ port: Number(port), host: '127.0.0.1' }); ready()
} else {
  const express = require(dir); const app = express(); ex[step](express, app); app.listen(port, '127.0.0.1', ready)
}
process.on('message', (m) => {
  if (m === 'cpu') process.send(process.cpuUsage())
  if (m === 'exit') process.exit(0)
})
