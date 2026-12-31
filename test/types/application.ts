// Every member of the app, router and route types, with the overloads of the
// routing methods, and what express() and express.Router() return.

import { EventEmitter } from 'node:events'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import * as http2 from 'node:http2'
import express, {
  type Application,
  type ErrorRequestHandler,
  type Express,
  type IRoute,
  type IRouter,
  type Request,
  type RequestHandler,
  type Response,
  type Router,
  type RouterWithErrorHandlers
} from '@abedmurrar/express'
import type * as core from '../../typings/core.js'
import { exactly } from './exact.js'

type Any = ReturnType<typeof JSON.parse>

const app = express()
const router = express.Router()
// with `new`, as Express 5.3.0 allows
exactly<Router>()(new express.Router())
exactly<Router>()(new express.Router({ strict: true }))
const handler: RequestHandler = (_req, _res, next) => next()
const onError: ErrorRequestHandler = (_err, _req, _res, next) => next()

// what the factories return
exactly<core.Express>()(app)
exactly<core.RouterWithErrorHandlers>()(router)
exactly<core.IRoute>()(new express.Route('/x'))
const asExpress: Express = app
const asApplication: Application = app
const asRouter: Router = router
const asIRouter: IRouter = router
const asRouterWithErrorHandlers: RouterWithErrorHandlers = router
const asRoute: IRoute = new express.Route('/x')
const emitter: EventEmitter = app
const appAsHandler: RequestHandler = app
const routerAsHandler: RequestHandler = router
void [asExpress, asApplication, asRouter, asIRouter, asRouterWithErrorHandlers, asRoute, emitter]
void [appAsHandler, routerAsHandler]

// settings
exactly<core.Express>()(app.set('etag', false))
exactly<Any>()(app.get('etag'))
exactly<core.Express>()(app.enable('trust proxy'))
exactly<core.Express>()(app.disable('trust proxy'))
exactly<boolean>()(app.enabled('trust proxy'))
exactly<boolean>()(app.disabled('trust proxy'))
exactly<Any>()(app.settings)
// @ts-expect-error
app.set(1, 2)
// @ts-expect-error
app.enable()
// @ts-expect-error
app.disable(1)
// @ts-expect-error
app.enabled(1)
// @ts-expect-error
app.disabled(1)

// the app itself
exactly<Record<string, Any> & core.Locals>()(app.locals)
exactly<string | string[]>()(app.mountpath)
exactly<string>()(app.path())
exactly<core.Router>()(app.router)
exactly<core.Request>()(app.request)
exactly<core.Response>()(app.response)
exactly<void>()(app.init())
exactly<void>()(app.defaultConfiguration())
exactly<core.RouteInfo[]>()(app.listRoutes())
exactly<core.RouteInfo[]>()(router.listRoutes())
exactly<string | RegExp>()(({} as core.RouteInfo).path)
exactly<core.RouteInfo[] | undefined>()(({} as core.MountedRouter).listRoutes?.())
exactly<core.Express>()(app.on('mount', (parent) => exactly<core.Application>()(parent)))
exactly<Any>()(app({} as IncomingMessage, {} as ServerResponse))
exactly<unknown>()(app({} as Request, {} as Response, () => {}))
exactly<unknown>()(router({} as Request, {} as Response, () => {}))
createServer(app)
// 6.x: Node's HTTP/2 compatibility API, with and without allowHTTP1
http2.createServer(app)
http2.createSecureServer({ allowHTTP1: true }, app)
exactly<Any>()(app({} as http2.Http2ServerRequest, {} as http2.Http2ServerResponse))
// Express 4's, which Express 5 doesn't have
exactly<Any>()(app.resource)
exactly<Any>()(app.map)
exactly<Any>()(app.routes)
exactly<Any>()(app._router)
exactly<core.ILayer[]>()(app.stack)
// @ts-expect-error
app.path('/x')
// @ts-expect-error
app.on('mount', (parent: string) => parent)

