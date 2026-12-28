'use strict'

// Packages people use with Express, each in an app of its own. Most of them
// replace or wrap a part of Express: methods of the response (express-winston,
// pino-http, apicache, express-interceptor, express-minify, response-time,
// connect-timeout), the URL or the method of the request (express-urlrewrite,
// method-override, connect-history-api-fallback), or the router
// (express-promise-router, routing-controllers, Feathers).
//
// Their own test suites are in scripts/ecosystem-suites.js, for the packages
// whose suite runs on any Express.

const express = require('express')
const { Buffer } = require('node:buffer')
const { createHmac } = require('node:crypto')
const { Writable } = require('node:stream')
const path = require('node:path')
const requests = require('./request.cjs')

const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const HTML = { accept: 'text/html' }
const files = path.join(__dirname, 'views')

// A stream that keeps the log lines, without the times and the port in them.
function log(app) {
  const lines = []
  app.get('/log', (req, res) => res.json(lines))
  return new Writable({
    write(chunk, encoding, callback) {
      const line = String(chunk).replace(/"(?:responseTime|remotePort)":\d+|\d+ms|"host":"[^"]+"/g, '-')
      // nor the stacks, which name files, and what 6.x doesn't send
      lines.push(line.replace(/\\n {4}at [^"]*|"(?:x-powered-by|etag)":"(?:[^"\\]|\\.)*",?/g, ''))
      callback()
    }
  })
}

// The cookies cookie-session makes with the key `key`.
function signedSession(session) {
  const cookie = 'session=' + Buffer.from(JSON.stringify(session)).toString('base64')
  return cookie + '; session.sig=' + createHmac('sha1', 'key').update(cookie).digest('base64url')
}

const PACKAGES = {
  'express-validator': [
    (app) => {
      const { body, matchedData, param, validationResult } = require('express-validator')
      const checks = [param('id').isInt().toInt(), body('email').isEmail().normalizeEmail(), body('tags').toArray()]
      app.post('/users/:id', express.json(), checks, (req, res) => {
        res.json({ errors: validationResult(req).array(), data: matchedData(req), id: req.params.id })
      })
    },
    [
      ['POST /users/7', { email: 'A.B@GMAIL.com', tags: 'x' }],
      ['POST /users/x', { email: 'no' }]
    ]
  ],
  celebrate: [
    (app) => {
      const { celebrate, errors, Joi, Segments } = require('celebrate')
      app.use(express.json())
      app.post('/', celebrate({ [Segments.BODY]: { n: Joi.number().required() } }), (req, res) => res.json(req.body))
      app.use(errors())
    },
    [
      ['POST /', { n: '5' }],
      ['POST /', { n: 'x' }]
    ]
  ],
  'express-jwt': [
    (app) => {
      const { expressjwt } = require('express-jwt')
      app.use(expressjwt({ secret: 'secret', algorithms: ['HS256'] }).unless({ path: ['/open'] }))
      app.use((req, res) => res.json([req.path, req.auth]))
      app.use((err, req, res, next) => res.status(err.status).json([err.name, err.code, err.message]))
    },
    [
      'GET /open',
      'GET /',
      ['GET /', undefined, { authorization: 'Bearer a.b.c' }],
      [
        'GET /',
        undefined,
        { authorization: 'Bearer ' + require('jsonwebtoken').sign({ sub: 'tobi' }, 'secret', { noTimestamp: true }) }
      ]
    ]
  ],
  'express-winston': [
    (app) => {
      const { errorLogger, logger } = require('express-winston')
      const { transports } = require('winston')
      const stream = new transports.Stream({ stream: log(app) })
      app.use(logger({ transports: [stream], responseWhitelist: ['statusCode', 'body'] }))
      app.get('/', (req, res) => res.json({ a: 1 }))
      app.get('/error', () => {
        throw new Error('thrown')
      })
      const left = ['date', 'error', 'exception', 'os', 'process', 'stack', 'trace']
      app.use(errorLogger({ transports: [stream], blacklistedMetaFields: left }))
    },
    ['GET /?x=1', 'GET /error', 'GET /none', 'GET /log']
  ],
  'pino-http': [
    (app) => {
      const options = { base: null, timestamp: false, genReqId: () => 1 }
      app.use(require('pino-http')(options, log(app)))
      app.get('/users/:id', (req, res) => {
        req.log.info('in the handler')
        res.json(req.params.id)
      })
      app.get('/error', () => {
        throw new Error('thrown')
      })
    },
    ['GET /users/5?a=1', 'GET /error', 'GET /none', 'GET /log']
  ],
  'method-override': [
    (app) => {
      app.use(require('method-override')('_method'), require('method-override')('X-Method'))
      app.route('/').delete(answer).put(answer).post(answer)
      function answer(req, res) {
        res.json([req.method, req.originalMethod])
      }
    },
    ['POST /?_method=DELETE', ['POST /', {}, { 'x-method': 'PUT' }], 'POST /']
  ],
  vhost: [
    (app) => {
      const sub = express()
      sub.get('/', (req, res) => res.json([req.vhost.host, req.vhost[0]]))
      app.use(require('vhost')('*.example.com', sub))
      app.get('/', (req, res) => res.send('the main app'))
    },
    ['GET /', ['GET /', undefined, { host: 'sub.example.com' }]]
  ],
  'express-urlrewrite': [
    (app) => {
      const rewrite = require('express-urlrewrite')
      app.use(rewrite('/js/*', '/public/$1'), rewrite(/^\/i(\w+)/, '/items/$1'))
      app.use((req, res) => res.json([req.url, req.originalUrl, req.path, req.query]))
    },
    ['GET /js/a/b.js', 'GET /iabc?x=1', 'GET /other']
  ],
  'connect-history-api-fallback': [
    (app) => {
      app.use(require('connect-history-api-fallback')({ index: '/part.ejs' }), express.static(files))
    },
    [['GET /a/page', undefined, HTML], 'GET /part.ejs', 'GET /none.js']
  ],
  'express-promise-router': [
    (app) => {
      const router = require('express-promise-router')()
      router.param('id', async (req, res, next, id) => {
        req.found = 'found ' + id
        return 'next'
      })
      router.get('/next', async () => 'next')
      router.get('/next', async (req, res) => res.send('the next handler'))
      router.get('/error', async () => {
        throw Object.assign(new Error('rejected'), { status: 418 })
      })
      router.get('/id/:id', async (req, res) => res.send(req.found))
      app.use('/router', router)
    },
    ['GET /router/next', 'GET /router/error', 'GET /router/id/4', 'GET /router/none']
  ],
  apicache: [
    (app) => {
      let n = 0
      app.use(require('apicache').newInstance().middleware('1 minute'))
      app.get('/', (req, res) => res.json(++n))
      app.get('/chunks', (req, res) => {
        res.set('X-A', 'b').write('a')
        res.end('b' + ++n)
      })
    },
    ['GET /', 'GET /', 'GET /chunks', 'GET /chunks', ['GET /', undefined, { 'x-apicache-bypass': 'true' }]]
  ],
  'express-interceptor': [
    (app) => {
      const interceptor = (req, res) => ({
        isInterceptable: () => /html/.test(res.get('Content-Type')),
        intercept: (body, send) => send(body.toUpperCase())
      })
      app.use(require('express-interceptor')(interceptor))
      app.get('/', (req, res) => res.send('<b>changed</b>'))
      app.get('/json', (req, res) => res.json('left as it is'))
      app.get('/chunks', (req, res) => {
        res.type('html').write('a')
        res.end('b')
      })
    },
    ['GET /', 'GET /json', 'GET /chunks']
  ],
  'express-minify': [
    (app) => {
      app.use(require('express-minify')())
      app.get('/script', (req, res) => res.type('js').send('function  a ( ) { return   1 }\n\n'))
      app.get('/json', (req, res) => res.json({ a: [1, 2] }))
      app.get('/text', (req, res) => res.type('text').send('a   b'))
    },
    ['GET /script', 'GET /json', 'GET /text']
  ],
  'response-time': [
    (app) => {
      app.use(require('response-time')((req, res, time) => res.setHeader('X-Time', typeof time)))
      app.get('/', (req, res) => res.send('answer'))
    },
    ['GET /', 'GET /none']
  ],
  'connect-timeout': [
    (app) => {
      app.get('/slow', require('connect-timeout')('20ms'), () => {})
      app.get('/fast', require('connect-timeout')('10s'), (req, res) => res.send('in time'))
    },
    ['GET /slow', 'GET /fast']
  ],
  'i18next-http-middleware': [
    (app) => {
      const { handle, LanguageDetector } = require('i18next-http-middleware')
      const instance = require('i18next').createInstance().use(LanguageDetector)
      const resources = { en: { translation: { hello: 'hello' } }, de: { translation: { hello: 'hallo' } } }
      instance.init({ fallbackLng: 'en', initAsync: false, preload: ['en', 'de'], resources })
      app.use(handle(instance))
      app.get('/', (req, res) => res.json([req.language, req.t('hello'), typeof res.locals.t]))
    },
    ['GET /', ['GET /', undefined, { 'accept-language': 'de,en;q=0.5' }], 'GET /?lng=de']
  ],
  'serve-index': [
    (app) => {
      app.use('/files', require('serve-index')(files))
    },
    ['GET /files', ['GET /files/', undefined, { accept: 'application/json' }], 'GET /files/none']
  ],
  'cookie-session and connect-flash': [
    (app) => {
      app.use(require('cookie-session')({ keys: ['key'] }), require('connect-flash')())
      app.get('/', (req, res) => {
        req.flash('info', 'message')
        res.redirect('/get')
      })
      app.get('/get', (req, res) => res.json([req.flash('info'), req.session.isNew]))
    },
    ['GET /', ['GET /get', undefined, { cookie: signedSession({ flash: { info: ['message'] } }) }]]
  ],
  'express-http-context and cls-rtracer': [
    (app) => {
      const context = require('express-http-context')
      const tracer = require('cls-rtracer')
      app.use(context.middleware, tracer.expressMiddleware({ useHeader: true, headerName: 'x-id' }))
      app.use((req, res, next) => {
        context.set('url', req.url)
        setImmediate(next)
      })
      app.get('/', async (req, res) => {
        await null
        res.json([context.get('url'), tracer.id()])
      })
    },
    [['GET /?a', undefined, { 'x-id': 'abc' }]]
  ],
  'express-prom-bundle': [
    (app) => {
      const promClient = { register: new (require('prom-client').Registry)() }
      const options = { includePath: true, includeUp: false, promRegistry: promClient.register, buckets: [100] }
      app.use(require('express-prom-bundle')(options))
      app.get('/users/:id', (req, res) => res.send(req.params.id))
      app.get('/count', async (req, res) => {
        const text = await promClient.register.metrics()
        res.send(text.replace(/^.*_sum.*$/gm, ''))
      })
    },
    ['GET /users/1', 'GET /users/2', 'GET /none', 'GET /count']
  ],
  'routing-controllers': [
    (app) => {
      require('reflect-metadata')
      const {
        BadRequestError,
        Body,
        Get,
        JsonController,
        Param,
        Post,
        useExpressServer
      } = require('routing-controllers')
      class Users {
        one(id) {
          return { id }
        }
        refused() {
          throw new BadRequestError('refused')
        }
        create(body) {
          return body
        }
      }
      // what TypeScript writes for decorators
      const types = (name, ...list) => Reflect.defineMetadata('design:paramtypes', list, Users.prototype, name)
      JsonController('/users')(Users)
      Get('/refused')(Users.prototype, 'refused')
      Get('/:id')(Users.prototype, 'one')
      Param('id')(Users.prototype, 'one', 0)
      types('one', String)
      Post('/')(Users.prototype, 'create')
      Body()(Users.prototype, 'create', 0)
      types('create', Object)
      useExpressServer(app, { controllers: [Users], development: false })
    },
    ['GET /users/5', 'GET /users/refused', ['POST /users', { a: 1 }], 'GET /none']
  ],
  '@feathersjs/express': [
    (app) => {
      const { default: feathersExpress, errorHandler, json, notFound, rest } = require('@feathersjs/express')
      const server = feathersExpress(require('@feathersjs/feathers').feathers(), app)
      server.use(json())
      server.configure(rest())
      server.use('messages', {
        find: async ({ query }) => [query],
        get: async (id) => ({ id }),
        create: async (data) => data
      })
      server.use(notFound())
      server.use(errorHandler({ logger: false, html: false }))
    },
    ['GET /messages?a=1', 'GET /messages/7', ['POST /messages', { text: 'hi' }], 'GET /none']
  ],
  'graphql-http': [
    (app) => {
      const { createHandler } = require('graphql-http/lib/use/express')
      const schema = require('graphql').buildSchema('type Query { hello(name: String): String }')
      app.all('/graphql', createHandler({ schema, rootValue: { hello: ({ name }) => 'hello ' + name } }))
    },
    [['POST /graphql', { query: '{ hello(name: "tobi") }' }], 'GET /graphql?query=%7Bhello%7D', ['POST /graphql', '{']]
  ],
  '@react-router/express': [
    (app) => {
      const { createRequestHandler } = require('@react-router/express')
      // a route without a component answers with its loader's or action's response
      const answer = async ({ params, request }) => {
        const headers = [
          ['Set-Cookie', 'a=1'],
          ['Set-Cookie', 'b=2']
        ]
        return new Response([request.method, params['*'], await request.text()].join(' '), { headers })
      }
      const module = { action: answer, loader: answer }
      const build = {
        assets: { entry: { imports: [], module: '' }, routes: {}, url: '', version: '' },
        entry: { module: {} },
        future: {},
        prerender: [],
        publicPath: '/',
        routeDiscovery: { manifestPath: '/__manifest', mode: 'initial' },
        routes: { all: { id: 'all', module, path: '*' } },
        ssr: true
      }
      app.all('/{*any}', createRequestHandler({ build, mode: 'production' }))
    },
    ['GET /a/page', ['POST /form', 'a=1', FORM]]
  ],
  sirv: [
    (app) => {
      app.use('/files', require('sirv')(files))
    },
    ['GET /files/part.ejs', ['GET /files/part.ejs', undefined, { range: 'bytes=0-3' }], 'GET /files/none']
  ],
  'better-sse': [
    (app) => {
      app.get('/', async (req, res) => {
        const session = await require('better-sse').createSession(req, res, { keepAlive: null })
        session.push('data', 'event', 'id')
        setImmediate(() => res.end())
      })
    },
    ['GET /']
  ]
}

module.exports = async function run() {
  const lines = []
  for (const [name, [configure, list]] of Object.entries(PACKAGES)) {
    const app = express()
    configure(app)
    // Feathers gives a promise of the server
    const server = await app.listen(0, '127.0.0.1')
    if (!server.listening) await new Promise((resolve) => server.once('listening', resolve))
    const answers = await requests(server.address().port, list)
    lines.push(...answers.map((line) => name + ' | ' + line))
  }
  return lines
}
