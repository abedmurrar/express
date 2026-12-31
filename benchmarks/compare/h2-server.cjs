// h2-server.cjs <node|fastify|express|express-lean|express-made> <express dir> <port>:
// one HTTP/2 server without TLS. "lean" turns the ETag off, so the headers are Fastify's.
// "made" gives the server classes that have the app's prototypes from the start, and
// "options" (and "options-lean") app.serverOptions(), where it has them.
const path = require('node:path')
const http2 = require('node:http2')
const [kind, dir, port] = process.argv.slice(2)
const USERS = Array.from({ length: 10 }, (_, i) => ({ id: i, name: `User ${i}`, email: `user${i}@example.com`, tags: ['a', 'b'] }))
const ROUTES = ['/', '/:user', '/:user/posts', '/:user/posts/:id', '/:user/friends', '/:user/friends/:id', '/:user/settings']
const LONG = 'All work and no play makes Jack a dull boy. '.repeat(2400)
const FILES = path.join(__dirname, '..', '..', 'test', 'fixtures')
const listening = () => console.log('listening')
// ends by itself, so that --cpu-prof writes its file
process.on('SIGTERM', () => process.exit())

if (kind === 'node') {
  http2
    .createServer((req, res) => {
      const json = req.url === '/json'
      const body = json ? JSON.stringify(USERS) : req.url === '/' || req.url === '/mw' ? 'Hello World!' : '42'
      res.writeHead(200, { 'content-type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(body) })
      res.end(body)
    })
    .listen(port, '127.0.0.1', listening)
} else if (kind === 'fastify') {
  const app = require('fastify')({ http2: true })
  app.get('/', (req, reply) => reply.send('Hello World!'))
  app.get('/json', (req, reply) => reply.send(USERS))
  app.register(
    async (users) => {
      for (const route of ROUTES) users.get(route, (req, reply) => reply.send(String(req.params.id)))
    },
    { prefix: '/users' }
  )
  app.get('/in/:id', (req, reply) => reply.send(req.params.id))
  app.get('/long', (req, reply) => reply.send(LONG))
  app.post('/echo', (req, reply) => reply.send(req.body))
  app.register(require('@fastify/static'), { root: FILES, prefix: '/files/' })
  app.get('/mw', { onRequest: Array.from({ length: 10 }, () => (req, reply, done) => done()) }, (req, reply) => reply.send('Hello World!'))
  app.listen({ port: Number(port), host: '127.0.0.1' }, (err) => {
    if (err) throw err
    listening()
  })
} else {
  const express = require(path.resolve(dir))
  const app = express()
  if (kind.endsWith('lean') || kind.endsWith('made')) app.disable('etag')
  app.get('/', (req, res) => void res.type('text').send('Hello World!'))
  app.get('/json', (req, res) => void res.json(USERS))
  const users = express.Router()
  for (const route of ROUTES) users.get(route, (req, res) => void res.type('text').send(String(req.params.id)))
  app.use('/users', users)
  app.get('/mw', ...Array.from({ length: 10 }, () => (req, res, next) => next()), (req, res) => void res.type('text').send('Hello World!'))
  app.get('/long', (req, res) => void res.type('text').send(LONG))
  app.post('/echo', express.json(), (req, res) => void res.json(req.body))
  app.use('/files', express.static(FILES))
  const inner = express()
  // an app's own setting, which one inside another doesn't take over
  if (!app.get('etag')) inner.disable('etag')
  inner.get('/:id', (req, res) => void res.type('text').send(req.params.id))
  app.use('/in', inner)
  const options = kind.startsWith('options') ? { ...app.serverOptions() } : {}
  if (kind === 'express-made') {
    const { requestPrototype, responsePrototype } = require(path.resolve(dir, 'lib/http2.js'))
    const { Http2ServerRequest, Http2ServerResponse } = http2
    options.Http2ServerRequest = function Request(...args) {
      return Reflect.construct(Http2ServerRequest, args, options.Http2ServerRequest)
    }
    options.Http2ServerRequest.prototype = requestPrototype(app.request)
    options.Http2ServerResponse = function Response(...args) {
      return Reflect.construct(Http2ServerResponse, args, options.Http2ServerResponse)
    }
    options.Http2ServerResponse.prototype = responsePrototype(app.response)
  }
  http2.createServer(options, app).listen(port, '127.0.0.1', listening)
}