// views
exactly<core.Express>()(app.engine('html', (_path, _options, done) => done(null, 'html')))
exactly<void>()(app.render('view'))
exactly<void>()(app.render('view', { title: 'a' }))
exactly<void>()(
  app.render('view', { title: 'a' }, (err, html) => {
    exactly<Error>()(err)
    exactly<string>()(html)
  })
)
// a function fits the options too, so it isn't typed as the callback
app.render('view', (err: Error, html: string) => void [err, html])
// @ts-expect-error
app.engine('html')
// @ts-expect-error
app.render()

// listen
exactly<Server>()(app.listen())
exactly<Server>()(app.listen((error) => exactly<Error | undefined>()(error)))
exactly<Server>()(app.listen(3000))
exactly<Server>()(app.listen(3000, (error) => exactly<Error | undefined>()(error)))
exactly<Server>()(app.listen(3000, 'localhost'))
exactly<Server>()(app.listen(3000, 'localhost', (error) => exactly<Error | undefined>()(error)))
exactly<Server>()(app.listen(3000, 'localhost', 511))
exactly<Server>()(app.listen(3000, 'localhost', 511, (error) => exactly<Error | undefined>()(error)))
exactly<Server>()(app.listen('/tmp/app.sock'))
exactly<Server>()(app.listen('/tmp/app.sock', (error) => exactly<Error | undefined>()(error)))
exactly<Server>()(app.listen({ port: 0 }, (error) => exactly<Error | undefined>()(error)))
// @ts-expect-error
app.listen(3000, 'localhost', 511, 'not a callback')

// serverOptions (fork): the classes app.listen() gives its server
const serverOptions = app.serverOptions()
exactly<typeof IncomingMessage>()(serverOptions.IncomingMessage)
exactly<typeof ServerResponse>()(serverOptions.ServerResponse)
exactly<Server>()(createServer(app.serverOptions(), app))
createServer({ ...app.serverOptions(), keepAliveTimeout: 5000 }, app)
// 6.x: and those of HTTP/2
exactly<typeof http2.Http2ServerRequest>()(serverOptions.Http2ServerRequest)
exactly<typeof http2.Http2ServerResponse>()(serverOptions.Http2ServerResponse)
exactly<http2.Http2Server>()(http2.createServer(app.serverOptions(), app))
http2.createSecureServer({ ...app.serverOptions(), allowHTTP1: true }, app)

// param, on both
exactly<core.Express>()(app.param('id', (_req, _res, next) => next()))
exactly<core.Express>()(app.param(['id', 'page'], (_req, _res, next) => next()))
exactly<core.RouterWithErrorHandlers>()(router.param('id', (_req, _res, next) => next()))
// @ts-expect-error
app.param(1, handler)
// @ts-expect-error
router.param('id')

// A routing method (IRouterMatcher): a path, then handlers, in each form.
type UserParams = { id: string }
exactly<core.Express>()(app.post('/:id', handler))
exactly<core.Express>()(app.post('/:id', [handler, handler], onError))
exactly<core.Express>()(app.post('/:id', onError))
exactly<core.Express>()(app.post<UserParams>(['/:id', /x/], (req, res) => void [exactly<string>()(req.params.id), res]))
exactly<core.Express>()(app.post(['/a', '/b'], (req, res) => void [req, res]))
exactly<core.Express>()(app.post(['/a', '/b'], [handler], onError))
exactly<core.Express>()(app.post(/x/, handler))
exactly<core.Express>()(app.post('/sub', express()))
app.post<'/:id', UserParams, { ok: boolean }, { name: string }, { page?: string }, { user: string }>(
  '/:id',
  (req, res) => {
    exactly<{ name: string }>()(req.body)
    exactly<{ page?: string }>()(req.query)
    exactly<string>()(res.locals.user)
    res.json({ ok: true })
    // @ts-expect-error
    res.json({})
  }
)
// @ts-expect-error a path
app.post(handler)
// @ts-expect-error
app.post('/x', 'not a handler')
// @ts-expect-error
app.post(1, handler)

