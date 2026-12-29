// held.cjs <seconds> name=<express dir | node>...: the test's steps on several servers in turn. How long the rest takes
// once a client that stopped reading goes on, and what the server waited for: the file, or the connection
const os = require('node:os')
const net = require('node:net')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const SIZE = 32 * 1024 * 1024
let big
let files_made = 0
function newFile() {
  big = path.join(os.tmpdir(), `held-${process.pid}-${files_made++}.bin`)
  const fd = fs.openSync(big, 'w')
  if (process.env.FULL) fs.writeSync(fd, Buffer.alloc(SIZE, 'x'))
  fs.ftruncateSync(fd, SIZE)
  fs.writeSync(fd, 'START', 0)
  fs.writeSync(fd, 'END', SIZE - 3)
  fs.closeSync(fd)
}
newFile()
const chunk = Buffer.alloc(65536)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let current
// from memory, no file: what Node and Windows do on their own
function memory(_req, res) {
  current = res
  let left = SIZE
  const more = () => {
    while (left > 0) {
      left -= chunk.length
      if (!res.write(chunk)) return void res.once('drain', more)
    }
    res.end()
  }
  res.writeHead(200, { 'Content-Length': SIZE })
  more()
}
function files(dir) {
  const express = require(path.resolve(dir))
  const app = express()
  app.use((_q, s, n) => {
    current = s
    n()
  })
  app.get('/', (_q, s) => s.sendFile(big))
  return app
}
const stats = {}
async function round(name, port) {
  const c = net.connect(port, '127.0.0.1')
  let got = 0
  let first
  const paused = new Promise((r) => (first = r))
  c.once('data', () => {
    c.pause()
    first()
  })
  c.on('data', (d) => (got += d.length)).on('error', () => {})
  const closed = new Promise((r) => c.on('close', r))
  c.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')
  await paused
  const res = current
  let last = -1
  let steady = 0
  while (!((res.writableNeedDrain || res.writableFinished) && steady >= 10)) {
    const taken = res.socket ? res.socket.bytesWritten : 0
    steady = taken === last ? steady + 1 : 0
    last = taken
    await sleep(2)
  }
  // from here on, time spent waiting for 'drain' (the connection) and between a drain and the next write (the file)
  let since = performance.now()
  let connection = 0
  let file = 0
  const write = res.write
  res.write = function (...a) {
    const now = performance.now()
    file += now - since
    since = now
    return Reflect.apply(write, this, a)
  }
  res.prependListener('drain', () => {
    const now = performance.now()
    connection += now - since
    since = now
  })
  const t0 = performance.now()
  c.resume()
  await closed
  const ms = performance.now() - t0
  const s = (stats[name] ??= { n: 0, times: [], slow: [] })
  s.n++
  s.times.push(ms)
  if (ms > 1500 || got < SIZE)
    s.slow.push(`${Math.round(ms)} ms (connection ${Math.round(connection)}, file ${Math.round(file)}, got ${got})`)
}
async function main() {
  const servers = []
  for (const a of process.argv.slice(3)) {
    const [name, dir] = a.split('=')
    const server = http.createServer(dir === 'node' ? memory : files(dir))
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    servers.push([name, server.address().port])
  }
  const end = Date.now() + Number(process.argv[2]) * 1000
  while (Date.now() < end)
    for (const [name, port] of servers) {
      if (process.env.FRESH) {
        fs.rmSync(big, { force: true })
        newFile()
      }
      await round(name, port)
    }
  for (const [name, s] of Object.entries(stats)) {
    s.times.sort((a, b) => a - b)
    console.log(`HELD ${process.env.FRESH ? 'new file' : 'same file'}${process.env.FULL ? ' written whole' : ''} ${name}: ${s.n} rounds, middle ${Math.round(s.times[s.n >> 1])} ms, most ${Math.round(s.times.at(-1))} ms, over 1.5 s: ${s.slow.length} | ${s.slow.slice(0, 6).join('; ')}`)
  }
  fs.rmSync(big, { force: true })
  process.exit()
}
main()
