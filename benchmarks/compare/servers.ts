// One server per framework and scenario, used by run.ts. Every framework
// gets the same work for a scenario, and run.ts checks each response before
// measuring, so the numbers compare like with like.
//
// Node 24 runs this file directly (type stripping), so there is no build
// step. `npm run typecheck` checks it with strict TypeScript.

import http from 'node:http'
import querystring from 'node:querystring'
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import type { Express, NextFunction, Request, Response } from 'express'
import expressOriginal from 'express-original'
import formbody from '@fastify/formbody'
import fastifyStatic from '@fastify/static'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Fastify from 'fastify'
import Koa from 'koa'
import Router from '@koa/router'
import { bodyParser } from '@koa/bodyparser'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import polkaFactory from 'polka'
import { MIXED, mixedExpress, mixedFastify, mixedHono, mixedKoa, mixedNodeHttp, mixedPolka } from './mixed.ts'
import type { MixedRequest } from './mixed.ts'

declare module 'fastify' {
  interface FastifyRequest {
    hits: number
  }
}

export type Scenario =
  | 'hello'
  | 'json'
  | 'params'
  | 'mw10'
  | 'routes100'
  | 'api100'
  | 'mounted'
  | 'post-json'
  | 'not-found'
  | 'query'
  | 'mixed'

export const SCENARIOS: readonly Scenario[] = [
  'hello',
  'json',
  'params',
  'mw10',
  'routes100',
  'api100',
  'mounted',
  'post-json',
  'not-found',
  'query',
  'mixed'
]

export interface Check {
  path: string
  method: 'GET' | 'POST'
  body?: string
  status: number
  // exact text, or a JSON value compared after parsing
  text?: string
  json?: unknown
  // sent in turn, instead of the request above
  requests?: readonly MixedRequest[]
}

export const PAYLOAD = { hello: 'world', n: 42, list: [1, 2, 3], nested: { a: true, b: 'x' } }
// A flat query string. Express reads it with the extended ("qs") parser; the
// other frameworks with their own, which give the same object for it.
const QUERY = 'q=express+router&page=2&sort=desc&limit=20&tag=a&tag=b'
export const FORM =
  'name=Tobi+Ferret&email=tobi%40example.com&street=1+Main+St&city=Berlin&news=on&note=Hello%2C+world%21'
const FORM_RESULT = {
  name: 'Tobi Ferret',
  email: 'tobi@example.com',
  street: '1 Main St',
  city: 'Berlin',
  news: 'on',
  note: 'Hello, world!'
}
const FILES = path.join(os.tmpdir(), 'express-lab-files')
const CSS = '.button { color: red; }\n'.repeat(200)
fs.mkdirSync(FILES, { recursive: true })
fs.writeFileSync(path.join(FILES, 'app.css'), CSS)
const noUser = (id: string) => Object.assign(new Error(`no user ${id}`), { status: 422 })
const QUERY_RESULT = { q: 'express router', page: '2', sort: 'desc', limit: '20', tag: ['a', 'b'] }

export const CHECKS: Record<Scenario, Check> = {
  hello: { path: '/files/app.css', method: 'GET', status: 200, text: CSS },
  json: { path: '/', method: 'GET', status: 200, json: PAYLOAD },
  params: { path: '/user/abc', method: 'GET', status: 422, json: { error: 'no user abc' } },
  mw10: { path: '/', method: 'GET', status: 200, text: 'Hello World!' },
  routes100: { path: '/r99/abc', method: 'GET', status: 200, text: 'abc' },
  api100: { path: '/repos/octo/hello/statuses/42', method: 'GET', status: 200, text: '42' },
  mounted: { path: '/users/7/friends/42', method: 'GET', status: 200, text: '42' },
  'post-json': { path: '/echo', method: 'POST', body: FORM, status: 200, json: FORM_RESULT },
  'not-found': { path: '/nope', method: 'GET', status: 404 },
  query: { path: `/search?${QUERY}`, method: 'GET', status: 200, json: QUERY_RESULT },
  mixed: { path: '/health', method: 'GET', status: 200, text: 'ok', requests: MIXED }
}

type ExpressModule = typeof expressOriginal
type Start = (scenario: Scenario, port: number, dir?: string) => Promise<void>

