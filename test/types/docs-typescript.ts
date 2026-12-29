// The examples in docs/fork/typescript.md, in the order the page has them.
// Each block is the page's code, in its own scope so the names don't clash
// (the imports are merged at the top); what the page says about the types
// is checked after it. Keep the two in step.
//
// The page imports from 'express', which is the fork for an app that installs
// it as express@npm:@abedmurrar/express. Here the package's own name is used,
// because in this repository 'express' is npm's (its types: @types/express).

import dc from 'node:diagnostics_channel'
import { randomUUID } from 'node:crypto'
import express, {
  type ErrorCode,
  type ErrorRequestHandler,
  type InitializationMessage,
  type NextFunction,
  type ParamsDictionary,
  type ParamsFlatDictionary,
  type Request,
  type RequestHandler,
  type Response,
  type RouteInfo,
  type Router,
  type RouterTraceContext,
  type RouterWithErrorHandlers
} from '@abedmurrar/express'
import { exactly } from './exact.js'

// "Let the route type the handler"
{
  const app = express()

  app.get('/', (req, res) => {
    res.send(`Hello from ${req.hostname}`)
  })
}

// "Route parameters from the path"
{
  const app = express()

  app.get('/users/:id', (req, res) => {
    const id: string = req.params.id
    res.send(id)
  })

  app.get('/files/*path', (req, res) => {
    const segments: string[] = req.params.path
    res.send(segments.join('/'))
  })

  app.get('/list{/:page}', (req, res) => {
    const page: string | undefined = req.params.page
    res.send(page ?? '1')
  })

  // what the text says
  app.get('/users/:id', (req, res) => {
    exactly<string>()(req.params.id)
    // @ts-expect-error a name the path doesn't have
    void req.params.name
    res.end()
  })
  app.get('/files/*path', (req) => exactly<string[]>()(req.params.path))
  const known: string = '/users/:id'
  app.get(known, (req) => exactly<ParamsDictionary>()(req.params))
  app.get(['/a/:x', '/b/*y'], (req) => exactly<ParamsDictionary>()(req.params))
  app.get(known, (req) => {
    const value: string | string[] | undefined = req.params['any name']
    void value
  })
  app.get(/^\/commits\/(\w+)$/, (req) => {
    exactly<ParamsFlatDictionary>()(req.params)
    const first: string | undefined = req.params[0]
    void first
  })
}

// "With a middleware in front"
{
  const app = express()

  function requireUser<P>(req: Request<P>, res: Response, next: NextFunction) {
    if (req.get('authorization')) next()
    else res.sendStatus(401)
  }

  app.get('/users/:id/posts', requireUser, (req, res) => {
    const id: string = req.params.id
    res.send(id)
  })

  const authenticate: RequestHandler = (_req, _res, next) => next()
  app.route('/users/:id/friends').get(authenticate, (req, res) => {
    const id: string = req.params.id
    res.send(id)
  })

  // what the text says
  app.get('/users/:id', authenticate, (req, res) => {
    exactly<string | string[] | undefined>()(req.params.id)
    res.end()
  })
}

// "Params, body, query and res.locals"
{
  interface User {
    id: string
    name: string
  }
  interface NewUser {
    name: string
  }
  interface ListQuery {
    page?: string
  }

  const app = express()
  app.use(express.json())

  // a handler written on its own: type it as a whole
  const getUser: RequestHandler<{ id: string }, User> = (req, res) => {
    res.json({ id: req.params.id, name: 'Tobi' })
  }
  app.get('/users/:id', getUser)

  // the method's type arguments: params, response body, request body
  app.post<ParamsDictionary, User, NewUser>('/users', (req, res) => {
    res.status(201).json({ id: '2', name: req.body.name })
  })

  // or annotate req and res
  app.get('/users', (req: Request<ParamsDictionary, User[], unknown, ListQuery>, res: Response<User[]>) => {
    const page = Number(req.query.page ?? '1')
    res.json(page > 1 ? [] : [{ id: '1', name: 'Tobi' }])
  })

  // what the text says
  app.post<ParamsDictionary, User, NewUser>('/users', (req, res) => {
    exactly<string>()(req.body.name)
    // @ts-expect-error the response body is a User
    res.json({ id: 2 })
  })
  app.get('/users', (req: Request<ParamsDictionary, User[], unknown, ListQuery>) => {
    exactly<string | undefined>()(req.query.page)
  })

  interface Timing {
    startedAt: number
  }

  function startTimer(req: Request, res: Response<unknown, Timing>, next: NextFunction) {
    res.locals.startedAt = Date.now()
    next()
  }

  app.use(startTimer)
  app.get('/time', (req, res: Response<string, Timing>) => {
    res.send(`${Date.now() - res.locals.startedAt} ms`)
  })
}

