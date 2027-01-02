// lines-worker.mjs <express dir | fastify> <flat | mounted | nested | nested-read | api | api-mounted> <n>: a GET of one route, traced
import { createRequire } from 'node:module'
import { Duplex } from 'node:stream'
import http from 'node:http'
const [dir, mode, n] = process.argv.slice(2)
const from = createRequire(process.env.HOME + '/Dev/express-wt/lab/benchmarks/compare/ab.mjs')
const USERS = [
  ['get', '/'],
  ['post', '/'],
  ['get', '/:user'],
  ['patch', '/:user'],
  ['delete', '/:user'],
  ['get', '/:user/posts'],
  ['post', '/:user/posts'],
  ['get', '/:user/posts/:id'],
  ['patch', '/:user/posts/:id'],
  ['delete', '/:user/posts/:id'],
  ['get', '/:user/friends'],
  ['post', '/:user/friends'],
  ['get', '/:user/friends/:id'],
  ['delete', '/:user/friends/:id'],
  ['get', '/:user/settings'],
  ['patch', '/:user/settings']
]
const api = mode.startsWith('api')
const ROUTES = api ? USERS : [['get', '/:user/friends/:id']]
const mounted = mode.endsWith('mounted')
// a router in a router, which gets the outer one's parameter too; nested-read sends both
const nested = mode.startsWith('nested')
const answer = (req) => (mode === 'nested-read' ? req.params : req.params.id)
const REQUESTS = [['GET', '/users/7/friends/42', 200]]
async function express() {
  const e = createRequire(import.meta.url)(dir),
    app = e()
  app.set('env', 'test')
  if (nested) {
    const users = e.Router()
    const friends = e.Router({ mergeParams: true })
    friends.get('/:id', (req, res) => void res.send(answer(req)))
    users.use('/:user/friends', friends)
    app.use('/users', users)
    return [app, app.serverOptions?.() ?? http]
  }
  const target = mounted ? e.Router() : app
  for (const [method, path] of ROUTES)
    target[method](mounted ? path : ('/users' + path).replace(/\/$/, ''), (req, res) => void res.send(req.params.id))
  if (mounted) app.use('/users', target)
  const c = app.serverOptions?.() ?? http
  socket.server = http.createServer(app)
  return [app, c]
}
async function fastify() {
  const app = from('fastify')()
  const add = (target, start) => {
    for (const [method, path] of ROUTES)
      target[method]((start + path).replace(/(.)\/$/, '$1'), async (req) => req.params.id)
  }
  if (nested)
    app.register(
      async (users) =>
        void users.register(async (friends) => void friends.get('/:id', async (req) => answer(req)), {
          prefix: '/:user/friends'
        }),
      { prefix: '/users' }
    )
  else if (mounted) app.register(async (users) => add(users, ''), { prefix: '/users' })
  else add(app, '/users')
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
const kinds = [target]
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
