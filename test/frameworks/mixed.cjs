'use strict'

// Express next to other frameworks: its router and middleware on their servers,
// their apps inside an Express app, and an Express app given requests that no
// server made. What Express gets is then not always its own request and
// response, nor Node's.

const connect = require('connect')
const express = require('express')
const fastify = require('fastify')
const { createApp, eventHandler, getQuery, readBody, toNodeListener } = require('h3')
const { Hono } = require('hono')
const { getRequestListener } = require('@hono/node-server')
const Koa = require('koa')
const inject = require('light-my-request')
const mocks = require('node-mocks-http')
const polka = require('polka')
const { EventEmitter, once } = require('node:events')
const http = require('node:http')
const requests = require('./request.cjs')

const FORM = { 'content-type': 'application/x-www-form-urlencoded' }

function useParts(app) {
  const router = express.Router()
  router.param('id', (req, _res, next, id) => {
    req.found = 'found ' + id
    next()
  })
  // without Express's own methods, which only an app gives the response
  router.get('/users/:id', (req, res) => {
    res.end(JSON.stringify([req.found, req.params, req.url, req.baseUrl, req.originalUrl]))
  })
  router.post('/body', (req, res) => res.end(JSON.stringify(req.body)))
  router.get('/error', () => {
    throw Object.assign(new Error('refused'), { status: 418 })
  })
  // one at a time: connect takes no more
  for (const handle of [express.json(), express.urlencoded(), express.static(__dirname), router]) app.use(handle)
  app.use('/mounted', router)
}

const PARTS = [
  'GET /users/5?a=1',
  'GET /mounted/users/5?a=1',
  ['POST /body', { a: 1 }],
  ['POST /body', 'a=1&b=2', FORM],
  ['POST /body', '{"a"'],
  'GET /request.cjs',
  ['GET /request.cjs', undefined, { range: 'bytes=1-10' }],
  'GET /error',
  'GET /none'
]

const APPS = {
  'parts on connect': [
    () => {
      const app = connect()
      useParts(app)
      return http.createServer(app)
    },
    PARTS
  ],
  'parts on polka': [
    () => {
      const app = polka({
        onError(err, _req, res) {
          res.statusCode = err.status || err.code
          res.end(err.message)
        }
      })
      useParts(app)
      return http.createServer(app.handler)
    },
    PARTS
  ],
  '@fastify/express': [
    async () => {
      const app = fastify()
      await app.register(require('@fastify/express'))
      const sub = express()
      sub.get('/:id', (req, res) => res.json([req.params, req.baseUrl, req.originalUrl]))
      app.use((req, res, next) => {
        res.set('X-Path', req.path)
        next()
      })
      app.use('/sub', sub)
      app.get('/own', async (request) => typeof request.raw.res.json)
      app.post('/own', async (request) => request.body)
      await app.ready()
      return app.server
    },
    ['GET /sub/5?a=1', 'GET /own', ['POST /own', { a: 1 }], 'GET /none']
  ],
  'other frameworks in an app': [
    () => {
      const app = express()
      const koa = new Koa()
      koa.silent = true
      koa.use((ctx) => {
        if (ctx.path === '/error') ctx.throw(418)
        ctx.body = [ctx.method, ctx.url, ctx.originalUrl, ctx.query]
      })
      const hono = new Hono()
      hono.all('*', async (c) => c.json([c.req.method, new URL(c.req.url).pathname, await c.req.text()]))
      const h3 = createApp()
      const answer = async (event) => [event.path, getQuery(event), event.method === 'POST' && (await readBody(event))]
      h3.use('/in', eventHandler(answer))
      const inner = connect()
      inner.use('/in', (req, res) => res.end(req.url + ' of ' + req.originalUrl))
      app.use('/koa', koa.callback())
      app.use('/hono', getRequestListener(hono.fetch))
      app.use('/h3', toNodeListener(h3))
      app.use('/h3-parsed', express.json(), toNodeListener(h3))
      app.use('/connect', inner)
      return http.createServer(app)
    },
    [
      'GET /koa/a?b=1',
      'HEAD /koa/a',
      'GET /koa/error',
      'GET /hono/a?b=1',
      ['POST /hono/a', { a: 1 }],
      'GET /h3/in?b=1',
      ['POST /h3/in', { a: 1 }],
      ['POST /h3-parsed/in', { a: 1 }],
      'GET /connect/in/a?b=1',
      'GET /connect/none'
    ]
  ]
}

function testedApp() {
  const app = express()
  app.disable('x-powered-by')
  app.get('/users/:id', (req, res) => res.status(202).json([req.params, req.query, req.path, req.ip, req.protocol]))
  app.get('/text', (_req, res) => res.set('X-First', '1').send('text'))
  app.get('/moved', (_req, res) => res.redirect('/text'))
  app.get('/file', (_req, res) => res.sendFile('request.cjs', { root: __dirname }))
  app.get('/cookie', (_req, res) => res.cookie('a', '1').type('txt').end('set'))
  app.get('/error', () => {
    throw Object.assign(new Error('refused'), { status: 403 })
  })
  app.post('/body', express.json(), (req, res) => res.json(req.body))
  // the last handler: Express's own needs more than a request of node-mocks-http has
  app.use((req, res) => res.status(404).json({ none: req.originalUrl }))
  app.use((err, _req, res, _next) => res.status(err.status || 500).json(err.message))
  return app
}

const TESTED = ['/users/5?a=1', '/text', '/moved', '/cookie', '/error', '/none'].map((url) => ({ method: 'GET', url }))

async function withMocks() {
  const lines = []
  const app = testedApp()
  // node-mocks-http has the body parsed already
  for (const options of [...TESTED, { body: { a: 1 }, method: 'POST', url: '/body' }]) {
    const req = mocks.createRequest(options)
    const res = mocks.createResponse({ eventEmitter: EventEmitter, req })
    const ended = once(res, 'end')
    app(req, res)
    await ended
    const parts = [options.method + ' ' + options.url, res.statusCode, JSON.stringify(res.getHeaders()), res._getData()]
    lines.push(['node-mocks-http', ...parts, JSON.stringify(res.cookies)].join(' | '))
  }
  return lines
}

async function withInject() {
  const lines = []
  const app = testedApp()
  for (const options of [
    ...TESTED,
    { method: 'GET', url: '/file' },
    { method: 'POST', payload: { a: 1 }, url: '/body' }
  ]) {
    const res = await inject(app, options)
    delete res.headers.date
    const parts = [options.method + ' ' + options.url, res.statusCode, JSON.stringify(res.headers), res.payload]
    lines.push(['light-my-request', ...parts].join(' | '))
  }
  return lines
}

module.exports = async function run() {
  // Koa, connect and the app write the errors they answer with to stderr
  const lines = []
  for (const [name, [create, list]] of Object.entries(APPS)) {
    const server = await create()
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    for (const line of await requests(server.address().port, list)) lines.push(name + ' | ' + line)
    server.close()
  }
  return [...lines, ...(await withMocks()), ...(await withInject())]
}