const MIDDLEWARE = 10
const ROUTES = 100
// An API like GitHub's, which starts with whose repository it is about: 100
// routes with the same first three parts
const API = [
  'branches',
  'commits',
  'issues',
  'pulls',
  'labels',
  'milestones',
  'releases',
  'tags',
  'deployments',
  'environments',
  'hooks',
  'keys',
  'pages',
  'actions',
  'checks',
  'statuses',
  'forks',
  'stargazers',
  'subscribers',
  'contributors'
].map((name) => `/repos/:owner/:repo/${name}`)

// The routes of one resource, in a router of their own mounted at "/users"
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
] as const
const require = createRequire(import.meta.url)

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve()))
}

function wantsHello(scenario: Scenario): boolean {
  return scenario === 'hello' || scenario === 'mw10'
}

// Express and Express-compatible trees: the original from npm, or this
// repository (at the base ref or the branch head) loaded from `dir`.
const express: Start = (scenario, port, dir) => startExpress(scenario, port, dir, false)

// The same with the two headers off that Fastify doesn't send by default, the
// ETag (a SHA-1 of every body) and X-Powered-By: the same work as Fastify.
const expressSameHeaders: Start = (scenario, port, dir) => startExpress(scenario, port, dir, true)

async function startExpress(scenario: Scenario, port: number, dir: string | undefined, sameHeaders: boolean) {
  const createApp: ExpressModule = dir === undefined ? expressOriginal : (require(dir) as ExpressModule)
  const app: Express = createApp()
  if (sameHeaders) app.disable('etag').disable('x-powered-by')
  if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req: Request, res: Response, next: NextFunction) => {
        res.locals.hits = ((res.locals.hits as number | undefined) ?? 0) + 1
        next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++)
      app.get(`/r${i}/:id`, (req: Request<{ id: string }>, res: Response) => {
        res.send(req.params.id)
      })
  }
  if (scenario === 'api100') {
    const send = (req: Request<{ id: string }>, res: Response) => {
      res.send(req.params.id)
    }
    for (const path of API) {
      app.get(path, send).post(path, send)
      app.get(`${path}/:id`, send).patch(`${path}/:id`, send).delete(`${path}/:id`, send)
    }
  }
  if (scenario === 'mounted') {
    const users = createApp.Router()
    for (const [method, path] of USERS)
      users[method](path, (req: Request<{ id: string }>, res: Response) => {
        res.send(req.params.id)
      })
    app.use('/users', users)
  }
  if (scenario === 'params')
    app.get('/user/:id', async (req: Request<{ id: string }>) => {
      throw noUser(req.params.id)
    })
  if (scenario === 'json')
    app.get('/', (req: Request, res: Response) => {
      res.json(PAYLOAD)
    })
  if (scenario === 'post-json')
    app.post('/echo', createApp.urlencoded({ extended: false }), (req: Request, res: Response) => {
      res.json(req.body)
    })
  if (scenario === 'query') {
    app.set('query parser', 'extended')
    app.get('/search', (req: Request, res: Response) => {
      res.json(req.query)
    })
  }
  if (wantsHello(scenario))
    app.get('/', (req: Request, res: Response) => {
      res.send('Hello World!')
    })
  if (scenario === 'mixed') mixedExpress(app, createApp)
  if (scenario === 'hello') app.use('/files', createApp.static(FILES))
  if (scenario === 'params')
    app.use((err: { status: number; message: string }, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.status).json({ error: err.message })
    })
  // app.listen() is what most apps call, and what upstream PR #7555 optimises
  await new Promise<void>((resolve) => {
    app.listen(port, '127.0.0.1', () => resolve())
  })
}