// A method without a path (IRouterHandler): use() and a route's methods.
exactly<core.Express>()(app.use(handler))
exactly<core.Express>()(app.use(handler, [handler], onError))
exactly<core.Express>()(app.use('/x', handler))
exactly<core.Express>()(app.use('/x', router, express()))
exactly<core.Express>()(app.use(['/a', /b/], handler))
exactly<core.RouterWithErrorHandlers>()(router.use(handler))
exactly<core.RouterWithErrorHandlers>()(router.use('/x', handler, [handler], onError))
exactly<core.RouterWithErrorHandlers>()(router.use(router, app))
app.use<UserParams, { ok: boolean }, { name: string }, { page?: string }, { user: string }>((req, res, next) => {
  exactly<string>()(req.params.id)
  exactly<{ name: string }>()(req.body)
  exactly<{ page?: string }>()(req.query)
  exactly<string>()(res.locals.user)
  next()
})
declare const userHandler: RequestHandler<UserParams>
exactly<core.Express>()(app.use<UserParams>(userHandler))
exactly<core.Express>()(app.use<UserParams>(userHandler, [handler], onError))
// @ts-expect-error
app.use(1)
// @ts-expect-error
app.use('/x', 1)
// @ts-expect-error
router.use('/x', 'not a handler')

// error handlers (IRouterErrorMatcher)
exactly<core.Express>()(app.error(onError))
exactly<core.Express>()(app.error((err, _req, res) => void [exactly<Any>()(err), res]))
exactly<core.Express>()(app.error('/:id', (_err, req, res) => void [exactly<string>()(req.params.id), res]))
exactly<core.Express>()(app.error(['/a', /b/], onError, [onError]))
exactly<core.RouterWithErrorHandlers>()(router.error(onError))
// @ts-expect-error
router.error(1)

// the methods with a helper, on the app, a router and a route; every other
// method through method() (6.x, MIGRATING-6.md)
app.all('/x', handler).get('/x', handler).post('/x', handler).put('/x', handler).delete('/x', handler)
app.patch('/x', handler).options('/x', handler).head('/x', handler).trace('/x', handler)
exactly<core.Express | undefined>()(app.query?.('/x', handler))
exactly<core.Express>()(app.method('PROPFIND', '/x', handler).method('m-search', '/x', handler, [handler], onError))
app.method('REPORT', '/users/:id', (req, res) => void [exactly<string>()(req.params.id), res])
// several paths, as with the helpers
exactly<core.Express>()(app.method('LOCK', ['/a', /b/], handler))
router.all('/x', handler).get('/x', handler).post('/x', handler).put('/x', handler).delete('/x', handler)
router.patch('/x', handler).options('/x', handler).head('/x', handler).trace('/x', handler)
exactly<core.RouterWithErrorHandlers | undefined>()(router.query?.('/x', handler))
exactly<core.RouterWithErrorHandlers>()(router.method('mkcol', '/x', handler))
// no helper for these at runtime in 6.x; still declared, deprecated, for
// @types/express (test/types/interop.ts)
void app.propfind
void router.copy
void [app.checkout, app.connect, app.lock, app.merge, app.mkactivity, app.mkcol, app.move, app['m-search']]
void [app.notify, app.proppatch, app.purge, app.report, app.search, app.subscribe, app.unlock, app.unsubscribe]
void [app.link, app.unlink]
// the types method() is declared with
exactly<core.IRouterMethodMatcher<core.Express>>()(app.method)
const methodNames: core.HttpMethodName[] = ['PROPFIND', 'm-search']
// @ts-expect-error: either case, not a mix
const mixedCase: core.HttpMethodName = 'Propfind'
void [methodNames, mixedCase]
// core's own declaration: the name given, when in lower case it is a method
const coreAnyCase: core.AnyCaseHttpMethod<'M-Search'> = 'M-Search'
// @ts-expect-error: not a method, so HttpMethodName, which it doesn't match
const coreNotAnyCase: core.AnyCaseHttpMethod<'Gte'> = 'Gte'
void [coreAnyCase, coreNotAnyCase]
// @ts-expect-error: not a method Node supports
app.method('GTE', '/x', handler)
// method() itself takes any letter case, as at run time
exactly<core.Express>()(app.method('Propfind', '/x', handler).method('M-Search', '/x', handler))
app.method('Report', '/users/:id', (req, res) => void [exactly<string>()(req.params.id), res])
exactly<core.RouterWithErrorHandlers>()(router.method('MkCol', '/x', handler))
declare const someMethods: 'Get' | 'propFind'
app.method(someMethods, '/x', handler)
declare const anyString: string
// @ts-expect-error: a plain string may be any name
app.method(anyString, '/x', handler)
declare const oneUnknown: 'Get' | 'Gte'
// @ts-expect-error: every name must be a method
app.method(oneUnknown, '/x', handler)
// the names, from express itself
const fromExpress: express.HttpMethodName[] = ['GET', 'propfind']
const anyCase: express.AnyCaseHttpMethod<'Propfind'> = 'Propfind'
// @ts-expect-error: not a method, so HttpMethodName, which it doesn't match
const notAnyCase: express.AnyCaseHttpMethod<'Gte'> = 'Gte'
void [fromExpress, anyCase, notAnyCase]

