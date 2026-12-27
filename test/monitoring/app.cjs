'use strict'

// The app each tool watches, and the requests it gets, one at a time.

const http = require('node:http')

const REQUESTS = [
  'GET /hello',
  'HEAD /hello',
  'OPTIONS /hello',
  'GET /api/users/7',
  'GET /api/items',
  'POST /api/items',
  'GET /sub/page/3',
  'GET /static/app.cjs',
  'GET /static/none',
  'GET /skip',
  'GET /one',
  'GET /two/2',
  'GET /first/in',
  'GET /second/in',
  'GET /re12',
  'GET /numbered15',
  'GET /thrown/1',
  'GET /rejected/1',
  'GET /passed',
  'GET /teapot',
  'GET /none'
]

function addRoutes(express, app) {
  app.set('env', 'test')
  app.use(function logger(_req, _res, next) {
    next()
  })
  app.param('id', function appParam(_req, _res, next) {
    next()
  })

  const api = express.Router()
  api.param('id', function routerParam(_req, _res, next) {
    next()
  })
  api.get(
    '/users/:id',
    function first(_req, _res, next) {
      next()
    },
    function getUser(req, res) {
      res.json({ id: req.params.id })
    }
  )
  api
    .route('/items')
    .get(function list(_req, res) {
      res.send('list')
    })
    .post(express.json(), function create(req, res) {
      res.status(201).json(req.body)
    })
  app.use('/api', api)

  const sub = express()
  sub.get('/page/:n', function page(_req, res) {
    res.send('page')
  })
  app.use('/sub', sub)

  const inner = express.Router()
  inner.get('/in', function inside(_req, res) {
    res.send('in')
  })
  app.use(['/first', '/second'], inner)

  app.use('/static', express.static(__dirname))
  app.get('/hello', function hello(_req, res) {
    res.send('hello')
  })
  app.get(
    '/skip',
    function skip(_req, _res, next) {
      next('route')
    },
    function never(_req, res) {
      res.send('never')
    }
  )
  app.get('/skip', function after(_req, res) {
    res.send('after')
  })
  app.get(['/one', '/two/:x'], function several(_req, res) {
    res.send('several')
  })
  app.get(/^\/re(\d+)$/, function regexp(_req, res) {
    res.send('regexp')
  })
  // enough literal paths for the router's path index
  for (let i = 0; i < 20; i++) {
    app.get('/numbered' + i, function numbered(_req, res) {
      res.send('numbered')
    })
  }

  app.get('/thrown/:x', function thrown() {
    throw new Error('thrown')
  })
  app.get('/rejected/:x', async function rejected() {
    throw new Error('rejected')
  })
  app.get('/passed', function passed(_req, _res, next) {
    next(new Error('passed'))
  })
  app.get('/teapot', function teapot(_req, _res, next) {
    next(Object.assign(new Error('teapot'), { status: 418 }))
  })
  app.use(function onError(err, _req, _res, next) {
    next(err)
  })
}

function send(port, line) {
  const [method, path] = line.split(' ')
  const body = method === 'POST' ? '{"a":1}' : undefined
  const headers = body ? { 'content-type': 'application/json' } : {}
  return new Promise((resolve, reject) => {
    http
      .request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
        res.resume()
        // the tools finish a request's spans just after the response
        res.on('end', () => setTimeout(resolve, 20, res.statusCode))
      })
      .on('error', reject)
      .end(body)
  })
}

/**
 * Runs the app on `express` and sends it the requests. Returns a line for each
 * response. `onRequest(line)` is called before each request.
 */
module.exports = async function run(express, onRequest) {
  const app = express()
  addRoutes(express, app)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const lines = []
  for (const line of REQUESTS) {
    onRequest?.(line)
    lines.push('response ' + line + ' ' + (await send(server.address().port, line)))
  }
  return lines
}
