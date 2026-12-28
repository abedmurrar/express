'use strict'

// An app of Express alone, which prints what its requests got, as JSON.
// scripts/framework-apps.js runs it under Bun, under Deno, and as one file that
// esbuild made of it.

const fs = require('node:fs')
const express = require('express')
const requests = require('./request.cjs')

const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const REQUESTS = [
  'GET /text',
  'HEAD /text',
  'OPTIONS /text',
  ['GET /text', undefined, { 'if-none-match': 'W/"5-qvTGHdzF6KLavt4PO0gs2a6pQ00"' }],
  'GET /json',
  'GET /users/7',
  'GET /users/%E0%A4%A',
  'GET /query?a=1&b[c]=2&a=3',
  ['POST /body', { a: [1, 2] }],
  ['POST /body', '{"a":'],
  ['POST /body', 'a=1&b[c]=2', FORM],
  ['POST /body', 'héllo', { 'content-type': 'text/plain' }],
  ['POST /body', 'raw', { 'content-type': 'application/octet-stream' }],
  ['PUT /body', 'x'.repeat(200000), { 'content-type': 'text/plain' }],
  'GET /static/request.cjs',
  ['GET /static/request.cjs', undefined, { range: 'bytes=3-9' }],
  'GET /static/none',
  'GET /static',
  'GET /file',
  'GET /download',
  'GET /view/bob',
  'GET /api/items/3',
  'GET /sub/x',
  'GET /redirect',
  'GET /cookie',
  ['GET /format', undefined, { accept: 'application/json' }],
  'GET /stream',
  'GET /thrown',
  'GET /rejected',
  ['GET /request', undefined, { 'x-forwarded-for': '192.0.2.1', 'x-forwarded-proto': 'https' }],
  'GET /none'
]

const app = express()
app.set('trust proxy', 'loopback').set('query parser', 'extended').set('views', __dirname)
app.engine('cjs', (file, options, done) => {
  fs.readFile(file, 'utf8', (err, text) => done(err, options.name + ' ' + text?.length))
})
app.use('/static', express.static(__dirname))
app.get('/text', (_req, res) => res.send('hello'))
app.get('/json', (_req, res) => res.json({ date: new Date(5) }))
app.get('/users/:id', (req, res) => res.send(req.params.id))
app.get('/query', (req, res) => res.json(req.query))
app
  .route('/body')
  .all(express.json(), express.urlencoded({ extended: true }), express.text({ limit: '1mb' }), express.raw())
  .post((req, res) => res.send(req.body))
  .put((req, res) => res.json(req.body.length))
app.get('/file', (_req, res) => res.sendFile('request.cjs', { root: __dirname }))
app.get('/download', (_req, res) => res.download('request.cjs', 'näme.cjs', { root: __dirname }))
app.get('/view/:name', (req, res) => res.render('request.cjs', { name: req.params.name }))
app.get('/redirect', (_req, res) => res.redirect('/text'))
app.get('/cookie', (_req, res) => res.cookie('a', { b: 1 }, { expires: new Date(1e12) }).clearCookie('c').send('set'))
app.get('/format', (_req, res) => res.format({ text: () => res.send('text'), json: () => res.json({ json: true }) }))
app.get('/stream', (_req, res) => fs.createReadStream(__filename, { end: 9 }).pipe(res))
app.get('/thrown', () => {
  throw new Error('thrown')
})
app.get('/rejected', async () => {
  throw Object.assign(new Error('rejected'), { status: 418 })
})
app.get('/request', (req, res) => {
  res.json([req.ip, req.protocol, req.hostname, req.path, req.is('json'), req.accepts('html'), req.get('X-Forwarded-For')])
})

const api = express.Router()
api.param('id', (req, _res, next, id) => {
  req.item = 'item ' + id
  next()
})
api.get('/items/:id', (req, res) => res.send(req.item))
app.use('/api', api)

const sub = express()
sub.get('/x', (req, res) => res.send(req.baseUrl + ' ' + req.url))
app.use('/sub', sub)

const server = app.listen(0, '127.0.0.1', async () => {
  const lines = await requests(server.address().port, REQUESTS)
  process.stdout.write(JSON.stringify(lines) + '\n', () => process.exit())
})
