// pipe-close.cjs [express dir]: how long an HTTP/2 server and its client take to close, over a pipe (or a Unix
// socket) and over TCP, when the client calls close() or destroy(). With plain node:http2, and with an Express app.
const http2 = require('node:http2')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const LIMIT = 5000
let served = 0
const pipe = () =>
  process.platform === 'win32' ? `\\\\.\\pipe\\pipe-close-${process.pid}-${served++}` : path.join(os.tmpdir(), `pipe-close-${process.pid}-${served++}`)

async function once(where, how, makeServer) {
  const server = makeServer()
  const sessions = []
  const seen = []
  server.on('session', (s) => {
    sessions.push(s)
    for (const name of ['close', 'goaway']) s.on(name, () => seen.push(`server session ${name}`))
    s.socket.on?.('end', () => seen.push('server socket end'))
  })
  await new Promise((resolve) => server.listen(where === 'tcp' ? 0 : pipe(), '127.0.0.1', resolve))
  const address = server.address()
  const client = http2.connect('http://localhost', {
    createConnection: () => (where === 'tcp' ? net.connect(address.port, '127.0.0.1') : net.connect(address))
  })
  client.on('close', () => seen.push('client session close'))
  await new Promise((resolve, reject) => {
    const stream = client.request({ ':path': '/' })
    stream.on('error', reject).on('end', resolve).resume()
  })
  const start = performance.now()
  client[how]()
  const closed = new Promise((resolve) => server.close(() => resolve(true)))
  const limit = new Promise((resolve) => setTimeout(resolve, LIMIT, false))
  const ok = await Promise.race([closed, limit])
  const took = ok ? `${(performance.now() - start).toFixed(0)} ms` : `NOT after ${LIMIT} ms`
  console.log(`  ${where} ${how}(): server closed ${took}; ${seen.join(', ')}`)
  for (const s of sessions) s.destroy()
  client.destroy()
}

async function main() {
  console.log(process.platform, process.version)
  const plain = () => http2.createServer((_req, res) => void res.end('hi'))
  const kinds = [['node:http2', plain]]
  if (process.argv[2]) {
    const express = require(path.resolve(process.argv[2]))
    kinds.push([
      'express',
      () => {
        const app = express()
        app.get('/', (_req, res) => void res.send('hi'))
        return http2.createServer(app.serverOptions(), app)
      }
    ])
  }
  for (const [name, makeServer] of kinds) {
    console.log(name)
    for (const where of ['tcp', 'pipe'])
      for (const how of ['close', 'destroy']) for (let i = 0; i < 2; i++) await once(where, how, makeServer)
  }
  process.exit()
}
main()
