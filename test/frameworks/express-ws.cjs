'use strict'

const express = require('express')
const expressWs = require('express-ws')
const WebSocket = require('ws')
const requests = require('./request.cjs')

/** What a WebSocket to `url` gets: its messages, and how it ended. */
function talk(url, message) {
  return new Promise((resolve) => {
    const seen = [url]
    const socket = new WebSocket(url)
    if (message) socket.on('open', () => socket.send(message))
    socket.on('message', (data) => seen.push('message ' + data))
    socket.on('error', (err) => seen.push('error ' + err.message))
    socket.on('close', (code) => resolve(seen.concat('close ' + code).join(' | ')))
  })
}

module.exports = async function run() {
  const app = express()
  const { applyTo } = expressWs(app)
  app.use(function mark(req, _res, next) {
    req.mark = 'marked'
    next()
  })
  app.ws('/echo/:id', (socket, req) => {
    socket.on('message', (data) => {
      socket.send([req.params.id, req.mark, data].join(' '))
      socket.close(4000)
    })
  })
  const router = express.Router()
  applyTo(router)
  router.ws('/in', (socket, req) => {
    socket.send(req.baseUrl + ' ' + req.originalUrl)
    socket.close(4001)
  })
  app.use('/router', router)

  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address()
  const url = 'ws://127.0.0.1:' + port
  const lines = [await talk(url + '/echo/5', 'hello'), await talk(url + '/router/in'), await talk(url + '/none')]
  return lines.map((line) => line.replaceAll(url, '')).concat(await requests(port, ['GET /echo/5', 'GET /none']))
}
