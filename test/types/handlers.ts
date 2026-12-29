// Route handlers with typed params, body, query and locals, the parameters
// inferred from path strings, async handlers, middleware and error handlers.

import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type ParamsDictionary,
  type Query,
  type Request,
  type RequestHandler,
  type Response
} from '@abedmurrar/express'

const app = express()

// Parameters inferred from the path string.
app.get('/users/:id', (req, res) => {
  const id: string = req.params.id
  res.send(id)
})
app.get('/users/:userId/books/:bookId', (req, res) => {
  const both: [string, string] = [req.params.userId, req.params.bookId]
  res.json(both)
})
app.get('/files/*path', (req, res) => {
  const segments: string[] = req.params.path
  res.send(segments.join('/'))
})
app.get('/flights/:from-:to', (req, res) => {
  res.send(req.params.from + req.params.to)
})
app.get('/plantae/:genus.:species', (req, res) => {
  res.send(req.params.genus + req.params.species)
})
app.get('/optional{/:page}', (req, res) => {
  const page: string | undefined = req.params.page
  res.send(page ?? '1')
})
app.get(/^\/commits\/(\w+)$/, (req, res) => {
  const sha: string | undefined = req.params[0]
  res.send(sha)
})
express
  .Router()
  .route('/items/:itemId')
  .get((req, res) => {
    const itemId: string = req.params.itemId
    res.send(itemId)
  })

// Typed params, response body, request body, query and locals.
interface UserParams {
  id: string
}
interface User {
  id: string
  name: string
}
interface NewUser {
  name: string
}
interface ListQuery extends Query {
  page?: string
}
interface AppLocals {
  requestStart: number
}

const getUser: RequestHandler<UserParams, User, never, Query, AppLocals> = (req, res) => {
  const started: number = res.locals.requestStart
  void started
  res.json({ id: req.params.id, name: 'Tobi' })
}
app.get('/typed/:id', getUser)

app.post<ParamsDictionary, User, NewUser>('/typed', (req, res) => {
  const name: string = req.body.name
  res.status(201).json({ id: '1', name })
})

app.get('/list', (req: Request<ParamsDictionary, User[], unknown, ListQuery>, res: Response<User[]>) => {
  const page: string | undefined = req.query.page
  void page
  res.json([])
})

function withLocals(_req: Request, res: Response<unknown, AppLocals>, next: NextFunction) {
  res.locals.requestStart = Date.now()
  next()
}
app.use(withLocals)

// Request handlers may return anything, including a promise (Express 5
// passes a rejection to next).
app.get('/async', async (_req, res) => {
  await Promise.resolve()
  res.send('done')
})
app.get('/returns', (_req, res) => res.json({ returned: true }))
const asyncMiddleware: RequestHandler = async (_req, _res, next) => {
  await Promise.resolve()
  next()
}
app.use(asyncMiddleware)

// next() forms
app.get(
  '/next',
  (_req, _res, next) => next('route'),
  (_req, _res, next) => next('router'),
  (_req, _res, next) => next(new Error('boom')),
  (_req, _res, next) => next()
)

// error handlers
const onError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err)
    return
  }
  res.status(500).json({ message: String(err) })
}
app.use(onError)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).send(err instanceof Error ? err.message : 'error')
})
app.get('/mixed', [asyncMiddleware, asyncMiddleware], onError)

