---
title: New APIs
description: The APIs abedmurrar/express adds that Express 5.3.0 doesn't have, with a short example of each.
---

# New APIs

These are the APIs the fork adds on `master`. Express 5.3.0 doesn't have them, and an app that doesn't use them behaves as on Express 5.3.0. Each section says what the API does, shows a short example and links to its full entry in the API reference.

Changes to how the existing APIs behave are not new APIs, so they aren't here: see [Differences from Express 5.3.0](./differences). The fork also warns about routes that can't work as written, with `DEBUG=express:router` (see [Route warnings](/guide/debugging#route-warnings)), and prints deprecation warnings for what its 6.x line changes (see [Deprecations](./differences#deprecations)). For the TypeScript side of these APIs, see [Use the fork with TypeScript](./typescript#the-forks-own-apis).

The examples start from an app:

```js
import express from 'express'

const app = express()
```

## app.error() and router.error()

Add error handlers that run only for an error, however many parameters the function declares. A handler added with `app.use()` is an error handler only when it has exactly four parameters, so one that leaves out `next`, or whose `length` a wrapper, `bind` or a compiler changed, runs as a normal middleware instead. `app.error()` takes an optional path, as `app.use()` does.

```js
app.get('/', (req, res) => {
  throw new Error('boom')
})

app.get('/api/users', (req, res) => {
  throw new Error('database down')
})

// errors under /api get JSON
app.error('/api', (err, req, res) => {
  res.status(500).json({ error: err.message })
})

// three parameters: added with app.use(), this would run as a normal middleware
app.error((err, req, res) => {
  res.status(500).send('Something broke!')
})
```

`router.error()` does the same on a router. An error the router's handlers don't answer goes on to the error handlers of the app it is mounted on.

See [app.error()](/api/application#apperror) and [router.error()](/api/router#routererror).

## app.listRoutes() and router.listRoutes()

List what is registered on an app or a router, in the order it was added: one `{ path, methods, router }` object per path, for each route and each mounted router or app. A mounted router is not expanded: call `listRoutes()` on the entry's `router`. Listing never changes how the app routes.

```js
const admin = express.Router()
admin.get('/users', (req, res) => res.json([]))

app.get('/', (req, res) => res.send('home'))
app.use('/admin', admin)

console.log(app.listRoutes())
// [
//   { path: '/', methods: ['GET', 'HEAD'], router: undefined },
//   { path: '/admin', methods: undefined, router: admin }
// ]

console.log(admin.listRoutes())
// [{ path: '/users', methods: ['GET', 'HEAD'], router: undefined }]
```

`router.listRoutes()` comes from router 2.3.0, which a new install of Express 5.3.0 also gets, but router 2.3.0's doesn't list mounted apps. `app.listRoutes()` is the fork's.

See [app.listRoutes()](/api/application#applistroutes) and [router.listRoutes()](/api/router#routerlistroutes).

## app.serverOptions()

`app.listen()` makes its server with classes that create each `req` and `res` with the app's prototypes. `app.serverOptions()` returns those classes, for a server you make yourself:

```js
import http from 'node:http'

const server = http.createServer(app.serverOptions(), app)
server.listen(3000)
```

Without them, Node.js makes `req` and `res` with its own classes, and the app changes the prototypes of both on every request. On Node.js 24 that takes about 2.5 µs per request: timed on a CI runner on 2026-12-27 (Node.js 24.24, without the network or HTTP parsing), a route that sends "Hello World!" took 7.8 µs, against 5.3 µs with the app's classes. On Node.js 20 to 23 it makes a small app [about four times slower](./benchmarks#on-nodejs-22).

A server made with `http.createServer(app)` gets the classes by itself, from its second request on. It doesn't when the app isn't the server's only `request` listener, or when a function of yours calls the app. Then pass them: `http.createServer(app.serverOptions(), (req, res) => app(req, res))`. Socket.IO puts a function of its own in front of the app, so do the same there: `new Server(http.createServer(app.serverOptions(), app))`.

With `https.createServer()`, spread them into the TLS options: `https.createServer({ key, cert, ...app.serverOptions() }, app)`. On 6.x the same goes for HTTP/2, whose server always needs them: `http2.createSecureServer({ key, cert, allowHTTP1: true, ...app.serverOptions() }, app)`. Responses are the same either way. See [app.serverOptions()](/api/application#appserveroptions).

## req.originalRoute

The full path pattern of the route that matched: the paths of the routers and sub-apps it is mounted under, then the route's own path. It is to `req.route` what `req.originalUrl` is to `req.url`. It suits logs and metrics, where the URL itself would give one entry per user. It is `undefined` until a route matches, and when a RegExp path is involved.

```js
app.use((req, res, next) => {
  res.on('finish', () => {
    console.log(req.method, req.originalRoute ?? '(no route)', res.statusCode)
  })
  next()
})

const api = express.Router()
api.get('/users/:id', (req, res) => {
  res.json({ id: req.params.id })
})
app.use('/api', api)

// GET /api/users/7 logs: GET /api/users/:id 200
// GET /nothing     logs: GET (no route) 404
```

See [req.originalRoute](/api/request#reqoriginalroute).

## req.signal

An [`AbortSignal`](https://nodejs.org/api/globals.html#class-abortsignal) that aborts when the client goes away before the response has finished. Pass it to `fetch`, database drivers and timers, so work that nobody is waiting for stops. It never aborts once the response has finished, and a request that doesn't read it gets no signal and no listener. It behaves the same on Node.js 22, 24 and 26.

```js
import { setTimeout as sleep } from 'node:timers/promises'

app.get('/slow', async (req, res) => {
  try {
    await sleep(5000, undefined, { signal: req.signal })
    res.send('done')
  } catch (err) {
    if (!req.signal.aborted) throw err
    console.log('%s: the client went away', req.originalUrl)
  }
})
```

See [req.signal](/api/request#reqsignal).

## The `view engines` setting

Render the views of several template engines by name alone. A view name without a known extension tries the `view engine` extension first, then each extension in `view engines`, in order, and renders the first file it finds. Without this setting, only the `view engine` extension is tried.

```js
import ejs from 'ejs'

app.engine('html', ejs.renderFile)
app.set('view engine', 'ejs')
app.set('view engines', ['html'])

app.get('/about', (req, res) => {
  res.render('about') // views/about.ejs, or else views/about.html
})
```

When no file is found, the error lists every extension tried.

See [Several template engines](/api/application#several-template-engines).

## Strict routing on the mount path

With `strict: true`, a router mounted at `/docs` tells `/docs/a/` from `/docs/a`, but not on its mount path: `GET /docs` and `GET /docs/` both match the router's `/` route, as in Express 5.3.0. The `strictMount` option makes the mount path strict too, so `GET /docs` matches only routes for `''`.

```js
const docs = express.Router({ strict: true, strictMount: true })
docs.get('', (req, res) => res.redirect(301, '/docs/')) // GET /docs
docs.get('/', (req, res) => res.send('Docs home')) // GET /docs/
app.use('/docs', docs)
```

For a sub-app, the `strict mount routing` setting does the same, with `strict routing` on. Sub-apps inherit it, as they inherit `strict routing`.

```js
const blog = express()
blog.set('strict routing', true)
blog.set('strict mount routing', true)
blog.get('/', (req, res) => res.send('Blog home')) // GET /blog/, not GET /blog
app.use('/blog', blog)
```

See [Router()](/api/router#router) and the [application settings](/api/application#application-settings).

## Error codes

Every error Express creates has a stable `code`, such as `EXPRESS_ERR_VIEW_NOT_FOUND`, so an error handler can branch on it instead of on the message. The property isn't enumerable, so logged and serialised errors look as on Express 5.3.0. Errors that already had a code, such as `ENOENT` from a missing file, keep it.

```js
app.get('/report', (req, res) => {
  res.format({
    'text/csv': () => res.send('id,name\n1,tobi\n'),
    'application/json': () => res.json([{ id: 1, name: 'tobi' }])
  })
})

app.error((err, req, res, next) => {
  if (err.code !== 'EXPRESS_ERR_NOT_ACCEPTABLE') return next(err)
  res.status(406).send(`Ask for one of: ${err.types.join(', ')}`)
})
```

In TypeScript, the `ErrorCode` type lists every code. See [Error codes](/api/errors) for the list and what raises each one.

## Diagnostics channels

Express publishes events on Node.js's [`diagnostics_channel`](https://nodejs.org/api/diagnostics_channel.html), so APMs, tracers and loggers can watch an app without patching it. Every middleware, route handler, error handler and `app.param()` callback is traced through the `express.router.request` `TracingChannel`, with the same events and payload as router 2.3.0, so subscribers written for it work unchanged. Each `express()` call publishes `{ app }` on `express.initialization`. Nothing is published when a channel has no subscribers.

```js
import dc from 'node:diagnostics_channel'

const onTrace = {
  start(ctx) {},
  end(ctx) {},
  asyncStart(ctx) {},
  asyncEnd(ctx) {},
  error(ctx) {
    console.error('%s %s failed in %s:', ctx.req.method, ctx.req.originalUrl, ctx.handler.name, ctx.error)
  }
}
dc.tracingChannel('express.router.request').subscribe(onTrace)

function onApp({ app }) {
  app.set('trust proxy', 'loopback')
}
dc.subscribe('express.initialization', onApp)
```

`dc.tracingChannel('express.router.request').unsubscribe(onTrace)` and `dc.unsubscribe('express.initialization', onApp)` stop them. See [Diagnostics channels](/api/diagnostics) for when each event fires and what the payload holds.
