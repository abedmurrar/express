// Not from upstream. A client can write any version that Node's parser takes in its
// request line, also `GET / HTTP/2.0` to an HTTP/1 server, where `httpVersionMajor` is
// 2 then. It gets the answers of HTTP/1.1, as on Express 5.3.0: only a request that has
// a stream is one of HTTP/2.

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import net from 'node:net'
import path from 'node:path'
import express from '../..'

const FIXTURES = path.join(__dirname, '..', 'fixtures')
const JSON_BODY = 'Content-Type: application/json\r\nContent-Length: 7\r\n\r\n{"a":1}'
const HALF_A_BODY = 'Content-Length: 6\r\n\r\nabc'

/** Sends `text` as it is, and `later` when the server has it, and returns all that comes back. */
function exchange(port: number, text: string, later = '') {
  return new Promise<string>((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(text)
      if (later) setTimeout(() => socket.write(later), 20)
    })
    let answer = ''
    socket.on('data', (chunk) => {
      answer += chunk
    })
    socket.on('error', reject).on('close', () => resolve(answer.replace(/^Date: .*\r\n/gm, '')))
  })
}

function createApp() {
  const app = express().set('env', 'test')
  app.get('/text', (_req, res) => void res.send('text'))
  app.get('/host', (req, res) => void res.json([req.host, req.get('Host'), req.protocol]))
  app.post('/json', express.json(), (req, res) => void res.json(req.body))
  app.get('/connection-headers', (_req, res) => void res.set('Keep-Alive', 'timeout=9').send('text'))
  app.get('/part', (_req, res, next) => {
    res.write('part')
    next(new Error('after a part'))
  })
  app.all('/thrown', () => {
    throw Object.assign(new Error('refused'), { status: 403, headers: { 'X-Reason': 'none' } })
  })
  app.use('/files', express.static(FIXTURES))
  const inner = express()
  inner.get('/text', (_req, res) => void res.send('inner'))
  app.use('/inner', inner)
  return app
}

describe('a request line that claims HTTP/2 (fork)', function () {
  const servers = {
    'app.listen()': () => createApp().listen(0, '127.0.0.1'),
    'http.createServer(app)': () => http.createServer(createApp()).listen(0, '127.0.0.1'),
    'a function that calls the app': () => {
      const app = createApp()
      return http.createServer((req, res) => void app(req, res)).listen(0, '127.0.0.1')
    }
  }
  for (const [name, listen] of Object.entries(servers)) {
    describe(name, function () {
      let server: http.Server
      before(function (done) {
        server = listen()
        server.once('listening', done)
      })
      after(function (done) {
        server.close(done)
      })

      for (const [line, rest = '\r\n', later] of [
        ['GET /text'],
        ['HEAD /text'],
        ['GET /host'],
        ['OPTIONS /text'],
        ['GET /connection-headers'],
        ['GET /inner/text'],
        ['GET /files/name.txt'],
        ['GET /files/none'],
        ['GET /none'],
        ['HEAD /none'],
        ['GET /inner/none'],
        ['GET /thrown'],
        ['GET /part'],
        ['POST /json', JSON_BODY],
        ['POST /none', JSON_BODY],
        // the final handler waits for the rest of the body: 6.0.0-rc.10 ended the process
        ['POST /none', HALF_A_BODY, 'def'],
        ['POST /thrown', HALF_A_BODY, 'def']
      ]) {
        it(later ? line + ', the body in two parts' : line, async function () {
          const { port } = server.address() as AddressInfo
          const ask = (version: string) =>
            exchange(port, `${line} HTTP/${version}\r\nHost: a.test\r\nConnection: close\r\n${rest}`, later)
          const answer = await ask('2.0')
          assert.strictEqual(answer, await ask('1.1'))
          if (line !== 'GET /part') assert.match(answer, /^HTTP\/1\.1 \d{3} /)
        })
      }
    })
  }
})