// app.error() and router.error() (a fork addition): error
// handlers of any length, contextually typed, with an optional path as use().
app.error((err, req, res) => {
  const message: string = err instanceof Error ? err.message : String(err)
  const url: string = req.originalUrl
  res.status(500).send(message + url)
})
app.error(onError, [onError, (_err, _req, _res, next) => next()])
app.error('/users/:id', (_err, req, res) => {
  const id: string = req.params.id
  res.send(id)
})
app.error(['/a', /^\/b/], onError)
app.error(async (_err, _req, res) => {
  await Promise.resolve()
  res.end()
})
const chained: express.Express = app.error(onError).error('/x', onError)
void chained
// express.Router() returns a RouterWithErrorHandlers: a Router with error(),
// kept through chaining. The Router type itself has no error(), so a variable
// annotated express.Router doesn't show it.
const inferred = express.Router()
inferred.use((_req, _res, next) => next()).error(onError)
const errorRouter: express.Router = express.Router().error(onError).error('/x', onError)
const withErrors: express.RouterWithErrorHandlers = express.Router()
withErrors.get('/x', (_req, res) => res.end()).error('/x', onError)
const annotated: express.Router = express.Router()
// @ts-expect-error annotated as express.Router, which has no error() in the types
annotated.error(onError)
void [errorRouter, annotated]
// @ts-expect-error a handler, not a value
app.error(42)
// @ts-expect-error a handler, not a value
express.Router().error('/x', 'nope')

// app.listRoutes() and router.listRoutes() (a fork addition): `methods` and
// `router` tell a route from a mounted router or app.
function paths(routes: express.RouteInfo[], prefix = ''): string[] {
  return routes.flatMap((route) => {
    const path: string = prefix + String(route.path)
    if (route.router === undefined) {
      const methods: string[] = route.methods
      return methods.map((method) => `${method} ${path}`)
    }
    // a router or app of another package may not have it
    return paths(route.router.listRoutes?.() ?? [], path)
  })
}
void [paths(app.listRoutes()), paths(express.Router().listRoutes())]
const mountedRouter: express.MountedRouter = express.Router()
const mountedApp: express.MountedRouter = app
void [mountedRouter, mountedApp]
// @ts-expect-error annotated as express.Router, which has no listRoutes() in the types
annotated.listRoutes()
// @ts-expect-error it takes no arguments
app.listRoutes('/x')

// A handler typed with the base http types still fits.
app.use((req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => {
  void req.url
  void res.statusCode
  next()
})

// CookieOptions.priority takes undefined like the other options (strict mode
// here has exactOptionalPropertyTypes).
const cookie: express.CookieOptions = { priority: undefined, sameSite: undefined }
void cookie

// Behind a middleware typed for any route, the path still types the parameters (6.x).
const anyRoute: RequestHandler = (_req, _res, next) => next()
function anyRequest(_req: Request, _res: Response, next: NextFunction) {
  next()
}
app.get('/users/:id', anyRoute, (req, res) => {
  const id: string = req.params.id
  // @ts-expect-error a name the path doesn't have, as without the middleware
  void req.params.org
  res.send(id)
})
app.use('/files/*path', anyRequest, anyRoute, (req, _res, next) => {
  const segments: string[] = req.params.path
  void segments
  next()
})
express.Router().put('/users/:id', anyRoute, async (req, res) => {
  const id: string = req.params.id
  res.send(id)
})

// What a middleware says of the body, the query, the answer or the parameters still types the handler behind it.
interface Body {
  name: string
}
const checksBody: RequestHandler<any, any, Body> = (_req, _res, next) => next()
const checksAll: RequestHandler<ParamsDictionary, Body, Body, { page: string }> = (_req, _res, next) => next()
const checksParams: RequestHandler<{ id: number }> = (_req, _res, next) => next()
app.post('/users/:id', checksBody, (req, res) => {
  const { name }: Body = req.body
  // @ts-expect-error not in the body that checksBody lets through
  void req.body.age
  res.send(name + req.params.id.trim())
})
app.post('/users/:id', checksAll, (req, res) => {
  const page: string = req.query.page + req.params.id.trim()
  // @ts-expect-error not in the body that checksAll lets through
  void req.body.age
  // @ts-expect-error an answer that checksAll doesn't allow
  res.json(page)
})
app.post('/users/:id', checksParams, (req, res) => {
  const id: number = req.params.id
  res.json(id)
})

// Type arguments passed by hand mean what they did: the path, the parameters, the answer, the body.
app.post<string, { id: 'a' | 'b' }, Body>('/users/:id', anyRoute, (req, res) => {
  const id: 'a' | 'b' = req.params.id
  res.json({ name: id })
})
