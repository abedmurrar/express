---
title: Use the fork with TypeScript
description: How to type route handlers, route parameters, error handlers, routers and the fork's own APIs with the types abedmurrar/express ships, and how to run .ts files with Node.js.
---

# Use the fork with TypeScript

The fork ships its own types, so `import express from 'express'` is typed with only `@types/node` installed. [Install the fork](./install#typescript) covers installing them, moving off `@types/express` and the names of the types. This page shows how to use them.

Every example on this page is compiled in the fork's type tests (`test/types/docs-typescript.ts`), in strict mode and with `strict` off.

## Let the route type the handler

A handler passed straight to `app.get()`, `app.use()` or another route method gets its types from there: `req`, `res` and `next` need no annotations. Annotate only a handler you write on its own, and an error handler added with `app.use()` (see [Error handlers](#error-handlers)).

```ts
import express from 'express'

const app = express()

app.get('/', (req, res) => {
  res.send(`Hello from ${req.hostname}`)
})
```

## Route parameters from the path

The parameters come from the path string, in Express 5's [path syntax](/guide/path-syntax):

```ts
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
```

A name the path doesn't have, such as `req.params.name` in the first route, is a type error. When the path is only known as a `string`, or is an array of paths, `req.params` is a `ParamsDictionary`: any name is allowed, and its value is a `string`, or a `string[]` for a wildcard. A RegExp path gives a `ParamsFlatDictionary`, with the capture groups by number: `req.params[0]` is the first.

### With a middleware in front

A middleware typed as `RequestHandler`, or with a plain `Request`, takes any route's parameters. In front of a handler it takes that handler's types away: `req.params.id` is a `string | string[]` there, as with `@types/express`. Make the middleware generic, and the path types the handler again:

```ts
import type { NextFunction, Request, Response } from 'express'

function requireUser<P>(req: Request<P>, res: Response, next: NextFunction) {
  if (req.get('authorization')) next()
  else res.sendStatus(401)
}

app.get('/users/:id/posts', requireUser, (req, res) => {
  const id: string = req.params.id
  res.send(id)
})
```

For a middleware you can't change, such as an `authenticate` from a package, use [`app.route()`](/api/application#approute), where the path alone types every handler:

```ts
app.route('/users/:id/friends').get(authenticate, (req, res) => {
  const id: string = req.params.id
  res.send(id)
})
```

## Params, body, query and res.locals

`Request` and `Response` take type arguments, in this order:

- `Request<P, ResBody, ReqBody, ReqQuery, Locals>`: the route parameters, the response body, the request body, the query and `res.locals`.
- `Response<ResBody, Locals>`: the response body and `res.locals`.
- `RequestHandler<P, ResBody, ReqBody, ReqQuery, Locals>`: a whole handler, with the same arguments as `Request`.

The route methods take the same arguments as `RequestHandler`, so a handler passed to them can stay unannotated:

```ts
import express, { type ParamsDictionary, type Request, type RequestHandler, type Response } from 'express'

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
```

These types are what you tell TypeScript, not what Express checks: `express.json()` gives whatever the client sent, so validate `req.body` before you rely on its type. The query parser gives strings, arrays and objects, never numbers, so a query field is a `string` (or `string[]`) that you convert yourself.

`res.locals` is typed with the `Locals` argument:

```ts
import type { NextFunction, Request, Response } from 'express'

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
```

## Add to every request with `declare global`

For something your middleware puts on every request, such as the signed-in user, add it to the global `Express` namespace once, instead of passing type arguments everywhere. Every `Request`, `Response` and app type picks it up:

```ts
import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'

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
```

Then `req.user` and `res.locals.requestId` are typed in every handler:

```ts
app.use(authenticate)

app.get('/me', (req, res) => {
  if (req.user) res.json({ email: req.user.email, requestId: res.locals.requestId })
  else res.sendStatus(401)
})
```

Put the `declare global` block in a module (a file with an `import` or `export`) that the compiler sees: a file your code imports, or one in the `include` of your `tsconfig.json`. `Express.Application` and `Express.Response` can be added to the same way. Middleware with its own `@types` package does this for you: `@types/passport` declares `req.user` as `Express.User`, so with passport, add your fields to `Express.User` and leave `Request` alone.

## Error handlers

An error handler gets `err` as `any`, because anything can be thrown. Narrow it before reading it. The `ErrorCode` type lists the codes of the errors Express creates (see [Error codes](/api/errors)), so a mistyped code is a type error:

```ts
import express, { type ErrorCode, type ErrorRequestHandler } from 'express'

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
```

A four-parameter function written inline in `app.use()` isn't typed from the call, so type it as `ErrorRequestHandler`, as above, or annotate its parameters. [`app.error()`](#apperror-and-routererror) types them for you.

## Routers with mergeParams

A router made with `mergeParams: true` sees the parameters of the path it is mounted at, but its own paths don't name them, so TypeScript can't know them. Pass all the parameters as the method's first type argument:

```ts
const members = express.Router({ mergeParams: true })

members.get<{ team: string; member: string }>('/:member', (req, res) => {
  res.send(`${req.params.member} of team ${req.params.team}`)
})

app.use('/teams/:team/members', members)
```

Without the type argument, `req.params.member` is typed and `req.params.team` is a type error.

## The fork's own APIs

The [new APIs](./new-apis) are typed too. Express 5.3.0 and `@types/express` have none of them.

### app.error() and router.error()

Handlers passed to `app.error()` are typed as error handlers whatever their number of parameters, so they need no annotations. A path's parameters are typed, as in `app.get()`:

```ts
app.error('/users/:id', (err, req, res) => {
  res.status(500).send(`Could not load user ${req.params.id}`)
})
```

`express.Router()` returns a `RouterWithErrorHandlers`: a `Router` that also has `error()` and `listRoutes()`. The `Router` type itself doesn't have them, so that routers typed with `@types/express-serve-static-core` still fit it. Let the type be inferred, or annotate with `RouterWithErrorHandlers`. `new express.Router()` has the type `Router`, so leave `new` out to use them:

```ts
import express, { type ErrorRequestHandler, type Router, type RouterWithErrorHandlers } from 'express'

declare const onError: ErrorRequestHandler

const api = express.Router() // RouterWithErrorHandlers
api.error(onError)

const admin: RouterWithErrorHandlers = express.Router()
admin.error(onError)

const plain: Router = express.Router()
// plain.error(onError) is a type error: Router has no error()
```

### app.listRoutes() and router.listRoutes()

They return `RouteInfo[]`. An entry is either a route, with `methods: string[]` and `router: undefined`, or something mounted, with `methods: undefined` and a `router`. Checking `router` tells them apart. A mounted router or app from another package may have no `listRoutes()`, so it is optional on `router`:

```ts
import type { RouteInfo } from 'express'

function list(routes: RouteInfo[], prefix = ''): string[] {
  return routes.flatMap((route) => {
    const path = prefix + String(route.path)
    if (route.router === undefined) return route.methods.map((method) => `${method} ${path}`)
    return route.router.listRoutes ? list(route.router.listRoutes(), path) : []
  })
}

console.log(list(app.listRoutes()))
```

### req.signal and req.originalRoute

`req.signal` is an `AbortSignal`, and `req.originalRoute` is a `string`, or `undefined` before a route matches:

```ts
app.get('/report/:id', async (req, res) => {
  const upstream = await fetch(`https://reports.example.com/${req.params.id}`, { signal: req.signal })
  const route: string | undefined = req.originalRoute
  res.set('X-Route', route ?? '').send(await upstream.text())
})
```

### Diagnostics channels

`RouterTraceContext` is what every event of the `express.router.request` channel carries, and `InitializationMessage` is what `express.initialization` publishes (see [Diagnostics channels](/api/diagnostics)):

```ts
import dc from 'node:diagnostics_channel'
import type { InitializationMessage, RouterTraceContext } from 'express'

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
```

## Run .ts files with Node.js

Node.js can run a `.ts` file without a build step: it removes the types and runs what is left.

```bash
node src/app.ts
```

- **Node.js 22.18.0 and later, and every Node.js 24 and 26,** do this by default.
- **Node.js 22.6.0 to 22.17.x** need a flag: `node --experimental-strip-types src/app.ts`. Earlier Node.js 22 releases can't strip types; the fork supports no Node.js older than 22.

Node.js doesn't check the types, so run `npx tsc` for that. [Installing](/starter/installing#typescript) has a `tsconfig.json` whose options make `tsc` reject what Node.js can't run. In short:

- Import types with `import type`, or with `type` in front of the name (`import express, { type Request } from 'express'`). Node.js removes only the imports marked as types, so `import { Request } from 'express'` fails as the file loads: `The requested module 'express' does not provide an export named 'Request'`.
- Import your own files with their `.ts` extension: `import { authenticate } from './auth.ts'`.
- Use only syntax that can be removed: no `enum`, no `namespace` with code in it, and no parameter properties in constructors. `declare global { namespace Express { ... } }` is fine, as it is only types.
