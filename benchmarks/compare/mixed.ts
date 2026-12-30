// The `mixed` scenario: a small API that gets twelve kinds of requests in turn,
// as a real server does. V8 fits its optimized code to what a function has seen,
// so a server that answers one kind of request all day is a kinder test. Here is
// the same API on each framework; servers.ts starts them.

import { Buffer } from 'node:buffer'
import type http from 'node:http'
import type { Express, NextFunction, Request, Response } from 'express'
import type expressOriginal from 'express-original'
import type { FastifyInstance } from 'fastify'
import type Koa from 'koa'
import Router from '@koa/router'
import { bodyParser } from '@koa/bodyparser'
import { Hono } from 'hono'
import polkaFactory from 'polka'

export interface MixedRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  headers?: Record<string, string>
  body?: string
  status: number
  text?: string
  json?: unknown
}

const USER = { hello: 'world', n: 42, list: [1, 2, 3], nested: { a: true, b: 'x' } }
const NEW_USER = { user: 'tobi', tags: ['a', 'b'], n: 7 }
const TOKEN = 'Bearer abcdef'
const post = { headers: { 'content-type': 'application/json' }, body: JSON.stringify(NEW_USER) }

export const MIXED: readonly MixedRequest[] = [
  { method: 'GET', path: '/api/users/7', status: 200, json: USER },
  { method: 'GET', path: '/api/users', status: 200, json: [USER, USER] },
  { method: 'POST', path: '/api/users', ...post, status: 201, json: NEW_USER },
  { method: 'PUT', path: '/api/users/7', ...post, status: 200, json: { id: '7', ...NEW_USER } },
  { method: 'DELETE', path: '/api/users/7', status: 204, text: '' },
  { method: 'GET', path: '/api/orders/7?full=1&lang=en', status: 200, json: { id: '7', full: '1' } },
  { method: 'GET', path: '/admin/stats', status: 401, json: { error: 'unauthorized' } },
  { method: 'GET', path: '/admin/stats', headers: { authorization: TOKEN }, status: 200, json: { users: 3 } },
  { method: 'GET', path: '/health', status: 200, text: 'ok' },
  { method: 'GET', path: '/old', status: 302 },
  { method: 'GET', path: '/nope', status: 404, json: { error: 'not found' } },
  { method: 'GET', path: '/broken', status: 500, json: { error: 'broken' } }
]

// one error for all requests, so that making it isn't measured
const BROKEN = new Error('broken')
const findOrder = async (id: string) => id

export function mixedExpress(app: Express, { json, Router }: typeof expressOriginal): void {
  type WithId = Request<{ id: string }>
  app.use(json())
  const api = Router()
  api.get('/users', (req: Request, res: Response) => void res.json([USER, USER]))
  api.get('/users/:id', (req: Request, res: Response) => void res.json(USER))
  api.post('/users', (req: Request, res: Response) => void res.status(201).json(req.body))
  api.put('/users/:id', (req: WithId, res: Response) => void res.json({ id: req.params.id, ...req.body }))
  api.delete('/users/:id', (req: Request, res: Response) => void res.status(204).end())
  api.get('/orders/:id', async (req: WithId, res: Response) => {
    res.json({ id: await findOrder(req.params.id), full: req.query.full })
  })
  const admin = Router()
  admin.use((req: Request, res: Response, next: NextFunction) => {
    if (req.headers.authorization === TOKEN) next()
    else res.status(401).json({ error: 'unauthorized' })
  })
  admin.get('/stats', (req: Request, res: Response) => void res.json({ users: 3 }))
  app.use('/api', api)
  app.use('/admin', admin)
  app.get('/health', (req: Request, res: Response) => void res.send('ok'))
  app.get('/old', (req: Request, res: Response) => res.redirect('/health'))
  app.get('/broken', () => {
    throw BROKEN
  })
  app.use((req: Request, res: Response) => void res.status(404).json({ error: 'not found' }))
  app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
    res.status(500).json({ error: err.message })
  })
}

export function mixedFastify(app: FastifyInstance): void {
  type WithId = { Params: { id: string }; Querystring: { full: string }; Body: object }
  app.register(
    async (api) => {
      api.get('/users', async () => [USER, USER])
      api.get('/users/:id', async () => USER)
      api.post('/users', async (req, reply) => reply.code(201).send(req.body))
      api.put<WithId>('/users/:id', async (req) => ({ id: req.params.id, ...(req.body as object) }))
      api.delete('/users/:id', async (req, reply) => reply.code(204).send())
      api.get<WithId>('/orders/:id', async (req) => ({ id: await findOrder(req.params.id), full: req.query.full }))
    },
    { prefix: '/api' }
  )
  app.register(
    async (admin) => {
      admin.addHook('onRequest', async (req, reply) => {
        if (req.headers.authorization !== TOKEN) return reply.code(401).send({ error: 'unauthorized' })
      })
      admin.get('/stats', async () => ({ users: 3 }))
    },
    { prefix: '/admin' }
  )
  app.get('/health', async () => 'ok')
  app.get('/old', async (req, reply) => reply.redirect('/health'))
  app.get('/broken', async () => {
    throw BROKEN
  })
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }))
  app.setErrorHandler((err: Error, req, reply) => reply.code(500).send({ error: err.message }))
}

