// Throwaway: many one-off connections to a server on 127.0.0.1, by "localhost" (no host given) and by address, on a busy machine
import dns from 'node:dns'; import http from 'node:http'; import net from 'node:net'; import os from 'node:os'; import { Worker } from 'node:worker_threads'
console.log(process.version, os.platform(), os.cpus().length, 'CPUs; autoSelectFamily', net.getDefaultAutoSelectFamily(), net.getDefaultAutoSelectFamilyAttemptTimeout(), 'ms')
console.log('localhost is', JSON.stringify(await dns.promises.lookup('localhost', { all: true })))
const busy = Number(process.argv[2] ?? 0); const workers = Array.from({ length: busy }, () => new Worker('for (;;) {}', { eval: true }))
const s = http.createServer((q, r) => r.end('ok')); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port
const once = (host) => new Promise((ok) => { const t = performance.now(); const fams = []; const q = http.request({ port, agent: false, ...host }, (r) => { r.resume(); r.on('end', () => ok({ ms: performance.now() - t, fams })) }); q.on('socket', (k) => { k.on('connectionAttempt', (ip) => fams.push(ip)); k.on('connectionAttemptTimeout', (ip) => fams.push(ip + ' timed out')); k.on('connectionAttemptFailed', (ip, p, f, e) => fams.push(ip + ' ' + e.code)) }); q.on('error', (e) => ok({ ms: performance.now() - t, code: e.code, all: e.errors?.map((x) => `${x.address}: ${x.code}`), fams })); q.end() })
for (const [name, host] of [['localhost', {}], ['127.0.0.1', { host: '127.0.0.1' }]]) {
  const N = 20000; const paths = {}; const errors = []; let slowest = 0; const t = performance.now()
  for (let i = 0; i < N; i++) { const r = await once(host); const k = r.fams.join(' > '); paths[k] = (paths[k] ?? 0) + 1; slowest = Math.max(slowest, r.ms); if (r.code) errors.push(r) }
  console.log(`RESULT ${name}, ${busy} busy threads: ${errors.length} errors in ${N}, ${((performance.now() - t) / N).toFixed(2)} ms each, slowest ${slowest.toFixed(0)} ms; attempts ${JSON.stringify(paths)}`); for (const e of errors.slice(0, 5)) console.log('RESULT   ', JSON.stringify(e))
}
for (const w of workers) await w.terminate(); s.close()
