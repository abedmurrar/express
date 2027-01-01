// pipe-spin.cjs: 200 answers of 1 MB over a pipe, client and server in one process, while it
// goes round the event loop: "none" waits for events, "turns" uses setImmediate, "asks" also
// calls process.getActiveResourcesInfo() in each turn, "bytes" reads the client's bytesRead
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const [, , what, spin, marks, size = '1000000'] = process.argv, N = 200, SIZE = Number(size)
async function main() {
  const http = require('node:http'), net = require('node:net')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-')), file = path.join(dir, 'big'); fs.writeFileSync(file, 'x'.repeat(SIZE))
  const fd = fs.openSync(marks, 'a'), mark = (s) => fs.writeSync(fd, s + '\n')
  let h
  if (what === 'node-end') h = (req, res) => res.end(Buffer.alloc(SIZE, 120))
  else if (what === 'node-stream') h = (req, res) => fs.createReadStream(file).pipe(res)
  else if (what === 'node-length') h = (req, res) => { res.setHeader('Content-Length', SIZE); fs.createReadStream(file).pipe(res) }
  else if (what === 'node-stat') h = (req, res) => fs.stat(file, () => { res.setHeader('Content-Length', SIZE); fs.createReadStream(file).pipe(res) })
  else if (what === 'node-flush') h = (req, res) => { res.setHeader('Content-Length', SIZE); res.flushHeaders(); fs.createReadStream(file).pipe(res) }
  else if (what !== 'net') { const express = require(path.resolve('node_modules', what === '5.3.0' ? 'express-baseline' : 'express')); h = express().use(express.static(dir)) }
  for (let i = 0; i < N; i++) {
    const at = process.platform === 'win32' ? `\\\\.\\pipe\\ps-${process.pid}-${i}` : path.join(dir, `${i}`)
    const server = h ? http.createServer(h) : net.createServer((s) => { s.on('error', () => {}); s.once('data', () => s.write(Buffer.alloc(SIZE, 120))) })
    await new Promise((r) => server.listen(at, r))
    const client = new net.Socket(); client.on('error', () => {}).resume()
    mark(`${i} connect`); client.connect(at, () => client.write('GET /big HTTP/1.1\r\nHost: h\r\n\r\n'))
    if (spin === 'none') await new Promise((r) => client.on('data', () => client.bytesRead >= SIZE && r()))
    else for (let n = 0; client._readableState && client.bytesRead < SIZE; n++) {
      if (spin === 'asks') process.getActiveResourcesInfo()
      if (n % 1000 === 0) mark(`${i} turn ${n}, ${client.bytesRead} bytes`)
      await new Promise(setImmediate)
    }
    mark(`${i} read`); client.destroy(); await new Promise((r) => server.close(r)); mark(`${i} closed`)
  }
  process.exit()
}
if (what) main()
else (async () => {
  console.log(process.version, 'libuv', process.versions.uv, process.platform)
  const cases = [['node-stream', 'turns', 1e6]]
  for (const w of ['node-length', 'node-stat', 'node-flush']) for (const s of ['none', 'turns']) cases.push([w, s, 1e6])
  for (const n of [1e4, 6e4, 1e5, 2e5, 4e5]) cases.push(['5.3.0', 'turns', n])
  for (const [w, s, n] of cases) {
    const file = path.join(os.tmpdir(), `ps-marks-${w}-${s}-${n}-${process.pid}`)
    const t = performance.now()
    const out = await new Promise((ok) => { let o = ''; const c = spawn(process.execPath, [__filename, w, s, file, String(n)], { stdio: ['ignore', 'pipe', 'pipe'] }); c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); const k = setTimeout(() => { o += 'STUCK'; c.kill() }, 20000); c.on('exit', (code) => { clearTimeout(k); ok(`${o} exit ${code}`) }) })
    const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n')
    console.log('spin', w.padEnd(12), s.padEnd(6), String(n).padEnd(8), `${((performance.now() - t) / 1000).toFixed(1)} s`, out.trim().replace(/\s*\n\s*/g, '; ').slice(0, 250), '| last:', lines.slice(-2).join(', '))
  }
})()
