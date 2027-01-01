// warm-server.cjs <express dir | fastify>: a small API. Answers a message with the CPU time used so far, in µs.
const [dir] = process.argv.slice(2)
if (process.env.STDERR) void process.stderr
const USER = { id: 7, name: 'Ada', email: 'ada@example.com', tags: ['a', 'b'], address: { city: 'London' } }
const ready = (server) => {
  process.on('message', () => {
    const { user, system } = process.cpuUsage()
    process.send(user + system)
  })
  process.send({ port: server.address().port })
}
if (dir === 'fastify') {
  const app = require('fastify')()
  app.addHook('onRequest', async (req, reply) => void reply.header('X-Request-Id', req.headers['x-id'] ?? 'none'))
  app.addHook('onRequest', async (req) => void (req.user = req.headers.authorization))
  app.register(
    async (api) => {
      api.get('/users', async () => [USER])
      api.get('/users/:id', async (req) => ({ ...USER, id: req.params.id }))
      api.post('/users', async (req) => req.body)
      api.put('/users/:id', async (req) => req.body)
      api.delete('/users/:id', async (req, reply) => reply.code(204).send())
      api.get('/orders/:id', async (req) => ({ id: req.params.id }))
    },
    { prefix: '/api' }
  )
  app.listen({ port: 0, host: '127.0.0.1' }, () => ready(app.server))
} else {
  const express = require(dir)
  const app = express()
  app.use((req, res, next) => {
    res.set('X-Request-Id', req.get('x-id') ?? 'none')
    next()
  })
  app.use((req, res, next) => {
    req.user = req.headers.authorization
    next()
  })
  app.use(express.json())
  const api = express.Router()
  api.get('/users', (req, res) => void res.json([USER]))
  api.get('/users/:id', (req, res) => void res.json({ ...USER, id: req.params.id }))
  api.post('/users', (req, res) => void res.json(req.body))
  api.put('/users/:id', (req, res) => void res.json(req.body))
  api.delete('/users/:id', (req, res) => void res.status(204).end())
  api.get('/orders/:id', (req, res) => void res.json({ id: req.params.id }))
  app.use('/api', api)
  const server = app.listen(0, '127.0.0.1', () => ready(server))
}