export function mixedKoa(app: Koa, router: Router): void {
  app.use(async (ctx, next) => {
    try {
      await next()
    } catch (err) {
      ctx.status = 500
      ctx.body = { error: (err as Error).message }
    }
    if (ctx.status === 404) {
      ctx.status = 404
      ctx.body = { error: 'not found' }
    }
  })
  app.use(bodyParser())
  const api = new Router()
  api.get('/users', (ctx) => void (ctx.body = [USER, USER]))
  api.get('/users/:id', (ctx) => void (ctx.body = USER))
  api.post('/users', (ctx) => {
    ctx.status = 201
    ctx.body = ctx.request.body
  })
  api.put('/users/:id', (ctx) => void (ctx.body = { id: ctx.params.id, ...(ctx.request.body as object) }))
  api.delete('/users/:id', (ctx) => void (ctx.status = 204))
  api.get('/orders/:id', async (ctx) => {
    ctx.body = { id: await findOrder(ctx.params.id as string), full: ctx.query.full }
  })
  const admin = new Router()
  admin.use(async (ctx, next) => {
    if (ctx.get('authorization') === TOKEN) return next()
    ctx.status = 401
    ctx.body = { error: 'unauthorized' }
  })
  admin.get('/stats', (ctx) => void (ctx.body = { users: 3 }))
  router.use('/api', api.routes())
  router.use('/admin', admin.routes())
  router.get('/health', (ctx) => void (ctx.body = 'ok'))
  router.get('/old', (ctx) => ctx.redirect('/health'))
  router.get('/broken', () => {
    throw BROKEN
  })
}

export function mixedHono(app: Hono<{ Variables: { hits: number } }>): void {
  const api = new Hono()
  api.get('/users', (c) => c.json([USER, USER]))
  api.get('/users/:id', (c) => c.json(USER))
  api.post('/users', async (c) => c.json(await c.req.json<unknown>(), 201))
  api.put('/users/:id', async (c) => c.json({ id: c.req.param('id'), ...(await c.req.json<object>()) }))
  api.delete('/users/:id', (c) => c.body(null, 204))
  api.get('/orders/:id', async (c) => c.json({ id: await findOrder(c.req.param('id')), full: c.req.query('full') }))
  const admin = new Hono()
  admin.use('*', async (c, next) => {
    if (c.req.header('authorization') !== TOKEN) return c.json({ error: 'unauthorized' }, 401)
    await next()
  })
  admin.get('/stats', (c) => c.json({ users: 3 }))
  app.route('/api', api)
  app.route('/admin', admin)
  app.get('/health', (c) => c.text('ok'))
  app.get('/old', (c) => c.redirect('/health'))
  app.get('/broken', () => {
    throw BROKEN
  })
  app.notFound((c) => c.json({ error: 'not found' }, 404))
  app.onError((err, c) => c.json({ error: err.message }, 500))
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) }).end(text)
}

function sendEmpty(res: http.ServerResponse, status: number, headers?: http.OutgoingHttpHeaders): void {
  res.writeHead(status, headers).end()
}

export function mixedPolka(json: polkaFactory.Middleware): polkaFactory.Polka {
  const app = polkaFactory({
    onNoMatch: (req, res) => sendJson(res, 404, { error: 'not found' }),
    onError: (err, req, res) => sendJson(res, 500, { error: (err as Error).message })
  })
  const body = (req: unknown) => (req as { body: object }).body
  const api = polkaFactory()
  api.get('/users', (req, res) => sendJson(res, 200, [USER, USER]))
  api.get('/users/:id', (req, res) => sendJson(res, 200, USER))
  api.post('/users', (req, res) => sendJson(res, 201, body(req)))
  api.put('/users/:id', (req, res) => sendJson(res, 200, { id: req.params.id, ...body(req) }))
  api.delete('/users/:id', (req, res) => sendEmpty(res, 204))
  api.get('/orders/:id', async (req, res) => {
    sendJson(res, 200, { id: await findOrder(req.params.id as string), full: req.query.full })
  })
  const admin = polkaFactory()
  admin.use((req, res, next) => {
    if (req.headers.authorization === TOKEN) next()
    else sendJson(res, 401, { error: 'unauthorized' })
  })
  admin.get('/stats', (req, res) => sendJson(res, 200, { users: 3 }))
  app.use(json)
  app.use('/api', api)
  app.use('/admin', admin)
  app.get('/health', (req, res) => void res.setHeader('Content-Type', 'text/plain').end('ok'))
  app.get('/old', (req, res) => sendEmpty(res, 302, { Location: '/health' }))
  // polka 0.5 doesn't catch what a handler throws
  app.get('/broken', ((req, res, next) => next(BROKEN)) as polkaFactory.Middleware)
  return app
}

/** The same by hand: what's left when no framework is in between. */
export function mixedNodeHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
  const [path = '/', query = ''] = (req.url ?? '/').split('?')
  const id = /^\/api\/(users|orders)\/([^/]+)$/.exec(path)
  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': 2 }).end('ok')
  } else if (path === '/old') sendEmpty(res, 302, { Location: '/health' })
  else if (path === '/broken') sendJson(res, 500, { error: BROKEN.message })
  else if (path === '/admin/stats') {
    if (req.headers.authorization === TOKEN) sendJson(res, 200, { users: 3 })
    else sendJson(res, 401, { error: 'unauthorized' })
  } else if (req.method === 'POST' || req.method === 'PUT') {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as object
      if (id === null) sendJson(res, 201, body)
      else sendJson(res, 200, { id: id[2], ...body })
    })
  } else if (req.method === 'DELETE' && id !== null) sendEmpty(res, 204)
  else if (path === '/api/users') sendJson(res, 200, [USER, USER])
  else if (id?.[1] === 'users') sendJson(res, 200, USER)
  else if (id?.[1] === 'orders') sendJson(res, 200, { id: id[2], full: new URLSearchParams(query).get('full') })
  else sendJson(res, 404, { error: 'not found' })
}
