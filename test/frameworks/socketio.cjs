'use strict'

// Socket.IO on the server of an Express app, as its documentation sets it up:
// both share a session, a route sends to a room, and middleware of Express runs
// on Socket.IO's own requests (`io.engine.use()`), which for a WebSocket have a
// response that isn't Node's.

const crypto = require('node:crypto')
const http = require('node:http')
const express = require('express')
const session = require('express-session')
const { Server } = require('socket.io')
const { io: connect } = require('socket.io-client')
const requests = require('./request.cjs')

// The cookie of the session 'one', the only one there is.
const signature = crypto.createHmac('sha256', 'secret').update('one').digest('base64').replace(/=+$/, '')
const headers = { cookie: 'connect.sid=' + encodeURIComponent('s:one.' + signature) }

/** Adds the routes, and returns the middleware for Socket.IO. */
function setUp(app) {
  const sessions = session({ secret: 'secret', resave: false, saveUninitialized: false, genid: () => 'one' })
  app.use(sessions)
  app.post('/login', express.json(), (req, res) => {
    req.session.user = req.body.user
    res.json({ user: req.session.user })
  })
  app.get('/send/:room', (req, res) => {
    req.app.get('io').to(req.params.room).emit('news', req.session.user)
    res.sendStatus(202)
  })
  app.use('/socket.io', (_req, res) => res.send('Express has it'))

  const router = express.Router()
  router.use((req, res, next) => {
    req.seen = req.method + ' ' + req.url.split('?')[0]
    res.setHeader('x-router', 'yes')
    next()
  })
  router.get('/socket.io/', (req, _res, next) => {
    if (req.url.includes('refuse')) return next(new Error('refused'))
    next()
  })
  return [sessions, router]
}

function attach(app, server, middleware) {
  const io = new Server(server)
  app.set('io', io)
  for (const handler of middleware) io.engine.use(handler)
  io.engine.on('headers', (headers, req) => {
    headers['x-user'] = String(req.session?.user)
  })
  io.on('connection', (socket) => {
    const { request } = socket
    socket.join('room')
    socket.emit('hello', [request.session.user, request.seen, request.headers.cookie])
    socket.on('echo', (data, reply) => reply(data))
  })
}

/** What a client sees with these transports: its events, in order. */
async function talk(port, transports) {
  const lines = [transports.join(', then ')]
  const socket = connect('http://127.0.0.1:' + port, {
    transports,
    extraHeaders: headers,
    reconnection: false,
    forceNew: true
  })
  // ends the run, which would wait forever for the events below
  socket.on('connect_error', (err) => {
    throw err
  })
  const next = (event) => new Promise((resolve) => socket.once(event, resolve))
  const hello = next('hello')
  const upgraded = transports.length > 1 && new Promise((resolve) => socket.io.engine.once('upgrade', resolve))
  lines.push('hello ' + JSON.stringify(await hello))
  await upgraded
  lines.push('over ' + socket.io.engine.transport.name)
  lines.push('echo ' + JSON.stringify(await socket.emitWithAck('echo', { text: 'é'.repeat(3), bytes: Buffer.from('ab') })))
  const news = next('news')
  lines.push(...(await requests(port, [['GET /send/room', undefined, headers]])), 'news ' + (await news))
  const closed = next('disconnect')
  socket.disconnect()
  lines.push('closed ' + (await closed))
  return lines.join(' | ')
}

/** Why a connection was refused. */
function refused(port, transports) {
  return new Promise((resolve) => {
    const socket = connect('http://127.0.0.1:' + port, {
      transports,
      query: { refuse: 1 },
      reconnection: false,
      forceNew: true
    })
    socket.on('connect', () => resolve('connected'))
    socket.on('connect_error', (err) => {
      socket.close()
      resolve(['refused', transports, err.message, err.description?.message ?? err.description].join(' | '))
    })
  })
}

async function tryServer(server, app) {
  if (!server.listening) await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address()
  const lines = await requests(port, [['POST /login', { user: 'ada' }], ['GET /none', undefined, headers]])
  for (const transports of [['polling'], ['websocket'], ['polling', 'websocket']]) {
    lines.push(await talk(port, transports))
  }
  lines.push(await refused(port, ['polling']), await refused(port, ['websocket']))
  // Socket.IO's own answers: the handshake, whose id is random, two errors and its client
  const own = await requests(port, [
    ['GET /socket.io/?EIO=4&transport=polling', undefined, headers],
    'GET /socket.io/?EIO=4&transport=none',
    'GET /socket.io/?EIO=4&transport=polling&sid=none',
    'HEAD /socket.io/socket.io.js',
    'GET /socket.io-not'
  ])
  await app.get('io').close()
  return lines.concat(own.map((line) => line.replace(/"sid":"[^"]+"/, '"sid":""')))
}

module.exports = async function run() {
  // as documented: a server of the app's own
  const app = express()
  const server = http.createServer(app)
  attach(app, server, setUp(app))
  server.listen(0, '127.0.0.1')

  // and the server that app.listen() returns
  const listening = express()
  const middleware = setUp(listening)
  const returned = listening.listen(0, '127.0.0.1')
  attach(listening, returned, middleware)

  return (await tryServer(server, app)).concat(await tryServer(returned, listening))
}