const fastify: Start = async (scenario, port) => {
  const app = Fastify()
  if (scenario === 'mw10') {
    app.decorateRequest('hits', 0)
    for (let i = 0; i < MIDDLEWARE; i++)
      app.addHook('onRequest', (req, reply, done) => {
        req.hits++
        done()
      })
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) app.get<{ Params: { id: string } }>(`/r${i}/:id`, async (req) => req.params.id)
  }
  if (scenario === 'api100') {
    const send = async (req: { params: unknown }) => (req.params as { id: string }).id
    for (const path of API) {
      app.get(path, send).post(path, send)
      app.get(`${path}/:id`, send).patch(`${path}/:id`, send).delete(`${path}/:id`, send)
    }
  }
  if (scenario === 'mounted')
    app.register(
      async (users) => {
        for (const [method, path] of USERS)
          users[method]<{ Params: { id: string } }>(path, async (req) => req.params.id)
      },
      { prefix: '/users' }
    )
  if (scenario === 'params') {
    app.get<{ Params: { id: string } }>('/user/:id', async (req) => {
      throw noUser(req.params.id)
    })
    app.setErrorHandler<{ status: number; message: string }>((err, _req, reply) =>
      reply.code(err.status).send({ error: err.message })
    )
  }
  if (scenario === 'hello') app.register(fastifyStatic, { root: FILES, prefix: '/files/' })
  if (scenario === 'json') app.get('/', async () => PAYLOAD)
  if (scenario === 'post-json') {
    app.register(formbody)
    app.post('/echo', async (req) => req.body)
  }
  if (scenario === 'query') app.get('/search', async (req) => req.query)
  if (scenario === 'mixed') mixedFastify(app)
  if (wantsHello(scenario)) app.get('/', async () => 'Hello World!')
  await app.listen({ port, host: '127.0.0.1' })
}

const koa: Start = async (scenario, port) => {
  const app = new Koa()
  const router = new Router()
  if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use(async (ctx, next) => {
        ctx.state.hits = ((ctx.state.hits as number | undefined) ?? 0) + 1
        await next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++)
      router.get(`/r${i}/:id`, (ctx) => {
        ctx.body = ctx.params.id
      })
  }
  if (scenario === 'api100') {
    for (const path of API) {
      for (const [method, url] of [
        ['get', path],
        ['post', path],
        ['get', `${path}/:id`],
        ['patch', `${path}/:id`],
        ['delete', `${path}/:id`]
      ] as const)
        router[method](url, (ctx) => {
          ctx.body = ctx.params.id
        })
    }
  }
  if (scenario === 'mounted') {
    const users = new Router()
    for (const [method, path] of USERS)
      users[method](path, (ctx) => {
        ctx.body = ctx.params.id
      })
    router.use('/users', users.routes())
  }
  if (scenario === 'params')
    router.get('/user/:id', (ctx) => {
      ctx.body = ctx.params.id
    })
  if (scenario === 'json')
    router.get('/', (ctx) => {
      ctx.body = PAYLOAD
    })
  if (scenario === 'post-json')
    router.post('/echo', bodyParser(), (ctx) => {
      ctx.body = ctx.request.body
    })
  if (scenario === 'query')
    router.get('/search', (ctx) => {
      ctx.body = ctx.query
    })
  if (wantsHello(scenario))
    router.get('/', (ctx) => {
      ctx.body = 'Hello World!'
    })
  if (scenario === 'mixed') mixedKoa(app, router)
  app.use(router.routes())
  await listen(http.createServer(app.callback()), port)
}

const hono: Start = async (scenario, port) => {
  const app = new Hono<{ Variables: { hits: number } }>()
  if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use('*', async (c, next) => {
        c.set('hits', (c.get('hits') ?? 0) + 1)
        await next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) app.get(`/r${i}/:id`, (c) => c.text(c.req.param('id')))
  }
  if (scenario === 'api100') {
    for (const path of API) {
      app.on(['GET', 'POST'], path, (c) => c.text(''))
      app.on(['GET', 'PATCH', 'DELETE'], `${path}/:id`, (c) => c.text(c.req.param('id') as string))
    }
  }
  if (scenario === 'mounted') {
    const users = new Hono()
    for (const [method, path] of USERS) users[method](path, (c) => c.text(String(c.req.param('id'))))
    app.route('/users', users)
  }
  if (scenario === 'params') app.get('/user/:id', (c) => c.text(c.req.param('id')))
  if (scenario === 'json') app.get('/', (c) => c.json(PAYLOAD))
  if (scenario === 'post-json') app.post('/echo', async (c) => c.json(await c.req.json<unknown>()))
  if (scenario === 'query') {
    // c.req.query() keeps one value per key, and c.req.queries() makes every
    // value an array, so take each key's values and unwrap the single ones
    app.get('/search', (c) => {
      const all = c.req.queries()
      const query: Record<string, string | string[]> = {}
      for (const [key, values] of Object.entries(all)) query[key] = values.length === 1 ? (values[0] as string) : values
      return c.json(query)
    })
  }
  if (scenario === 'mixed') mixedHono(app)
  if (wantsHello(scenario)) app.get('/', (c) => c.text('Hello World!'))
  await new Promise<void>((resolve) => {
    serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => resolve())
  })
}

