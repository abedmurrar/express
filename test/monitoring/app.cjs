'use strict'

// The apps each tool watches, and the requests they get, one at a time.

const fs = require('node:fs')
const http = require('node:http')

// What a tool that looks for attacks has to find, wherever it is: Datadog in the
// request, Aikido in the name of the file that open() reads.
const ATTACK = '../../../etc/passwd'

const BODIES = {
  'POST /api/items': ['application/json', '{"a":1}'],
  'POST /attack/json': ['application/json', JSON.stringify({ a: ATTACK })],
  'POST /attack/form': ['application/x-www-form-urlencoded', 'a=' + encodeURIComponent(ATTACK)],
  'POST /attack/text': ['text/plain', ATTACK],
  'POST /attack/use': ['application/json', JSON.stringify({ a: ATTACK })]
}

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
  'POST /attack/json',
  'POST /attack/form',
  'POST /attack/text',
  'POST /attack/use',
  'GET /attack/query?a=' + encodeURIComponent(ATTACK),
  'GET /attack/param/' + encodeURIComponent(ATTACK),
  'GET /none'
]

// to an app without an error handler
const UNHANDLED = ['GET /unhandled/thrown/1', 'GET /unhandled/rejected/1', 'GET /unhandled/none']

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

  app.post('/attack/json', express.json(), function json(req, res) {
    open(req.body.a, res)
  })
  app.post('/attack/form', express.urlencoded(), function form(req, res) {
    open(req.body.a, res)
  })
  app.post('/attack/text', express.text(), function text(req, res) {
    open(req.body, res)
  })
  app.use('/attack/use', express.json(), function use(req, res) {
    open(req.body.a, res)
  })
  app.get('/attack/query', function query(req, res) {
    open(req.query.a, res)
  })
  app.get('/attack/param/:x', function param(req, res) {
    open(req.params.x, res)
  })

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

function open(name, res) {
  try {
    fs.readFileSync(__dirname + '/' + name)
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  res.send('opened')
}

function addUnhandled(_express, app) {
  app.set('env', 'test')
  app.get('/unhandled/thrown/:x', function unhandledThrown() {
    throw new Error('unhandled thrown')
  })
  app.get('/unhandled/rejected/:x', async function unhandledRejected() {
    throw new Error('unhandled rejected')
  })
}

function send(port, line) {
  const [method, path] = line.split(' ')
  const [type, body] = BODIES[line] ?? []
  // Datadog's rules take a request without a user agent for an attack
  const headers = { 'user-agent': 'test', ...(body && { 'content-type': type }) }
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
 * Runs the apps on `express` and sends them the requests. Returns a line for each
 * response. `onRequest(line)` is called before each request.
 */
module.exports = async function run(express, onRequest) {
  const lines = []
  for (const [addTo, requests] of [
    [addRoutes, REQUESTS],
    [addUnhandled, UNHANDLED]
  ]) {
    const app = express()
    addTo(express, app)
    const server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    for (const line of requests) {
      onRequest?.(line)
      lines.push('response ' + line + ' ' + (await send(server.address().port, line)))
    }
  }
  return lines
}