// "Add to every request with `declare global`"
declare global {
  namespace Express {
    interface User {
      id: string
      email: string
    }
    interface Request {
      user?: User | undefined
    }
    interface Locals {
      requestId?: string
    }
  }
}

export const authenticate: RequestHandler = (req, res, next) => {
  req.user = { id: '1', email: 'tobi@example.com' } // from your session or token
  res.locals.requestId = randomUUID()
  next()
}

{
  const app = express()

  app.use(authenticate)

  app.get('/me', (req, res) => {
    if (req.user) res.json({ email: req.user.email, requestId: res.locals.requestId })
    else res.sendStatus(401)
  })

  // what the text says: every request and response type has them
  function anyHandler(req: Request<{ id: string }, unknown, unknown>, res: Response<unknown, { other: boolean }>) {
    exactly<Express.User | undefined>()(req.user)
    exactly<string | undefined>()(res.locals.requestId)
  }
  void anyHandler
}

// "Error handlers"
{
  const app = express()

  function hasCode(err: unknown, code: ErrorCode): boolean {
    return err instanceof Error && 'code' in err && err.code === code
  }

  const onError: ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (hasCode(err, 'EXPRESS_ERR_VIEW_NOT_FOUND')) return res.status(404).send('Not found')
    res.status(500).json({ error: err instanceof Error ? err.message : 'Internal Server Error' })
  }

  app.use(onError)

  // what the text says
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    next(err)
  })
  // @ts-expect-error a mistyped code
  hasCode(new Error(), 'EXPRESS_ERR_VIEW_NOTFOUND')
}

// "Routers with mergeParams"
{
  const app = express()

  const members = express.Router({ mergeParams: true })

  members.get<{ team: string; member: string }>('/:member', (req, res) => {
    res.send(`${req.params.member} of team ${req.params.team}`)
  })

  app.use('/teams/:team/members', members)

  // what the text says
  members.get('/:member', (req, res) => {
    exactly<string>()(req.params.member)
    // @ts-expect-error the parent's parameter needs the type argument
    void req.params.team
    res.end()
  })
}

// "app.error() and router.error()"
{
  const app = express()

  app.error('/users/:id', (err, req, res) => {
    res.status(500).send(`Could not load user ${req.params.id}`)
  })

  // what the text says: no annotations needed, whatever the parameters
  app.error((err, req, res, next) => {
    exactly<NextFunction>()(next)
    exactly<string>()(req.originalUrl)
    res.end()
  })
}

// (top level: `declare const` can't be in a block)
declare const onError: ErrorRequestHandler

const api = express.Router() // RouterWithErrorHandlers
api.error(onError)

const admin: RouterWithErrorHandlers = express.Router()
admin.error(onError)

const plain: Router = express.Router()
// plain.error(onError) is a type error: Router has no error()

// what the text says
exactly<RouterWithErrorHandlers>()(api)
// @ts-expect-error Router has no error()
plain.error(onError)
// @ts-expect-error Router has no listRoutes()
plain.listRoutes()

// "app.listRoutes() and router.listRoutes()"
{
  const app = express()

  function list(routes: RouteInfo[], prefix = ''): string[] {
    return routes.flatMap((route) => {
      const path = prefix + String(route.path)
      if (route.router === undefined) return route.methods.map((method) => `${method} ${path}`)
      return route.router.listRoutes ? list(route.router.listRoutes(), path) : []
    })
  }

  console.log(list(app.listRoutes()))

  // what the text says
  exactly<RouteInfo[]>()(app.listRoutes())
  exactly<RouteInfo[]>()(api.listRoutes())
}

// "req.signal and req.originalRoute"
{
  const app = express()

  app.get('/report/:id', async (req, res) => {
    const upstream = await fetch(`https://reports.example.com/${req.params.id}`, { signal: req.signal })
    const route: string | undefined = req.originalRoute
    res.set('X-Route', route ?? '').send(await upstream.text())
  })

  // what the text says
  app.get('/', (req) => {
    exactly<AbortSignal>()(req.signal)
    exactly<string | undefined>()(req.originalRoute)
  })
}

// "Diagnostics channels"
{
  dc.tracingChannel<unknown, RouterTraceContext>('express.router.request').subscribe({
    start(ctx) {},
    end(ctx) {},
    asyncStart(ctx) {},
    asyncEnd(ctx) {
      console.log('%s %s -> %d', ctx.req.method, ctx.req.originalRoute ?? ctx.req.originalUrl, ctx.res.statusCode)
    },
    error(ctx) {}
  })

  dc.subscribe('express.initialization', (message) => {
    const { app } = message as InitializationMessage
    app.disable('x-powered-by')
  })
}