interface PolkaState {
  hits?: number
}

const polka: Start = async (scenario, port) => {
  // polka has no body parser of its own; it is built to take Express middleware
  const json = expressOriginal.json() as unknown as polkaFactory.Middleware
  const app = scenario === 'mixed' ? mixedPolka(json) : polkaFactory()
  const send = (res: http.ServerResponse, text: string, type = 'text/plain'): void => {
    res.setHeader('Content-Type', type)
    res.end(text)
  }
  if (scenario === 'mw10') {
    const state = new WeakMap<http.IncomingMessage, PolkaState>()
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req, res, next) => {
        const s = state.get(req) ?? {}
        s.hits = (s.hits ?? 0) + 1
        state.set(req, s)
        next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) app.get(`/r${i}/:id`, (req, res) => send(res, String(req.params.id)))
  }
  if (scenario === 'api100') {
    const id: polkaFactory.Middleware = (req, res) => send(res, String(req.params.id))
    for (const path of API) {
      app.get(path, id).post(path, id)
      app.get(`${path}/:id`, id).patch(`${path}/:id`, id).delete(`${path}/:id`, id)
    }
  }
  if (scenario === 'mounted') {
    const users = polkaFactory()
    for (const [method, path] of USERS) users[method](path, (req, res) => send(res, String(req.params.id)))
    app.use('/users', users)
  }
  if (scenario === 'params') app.get('/user/:id', (req, res) => send(res, String(req.params.id)))
  if (scenario === 'json') app.get('/', (req, res) => send(res, JSON.stringify(PAYLOAD), 'application/json'))
  if (scenario === 'post-json')
    app.post('/echo', json, (req, res) => {
      send(res, JSON.stringify((req as unknown as { body: unknown }).body), 'application/json')
    })
  if (scenario === 'query') app.get('/search', (req, res) => send(res, JSON.stringify(req.query), 'application/json'))
  if (wantsHello(scenario)) app.get('/', (req, res) => send(res, 'Hello World!'))
  await new Promise<void>((resolve) => {
    app.listen(port, '127.0.0.1', () => resolve())
  })
}

// A reference point: plain node:http doing the same work by hand.
const nodeHttp: Start = async (scenario, port) => {
  const routes: RegExp[] = []
  if (scenario === 'routes100') for (let i = 0; i < ROUTES; i++) routes.push(new RegExp(`^/r${i}/([^/]+)$`))
  if (scenario === 'api100')
    for (const path of API) routes.push(new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}/([^/]+)$`))
  if (scenario === 'mounted')
    for (const thing of ['posts', 'friends']) routes.push(new RegExp(`^/users/[^/]+/${thing}/([^/]+)$`))
  const middleware = scenario === 'mw10' ? MIDDLEWARE : 0
  const text = (res: http.ServerResponse, body: string, type = 'text/plain'): void => {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) })
    res.end(body)
  }
  const server = http.createServer((req, res) => {
    if (scenario === 'mixed') return mixedNodeHttp(req, res)
    const url = req.url ?? '/'
    const state: PolkaState = {}
    for (let i = 0; i < middleware; i++) state.hits = (state.hits ?? 0) + 1
    if (scenario === 'post-json' && req.method === 'POST' && url === '/echo') {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () =>
        text(res, JSON.stringify(JSON.parse(Buffer.concat(chunks).toString('utf8'))), 'application/json')
      )
      return
    }
    for (const re of routes) {
      const m = re.exec(url)
      if (m?.[1] !== undefined) return text(res, m[1])
    }
    const param = scenario === 'params' ? /^\/user\/([^/]+)$/.exec(url) : null
    if (param?.[1] !== undefined) return text(res, param[1])
    if (url === '/' && scenario === 'json') return text(res, JSON.stringify(PAYLOAD), 'application/json')
    if (scenario === 'query' && url.startsWith('/search?')) {
      return text(res, JSON.stringify(querystring.parse(url.slice('/search?'.length))), 'application/json')
    }
    if (url === '/' && wantsHello(scenario)) return text(res, 'Hello World!')
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not Found')
  })
  await listen(server, port)
}

export const FRAMEWORKS = {
  express,
  'express-same-headers': expressSameHeaders,
  fastify,
  koa,
  hono,
  polka,
  'node-http': nodeHttp
} satisfies Record<string, Start>
export type Framework = keyof typeof FRAMEWORKS
