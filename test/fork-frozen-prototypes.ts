// Not from upstream. As protection against prototype pollution, an app can freeze
// `Object.prototype` before it loads anything. Then an object can't be given a
// `toString` or a `constructor` by assignment, which throws in strict mode. The
// fork is in strict mode everywhere, and some of the packages that it took in weren't.

import assert from 'node:assert'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const app = `
  Object.freeze(Object.prototype)
  const http = require('node:http')
  const express = require(process.argv[1])
  const app = express()
  app.set('env', 'test')
  app.set('query parser', 'extended')
  app.set('trust proxy', ['10.0.0.0/8', 'fc00::/7', 'loopback'])
  app.use(express.json(), express.urlencoded({ extended: true }))
  app.use('/users/:id', express.Router({ mergeParams: true }).all('/:name', (req, res) => {
    res.cookie('toString', '1').json({ params: req.params, query: req.query, body: req.body, ip: req.ip, ips: req.ips })
  }))

  const requests = [
    ['GET', '/users/1/2?a[b]=1&a[c]=2', { 'x-forwarded-for': '1.2.3.4, 10.1.1.1, fc00::1' }],
    ['GET', '/users/1/2?a[toString]=1', {}],
    ['POST', '/users/1/2', { 'content-type': 'application/json' }, '{"constructor":1}'],
    ['POST', '/users/1/2', { 'content-type': 'application/x-www-form-urlencoded' }, 'valueOf=1&b=2'],
    ['GET', '/none', {}]
  ]
  const server = http.createServer(app).listen(0, '127.0.0.1', async () => {
    for (const [method, path, headers, body] of requests) {
      await new Promise((resolve) => {
        // the server's address: Windows can take long to look up "localhost", the default
        http.request({ host: '127.0.0.1', port: server.address().port, method, path, headers }, async (res) => {
          console.log(path, body, res.statusCode, res.headers['set-cookie'], (await res.toArray()).join(''))
          resolve()
        }).end(body)
      })
    }
    server.close()
  })
`

it('an app that froze Object.prototype first answers as on Express 5.3.0', function () {
  const [theirs, ours] = ['express-baseline', path.join(__dirname, '..')].map(function (copy) {
    const run = spawnSync(process.execPath, ['-e', app, require.resolve(copy)], { cwd: __dirname, encoding: 'utf8' })
    assert.strictEqual(run.status, 0, run.stderr)
    // the frames of a stack trace differ
    return run.stdout.replace(/<br>.*/g, '')
  })
  assert.strictEqual(ours, theirs)
  assert.match(ours!, /"ip":"1\.2\.3\.4","ips":\["1\.2\.3\.4","10\.1\.1\.1","fc00::1"\]/)
})
