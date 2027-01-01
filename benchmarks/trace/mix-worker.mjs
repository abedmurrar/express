// worker.mjs <express dir | fastify> <alone | mix> <n>: one app of a usual kind, warmed up with one
// kind of request or with a mix of twelve, then the same GET (or WHICH=<index>) traced
import { createRequire } from 'node:module'
import { Duplex } from 'node:stream'
import http from 'node:http'
const [dir, mode, n] = process.argv.slice(2)
const from = createRequire(process.env.HOME + '/Dev/express-wt/lab/benchmarks/compare/ab.mjs')
const PAYLOAD = { hello: 'world', n: 42, list: [1, 2, 3], nested: { a: true, b: 'x' } }
const BODY = '{"user":"tobi","tags":["a","b"],"n":7}'
const auth = { authorization: 'Bearer abcdef' }
export const REQUESTS = [
  ['GET', '/api/users/7', 200],
  ['GET', '/api/users', 200],
  ['POST', '/api/users', 201, BODY],
  ['PUT', '/api/users/7', 200, BODY],
  ['DELETE', '/api/users/7', 204],
  ['GET', '/api/orders/7?full=1&lang=en', 200],
  ['GET', '/admin/stats', 401],
  ['GET', '/admin/stats', 200, undefined, auth],
  ['GET', '/health', 200],
  ['HEAD', '/health', 200],
  ['GET', '/old', 302],
  ['GET', '/nope', 404],
  ['GET', '/broken', 500]
]
async function express() {
  const e = createRequire(import.meta.url)(dir),
    app = e()
  app.set('env', 'test')
  app.use(e.json())
  const api = e.Router()
  api.get('/users', (req, res) => void res.json([PAYLOAD, PAYLOAD]))
  api.get('/users/:id', (req, res) => void res.json(PAYLOAD))
  api.post('/users', (req, res) => void res.status(201).json(req.body))
  api.put('/users/:id', (req, res) => void res.json({ id: req.params.id, ...req.body }))
  api.delete('/users/:id', (req, res) => void res.status(204).end())
  api.get('/orders/:id', async (req, res) => {
    await null
    res.json({ id: req.params.id, full: req.query.full })
  })
  const admin = e.Router()
  admin.use((req, res, next) => {
    if (req.headers.authorization === 'Bearer abcdef') return next()
    res.status(401).json({ error: 'unauthorized' })
  })
  admin.get('/stats', (req, res) => void res.json({ users: 3 }))
  app.use('/api', api)
  app.use('/admin', admin)
  app.get('/health', (req, res) => void res.send('ok'))
  app.get('/old', (req, res) => void res.redirect('/health'))
  const err = new Error('broken')
  app.get('/broken', () => {
    throw err
  })
  app.use((req, res) => void res.status(404).json({ error: 'not found' }))
  app.use((er, req, res, next) => void res.status(500).json({ error: er.message }))
  const c = app.serverOptions?.() ?? http
  socket.server = http.createServer(app)
  return [app, c]
}
async function fastify() {
  const app = from('fastify')()
  app.register(
    async (api) => {
      api.get('/users', async () => [PAYLOAD, PAYLOAD])
      api.get('/users/:id', async () => PAYLOAD)
      api.post('/users', async (req, reply) => {
        reply.code(201)
        return req.body
      })
      api.put('/users/:id', async (req) => ({ id: req.params.id, ...req.body }))
      api.delete('/users/:id', async (req, reply) => reply.code(204).send())
      api.get('/orders/:id', async (req) => {
        await null
        return { id: req.params.id, full: req.query.full }
      })
    },
    { prefix: '/api' }
  )
  app.register(
    async (admin) => {
      admin.addHook('onRequest', async (req, reply) => {
        if (req.headers.authorization !== 'Bearer abcdef') return reply.code(401).send({ error: 'unauthorized' })
      })
      admin.get('/stats', async () => ({ users: 3 }))
    },
    { prefix: '/admin' }
  )
  app.get('/health', async () => 'ok')
  app.get('/old', async (req, reply) => reply.redirect('/health'))
  const err = new Error('broken')
  app.get('/broken', async () => {
    throw err
  })
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }))
  app.setErrorHandler((er, req, reply) => reply.code(500).send({ error: er.message }))
  await app.ready()
  return [(req, res) => app.routing(req, res), http]
}
let status = 0
const socket = new Duplex({
  read() {},
  write(chunk, enc, cb) {
    if (status === 0) status = Number(String(chunk).slice(9, 12))
    cb()
  }
})
const [handle, { IncomingMessage, ServerResponse }] = await (dir === 'fastify' ? fastify() : express())
function send([method, url, , body, headers]) {
  const req = new IncomingMessage(socket)
  req.method = method
  req.url = url
  req.httpVersion = '1.1'
  req.httpVersionMajor = 1
  req.httpVersionMinor = 1
  req.headers = { host: 'localhost' }
  req.rawHeaders = ['Host', 'localhost']
  if (headers)
    for (const [k, v] of Object.entries(headers)) {
      req.headers[k] = v
      req.rawHeaders.push(k, v)
    }
  if (body !== undefined) {
    req.headers['content-type'] = 'application/json'
    req.headers['content-length'] = String(body.length)
    req.rawHeaders.push('Content-Type', 'application/json', 'Content-Length', String(body.length))
    req.push(body)
  }
  req.complete = true
  req.push(null)
  const res = new ServerResponse(req)
  res.shouldKeepAlive = true
  res.assignSocket(socket)
  return new Promise((ok) => {
    res.on('finish', () => {
      res.detachSocket(socket)
      ok()
    })
    handle(req, res)
  })
}
for (const r of REQUESTS) {
  status = 0
  await send(r)
  if (status !== r[2]) throw new Error(`${r[0]} ${r[1]}: ${status}, not ${r[2]}`)
}
if (n === 'check') {
  console.log('all answers as expected')
  process.exit()
}
status = 1
// TARGET=<url>: a GET of another url instead
const target = process.env.TARGET ? ['GET', process.env.TARGET, 200] : REQUESTS[Number(process.env.WHICH ?? 0)]
const kinds = mode === 'mix' ? REQUESTS : [target]
const warm = async (count) => {
  for (let i = 0; i < count; i++) await send(kinds[i % kinds.length])
}
const mark = () => process.kill(process.pid, 'SIGUSR2')
await warm(Number(n))
await new Promise((r) => setTimeout(r, 1500))
await warm(30000)
for (let i = 0; i < 2000; i++) process.kill(process.pid, 0)
for (let i = 0; i < 3; i++) {
  mark()
  await send(target)
  mark()
  await warm(52)
}
process.exit()
