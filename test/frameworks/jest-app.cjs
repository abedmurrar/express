'use strict'

// Jest runs this (jest.cjs). Not asked here: a path without a route while the
// timers are faked, which gets no answer on Express 5.3.0 either.

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { Readable } = require('node:stream')

const lines = []

function createApp() {
  const express = require('express')
  const app = express()
  // the fork's 6.x never sends it, and a test counts the headers set
  app.disable('x-powered-by')
  app.use(express.json(), express.urlencoded(), express.text(), express.raw())
  app.use('/static', express.static(__dirname))
  app.get('/text', (_req, res) => res.send('héllo'))
  app.get('/buffer', (_req, res) => res.send(Buffer.from([0, 255, 1])))
  app.get('/bytes', (_req, res) => res.send(new Uint8Array([1, 2, 3])))
  app.get('/json', (_req, res) => res.json({ date: new Date(5), buffer: Buffer.from('a') }))
  app.get('/cookie', (_req, res) => res.cookie('a', { b: 1 }, { expires: new Date(1e12) }).send('set'))
  app.get('/file', (_req, res) => res.sendFile('request.cjs', { root: __dirname }))
  app.get('/no-file', (_req, res) => {
    res.sendFile('none', { root: __dirname }, (err) => res.json([err instanceof Error, err.status, err.code]))
  })
  app.get('/stream', (_req, res) => Readable.from(['one ', 'two']).pipe(res))
  app.get(/^\/number(\d+)$/, (req, res) => res.json(req.params))
  app.get('/path/:a{/:b}', (req, res) => res.json({ ...req.params, query: req.query, ip: req.ip }))
  app.get('/thrown', () => {
    throw new TypeError('thrown')
  })
  app.get('/rejected', async () => {
    throw new RangeError('rejected')
  })
  // Node's own promise and error
  app.get('/node-rejected', () => fs.promises.readFile(path.join(__dirname, 'none')))
  app.get('/node-resolved', (_req, res) => fs.promises.stat(__dirname).then(() => res.send('resolved')))
  app.get('/string', (_req, _res, next) => next('a string'))
  app.get('/twice', (_req, res) => {
    res.send('once')
    try {
      res.json({})
    } catch (err) {
      lines.push('twice ' + err.code)
    }
  })
  app.post('/body', (req, res) => {
    const plain = Object.getPrototypeOf(Object(req.body)) === Object.prototype
    res.json({ body: req.body, plain, buffer: Buffer.isBuffer(req.body) })
  })
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json([err.name, err instanceof Error, err.code === 'ENOENT', err.type])
  })
  return app
}

/** Listens as an app does, and adds what `list` gets to the lines. */
async function ask(app, list) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  lines.push(...(await require('./request.cjs')(server.address().port, list)))
  await new Promise((resolve) => server.close(resolve))
}

const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const TEXT = { 'content-type': 'text/plain; charset=latin1' }
const BYTES = { 'content-type': 'application/octet-stream' }

const MOST = [
  'GET /text',
  'GET /cookie',
  'GET /file',
  'GET /static/request.cjs',
  'GET /thrown',
  'GET /rejected',
  'GET /string',
  ['POST /body', { a: [1] }],
  ['POST /body', '{"a"']
]

beforeEach(() => {
  jest.resetModules()
})

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  for (const name of ['express', 'fs', 'http']) jest.dontMock(name)
})

afterAll(() => {
  fs.writeFileSync(path.join(__dirname, 'jest-app.json'), JSON.stringify(lines))
})

test('answers', () =>
  ask(createApp(), [
    ...MOST,
    'GET /buffer',
    'GET /bytes',
    'GET /json',
    'GET /no-file',
    'GET /stream',
    'GET /number12',
    'GET /path/1/2?a[b]=1&a[c]=2',
    'GET /node-rejected',
    'GET /node-resolved',
    'GET /twice',
    'GET /static/none',
    'GET /none',
    ['GET /file', undefined, { range: 'bytes=0-4' }],
    ['POST /body', 'a=1&b=2', FORM],
    ['POST /body', 'té', TEXT],
    ['POST /body', 'raw', BYTES]
  ]))

test('timers faked before Express loads', () => {
  jest.useFakeTimers({ now: 1e12 })
  return ask(createApp(), MOST)
})

test('timers faked after Express loads', () => {
  const app = createApp()
  jest.useFakeTimers({ now: 1e12 })
  return ask(app, MOST)
})

test('spies', async () => {
  const app = createApp()
  const express = require('express')
  const spies = [
    jest.spyOn(http, 'createServer'),
    jest.spyOn(fs, 'stat'),
    jest.spyOn(fs, 'createReadStream'),
    jest.spyOn(express.response, 'json'),
    jest.spyOn(express.response, 'send'),
    jest.spyOn(http.ServerResponse.prototype, 'setHeader')
  ]
  await ask(app, ['GET /file', 'GET /json', 'GET /static/request.cjs'])
  lines.push('calls ' + spies.map((spy) => spy.mock.calls.length).join())
})

test('fs mocked', () => {
  const createReadStream = () => Readable.from(['x'.repeat(fs.statSync(path.join(__dirname, 'request.cjs')).size)])
  jest.doMock('fs', () => ({ ...jest.requireActual('fs'), createReadStream }))
  return ask(createApp(), ['GET /file', 'GET /static/request.cjs'])
})

test('http mocked', () => {
  const server = { listen: jest.fn(() => 'listening'), on: jest.fn(), once: jest.fn() }
  const createServer = jest.fn(() => server)
  jest.doMock('http', () => ({ ...jest.requireActual('http'), createServer }))
  lines.push('mocked ' + createApp().listen(3000) + ' ' + createServer.mock.calls.length)
})

test('Express mocked', () => {
  jest.doMock('express')
  const express = require('express')
  const names = (object) =>
    Object.keys(object)
      .sort()
      .map((name) => name + ' ' + (jest.isMockFunction(object[name]) ? 'mock' : typeof object[name]))
      .join()
  lines.push(names(express), names(express.request), names(express.response))
})