const route = app.route('/:id')
exactly<core.IRoute<'/:id'>>()(route)
exactly<core.IRoute<'/:id'>>()(router.route('/:id'))
exactly<core.IRoute>()(app.route(['/a', /b/]))
exactly<core.IRoute>()(router.route(['/a', /b/]))
exactly<string>()(route.path)
exactly<core.ILayer[]>()(route.stack)
route.all(handler).get(handler).post(handler).put(handler).delete(handler).patch(handler).options(handler)
route.head(handler).trace(handler).query?.(handler)
exactly<core.IRoute<'/:id'> | undefined>()(route.method?.('LOCK', handler).method?.('unlock', handler, onError))
route.method?.('copy', (req, res) => void [exactly<string>()(req.params.id), res])
route.method?.('Copy', handler).method?.('UnLock', handler, onError)
// @ts-expect-error: not a method Node supports
route.method?.('GTE', handler)
void route.lock
void [route.checkout, route.copy, route.merge, route.mkactivity, route.mkcol, route.move, route['m-search']]
void [route.notify, route.purge, route.report, route.search, route.subscribe, route.unlock, route.unsubscribe]
exactly<core.IRouteMethodHandler<core.IRoute<'/:id'>, '/:id'> | undefined>()(route.method)
route.get((req, res) => void [exactly<string>()(req.params.id), res])
route.get(handler, onError)
route.get([handler], onError)
exactly<core.IRoute<'/:id'>>()(route.get<UserParams>(userHandler))
exactly<core.IRoute<'/:id'>>()(route.get<UserParams>(userHandler, [handler], onError))
exactly<core.IRoute<'/:id'> | undefined>()(route.method?.<UserParams>('LOCK', userHandler, [handler], onError))
route.get<UserParams, { ok: boolean }>((req, res) => void [req.params.id, res.json({ ok: true })])
// @ts-expect-error a route's methods take no path
route.get('/x', handler)
// @ts-expect-error
route.post()(1)
// @ts-expect-error
app.route()

// the stack
for (const layer of router.stack) {
  exactly<core.IRoute | undefined>()(layer.route)
  exactly<string>()(layer.name)
  exactly<Record<string, Any> | undefined>()(layer.params)
  exactly<string[]>()(layer.keys)
  exactly<string | undefined>()(layer.path)
  exactly<string>()(layer.method)
  exactly<boolean | undefined>()(layer.errorOnly)
  exactly<RegExp>()(layer.regexp)
  exactly<Any>()(layer.handle({} as core.Request, {} as core.Response, () => {}))
}

// next()
exactly<void>()(({} as core.NextFunction)())
exactly<void>()(({} as core.NextFunction)(new Error('x')))
exactly<void>()(({} as core.NextFunction)('route'))
exactly<void>()(({} as core.NextFunction)('router'))

// app.locals of a type
exactly<string>()(({} as core.Application<{ title: string }>).locals.title)
