// pipe-block.cjs: does a large answer over a Windows named pipe block the process? Each case in a
// process of its own, stopped after 15 s. Client and server in one process ("same") or in two ("two").
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const [, , what, where, size, role, address] = process.argv
const SIZES = [1e4, 1e5, 1e6]
function handler(file) {
  if (what === 'net') return null
  if (what === 'node-stream') return (req, res) => fs.createReadStream(file).pipe(res)
  if (what === 'node-end') return (req, res) => res.end(Buffer.alloc(Number(size), 120))
  const express = require(path.resolve('node_modules', what.startsWith('5.3.0') ? 'express-baseline' : 'express'))
  const app = express()
  if (what.endsWith('send')) app.get('/big', (req, res) => res.send(Buffer.alloc(Number(size), 120)))
  else app.use(express.static(path.dirname(file)))
  return app
}
function main() {
  const http = require('node:http'), net = require('node:net')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-')), file = path.join(dir, 'big'); fs.writeFileSync(file, 'x'.repeat(Number(size)))
  const at = address || (process.platform === 'win32' ? `\\\\.\\pipe\\pb-${process.pid}` : path.join(dir, 's'))
  const client = (ready) => {
    let got = 0; const t = performance.now(), c = net.connect(at, () => c.write('GET /big HTTP/1.1\r\nHost: h\r\nConnection: close\r\n\r\n'))
    c.on('data', (d) => (got += d.length)).on('error', (e) => console.log('client', e.code)).on('close', () => { console.log(`OK ${got} bytes in ${(performance.now() - t).toFixed(0)} ms`); process.exit() })
  }
  if (role === 'client') return client()
  const h = handler(file), server = h ? http.createServer(h) : net.createServer((s) => { s.on('error', () => {}); s.once('data', () => s.end(Buffer.alloc(Number(size), 120))) })
  // the longest time the server's process stood still
  let last = performance.now(), most = 0; setInterval(() => { const n = performance.now(); most = Math.max(most, n - last); last = n }, 5)
  server.listen(at, () => {
    if (where === 'same') return client()
    // a client in another process that first reads nothing for a second
    const c = spawn(process.execPath, ['-e', `const c=require('net').connect(${JSON.stringify(at)},()=>{c.write('GET /big HTTP/1.1\\r\\nHost: h\\r\\nConnection: close\\r\\n\\r\\n');c.pause();Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1000);c.resume()});let g=0;c.on('data',d=>g+=d.length).on('close',()=>console.log('OK '+g+' bytes')).on('error',e=>console.log(e.code))`], { stdio: 'inherit' })
    c.on('exit', () => { console.log(`the server stood still for ${most.toFixed(0)} ms at most`); process.exit() })
  })
}
if (what) main()
else (async () => {
  console.log(process.version, 'libuv', process.versions.uv, process.platform)
  for (const where of ['same', 'two']) for (const w of ['net', 'node-end', 'node-stream', '5.3.0 static', '5.3.0 send', 'fork static', 'fork send']) for (const s of SIZES) {
    const out = await new Promise((ok) => { let o = ''; const c = spawn(process.execPath, [__filename, w, where, String(s)], { stdio: ['ignore', 'pipe', 'pipe'] }); c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); const t = setTimeout(() => { o += 'BLOCKED for 15 s'; c.kill() }, 15000); c.on('exit', () => { clearTimeout(t); ok(o) }) })
    console.log(where.padEnd(5), w.padEnd(13), String(s).padEnd(8), out.trim().replace(/\s*\n\s*/g, '; ').slice(0, 200))
  }
})()
