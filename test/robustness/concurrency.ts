// Many requests at once: 500 requests in flight together across a few
// routes (route parameters, a query, a JSON body, an async handler that
// yields in the middle, res.locals set by middleware, and a 404), over
// keep-alive connections shared between them. Each request carries its own
// id in every place it can (path, query, header, body), and each answer must
// carry back that id and nothing from another request.

import assert from 'node:assert'
import http from 'node:http'
import { Buffer } from 'node:buffer'
import express from '../..'
import * as support from './support'

const COUNT = 500

function build(barrier?) {
  const app = express()
  if (barrier) app.use(barrier)
  app.use(function (req, res, next) {
    res.locals.id = req.get('X-Id')
    res.set('X-Echo-Id', req.get('X-Id'))
    next()
  })
  app.get('/user/:id', function (req, res) {
    res.json({ id: req.params.id, local: res.locals.id })
  })
  app.get('/search', function (req, res) {
    res.json({ id: req.query.id, local: res.locals.id })
  })
  app.post('/echo', express.json(), function (req, res) {
    res.json({ id: req.body.id, local: res.locals.id })
  })
  app.get('/async/:id', async function (req, res) {
    const before = req.params.id
    // let the other requests run in between
    await new Promise<any>(setImmediate)
    await new Promise<any>(setImmediate)
    res.json({
      id: before === req.params.id ? req.params.id : 'changed',
      local: res.locals.id,
      aborted: req.signal.aborted
    })
  })
  return app
}

function send(agent, port, i) {
  const id = 'r' + i
  const kind = i % 5
  const options: Record<string, any> = { agent: agent, host: '127.0.0.1', port: port, headers: { 'X-Id': id } }
  let body
  if (kind === 0) options.path = '/user/' + id
  if (kind === 1) options.path = '/search?id=' + id
  if (kind === 2) {
    options.method = 'POST'
    options.path = '/echo'
    body = JSON.stringify({ id: id })
    options.headers['Content-Type'] = 'application/json'
    options.headers['Content-Length'] = Buffer.byteLength(body)
  }
  if (kind === 3) options.path = '/async/' + id
  if (kind === 4) options.path = '/missing/' + id

  return new Promise<any>(function (resolve, reject) {
    const req = http.request(options, function (res) {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', function (chunk) {
        text += chunk
      })
      res.on('end', function () {
        resolve({ id: id, kind: kind, status: res.statusCode, echo: res.headers['x-echo-id'], text: text })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

// A middleware that holds every request until `count` of them have arrived,
// so they are all in the app at the same time.
function holdUntil(count) {
  let arrived = 0
  const all = support.deferred()
  return function (req, res, next) {
    if (++arrived === count) all.resolve()
    all.promise.then(function () {
      next()
    })
  }
}

function check(results) {
  return results.filter(function (r) {
    if (r.echo !== r.id) return true
    if (r.kind === 4) return r.status !== 404
    if (r.status !== 200) return true
    const body = JSON.parse(r.text)
    if (body.id !== r.id || body.local !== r.id) return true
    return r.kind === 3 && body.aborted !== false
  })
}

describe('robustness: many concurrent requests', function () {
  const uncaught = support.trackUncaught()
  let server
  let agent

  beforeEach(function () {
    uncaught.start()
  })

  afterEach(async function () {
    if (agent) agent.destroy()
    if (server && server.listening) await support.close(server)
    server = undefined
    uncaught.stop()
  })

  it('answers ' + COUNT + ' requests in flight at once, each with its own data', async function () {
    const app = build()
    const sockets = new Set()
    server = await support.listen(app)
    server.on('connection', function (socket) {
      sockets.add(socket)
    })
    // keep-alive connections, fewer than the requests, so most connections
    // carry several requests one after another
    agent = new http.Agent({ keepAlive: true, maxSockets: 50 })

    const port = server.address().port
    const all = []
    for (let i = 0; i < COUNT; i++) all.push(send(agent, port, i))
    const results = await Promise.all(all)

    assert.deepStrictEqual(check(results), [])
    assert.strictEqual(results.length, COUNT)
    assert.ok(sockets.size <= 50, sockets.size + ' connections')
    assert.ok(sockets.size < COUNT / 2, 'the connections were reused')
  })

  it('answers ' + COUNT + ' requests held in the app at the same time, each on its own connection', async function () {
    server = await support.listen(build(holdUntil(COUNT)))
    const port = server.address().port
    // Connect in waves of 50, each once the server has accepted the last:
    // Windows caps the listen backlog well below 500, and connections over it
    // are refused. Nothing is answered until all COUNT have arrived, so all
    // COUNT requests are still held in the app at the same time.
    let accepted = 0
    let waiting = null
    server.on('connection', function () {
      accepted++
      if (waiting && accepted >= waiting.count) waiting.resolve()
    })
    const all = []
    for (let i = 0; i < COUNT; i++) {
      all.push(send(false, port, i))
      if ((i + 1) % 50 === 0 && accepted < i + 1) {
        waiting = Promise.withResolvers()
        waiting.count = i + 1
        await waiting.promise
      }
    }
    const results = await Promise.all(all)

    assert.deepStrictEqual(check(results), [])
    assert.strictEqual(results.length, COUNT)
    assert.strictEqual(accepted, COUNT, 'one connection per request')
  })
})
