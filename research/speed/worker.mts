// benchmarks/count/worker.ts for other frameworks too: sends one scenario's
// request, as an in-memory http.IncomingMessage and http.ServerResponse, a
// fixed number of times. Count a run with valgrind as benchmarks/count does
// (see research/speed-plan.md for the command and the flags).
//
//   node research/speed/worker.mts <framework> <scenario> <requests>
//
// framework: fork (this checkout, called as app(req, res)), fork-listen (the
// same, with req and res made with the app's prototypes, as on a server made
// by app.listen()), express530 and fastify (from benchmarks/compare's
// dependencies: `npm --prefix benchmarks/compare install`), node-http.
import { Buffer } from 'node:buffer'
import http, { IncomingMessage, ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import querystring from 'node:querystring'
import { Duplex } from 'node:stream'
import { createApp, PAYLOAD, REQUESTS } from '../../benchmarks/count/scenarios.ts'

const require = createRequire(import.meta.url)
const compare = createRequire(new URL('../../benchmarks/compare/package.json', import.meta.url))
const root = new URL('../..', import.meta.url).pathname
type Handler = (req: IncomingMessage, res: ServerResponse) => void
let written: Buffer[] | null = []
const socket = new Duplex({
  read() {},
  write(chunk: Buffer, _e, cb) {
    written?.push(chunk)
    cb()
  }
})

let Req: typeof IncomingMessage = IncomingMessage
let Res: typeof ServerResponse = ServerResponse
// as app.listen()'s server makes them: with the app's prototypes already
function withPrototype(Base: Function, proto: object): any {
  function W() {
    return Reflect.construct(Base, arguments, W)
  }
  W.prototype = proto
  return W
}

function send(app: Handler, request: (typeof REQUESTS)['hello']): Promise<void> {
  const req = new Req(socket as never)
  req.method = request.method
  req.url = request.path
  req.httpVersion = '1.1'
  req.httpVersionMajor = 1
  req.httpVersionMinor = 1
  req.headers = { host: 'localhost' }
  req.rawHeaders = ['Host', 'localhost']
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    req.headers[name] = Buffer.from(value, 'latin1').toString('latin1')
    req.rawHeaders.push(name, value)
  }
  if (request.body !== undefined) {
    const length = String(Buffer.byteLength(request.body))
    req.headers['content-type'] = 'application/json'
    req.headers['content-length'] = length
    req.rawHeaders.push('Content-Type', 'application/json', 'Content-Length', length)
    req.push(request.body)
  }
  req.complete = true
  req.push(null)
  const res = new Res(req)
  res.shouldKeepAlive = true
  res.assignSocket(socket as never)
  return new Promise((resolve) => {
    res.on('finish', () => {
      res.detachSocket(socket as never)
      resolve()
    })
    app(req, res)
  })
}

const MIDDLEWARE = 10
const ROUTES = 100
const hello = (s: string) => s === 'hello' || s === 'mw10'

async function fastifyApp(scenario: string): Promise<Handler> {
  const Fastify = compare('fastify')
  let handler: Handler | undefined
  const app = Fastify({
    serverFactory: (h: Handler) => {
      handler = h
      return http.createServer(h)
    }
  })
  if (scenario === 'mw10') {
    app.decorateRequest('hits', 0)
    for (let i = 0; i < MIDDLEWARE; i++)
      app.addHook('onRequest', (req: { hits: number }, _r: unknown, done: () => void) => {
        req.hits++
        done()
      })
  }
  if (scenario === 'routes100') for (let i = 0; i < ROUTES; i++) app.get(`/r${i}/:id`, async (req: { params: { id: string } }) => req.params.id)
  if (scenario === 'params') app.get('/user/:id', async (req: { params: { id: string } }) => req.params.id)
  if (scenario === 'json') app.get('/', async () => PAYLOAD)
  if (scenario === 'post-json') app.post('/echo', async (req: { body: unknown }) => req.body)
  if (scenario === 'query') app.get('/search', async (req: { query: unknown }) => req.query)
  if (hello(scenario)) app.get('/', async () => 'Hello World!')
  await app.ready()
  return handler as Handler
}

function nodeHttpApp(scenario: string): Handler {
  const routes = scenario === 'routes100' ? Array.from({ length: ROUTES }, (_, i) => new RegExp(`^/r${i}/([^/]+)$`)) : []
  const middleware = scenario === 'mw10' ? MIDDLEWARE : 0
  const text = (res: ServerResponse, body: string, type = 'text/plain'): void => {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) })
    res.end(body)
  }
  return (req, res) => {
    const url = req.url ?? '/'
    const state: { hits?: number } = {}
    for (let i = 0; i < middleware; i++) state.hits = (state.hits ?? 0) + 1
    if (scenario === 'post-json' && req.method === 'POST' && url === '/echo') {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => text(res, JSON.stringify(JSON.parse(Buffer.concat(chunks).toString('utf8'))), 'application/json'))
      return
    }
    for (const re of routes) {
      const m = re.exec(url)
      if (m?.[1] !== undefined) return text(res, m[1])
    }
    const param = scenario === 'params' ? /^\/user\/([^/]+)$/.exec(url) : null
    if (param?.[1] !== undefined) return text(res, param[1])
    if (url === '/' && scenario === 'json') return text(res, JSON.stringify(PAYLOAD), 'application/json')
    if (scenario === 'query' && url.startsWith('/search?')) return text(res, JSON.stringify(querystring.parse(url.slice(8))), 'application/json')
    if (url === '/' && hello(scenario)) return text(res, 'Hello World!')
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not Found')
  }
}

async function main(): Promise<void> {
  const [framework, scenario, count] = process.argv.slice(2)
  const request = REQUESTS[scenario as 'hello']
  let app: Handler
  if (framework === 'fork') app = createApp(require(root), scenario as 'hello') as never
  else if (framework === 'fork-listen') {
    const a = createApp(require(root), scenario as 'hello') as any
    Req = withPrototype(IncomingMessage, a.request)
    Res = withPrototype(ServerResponse, a.response)
    app = a
  }
  else if (framework === 'express530') app = createApp(compare('express-original'), scenario as 'hello') as never
  else if (framework === 'fastify') app = await fastifyApp(scenario)
  else app = nodeHttpApp(scenario)
  for (let i = 0, n = Number(count); i < n; i++) {
    await send(app, request)
    if (written !== null) {
      const r = Buffer.concat(written).toString('utf8')
      const status = Number(r.slice(9, 12))
      if (status !== request.status) throw new Error(`${framework} ${scenario}: ${r}`)
      if (process.env.SHOW) process.stdout.write(`${r}\n---\n`)
      written = null
    }
  }
}
main().catch((e) => {
  process.stderr.write(`${e?.stack ?? e}\n`)
  process.exit(1)
})
