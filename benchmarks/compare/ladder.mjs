// Throwaway: CPU time per request for each thing Express adds to node:http.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
const here = path.dirname(fileURLToPath(import.meta.url)); const repo = path.resolve(here, '../..')
const PORT = 39181
const STEPS = ['node: 1 header, string', 'node: 4 headers, string', 'node: 4 headers, Buffer', 'node: 4 headers, sha1, Buffer', 'node: 4 headers, sha1, latin1 string', 'classes: node: 4 headers, sha1, Buffer', 'app: use(res.end), no x-powered-by', 'app: get(res.end), no x-powered-by', 'app: get(res.send), no etag, no x-powered-by', 'app: get(res.send), no x-powered-by', 'app: get(res.send), defaults', 'fastify']
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const start = (step, extra = []) => new Promise((resolve, reject) => {
  const p = spawn('taskset', ['-c', '0,1', process.execPath, ...extra, path.join(here, 'ladder-server.mjs'), step, String(PORT), repo], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
  p.once('message', () => resolve(p)); p.once('exit', (c) => reject(new Error(step + ' exited ' + c)))
})
const ask = (p) => new Promise((r) => { p.once('message', r); p.send('cpu') })
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.send('exit') })
const load = (s) => autocannon({ url: `http://127.0.0.1:${PORT}/`, connections: 50, duration: s, workers: 2 })
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]
const out = new Map(STEPS.map((s) => [s, []]))
const rounds = Number(process.argv[2] ?? 5)
for (let r = 0; r < rounds; r++) for (let i = 0; i < STEPS.length; i++) {
  const step = STEPS[(i + r * 5) % STEPS.length]
  const p = await start(step); await load(2)
  const a = await ask(p); const l = await load(4); const b = await ask(p); await stop(p)
  const cpu = (b.user + b.system - a.user - a.system) / l.requests.total
  out.get(step).push({ cpu, user: (b.user - a.user) / l.requests.total, rps: l.requests.average })
  console.error(r, step, cpu.toFixed(2), Math.round(l.requests.average))
}
const lines = ['| step | CPU µs/request | of it user | req/s | runs (µs) |', '|---|---|---|---|---|']
for (const [s, x] of out) lines.push(`| ${s} | ${med(x.map((y) => y.cpu)).toFixed(2)} | ${med(x.map((y) => y.user)).toFixed(2)} | ${Math.round(med(x.map((y) => y.rps)))} | ${x.map((y) => y.cpu.toFixed(2)).join(', ')} |`)
// self time by function, over HTTP
for (const step of ['app: get(res.send), defaults', 'fastify', 'node: 1 header, string']) {
  const dir = path.join(repo, 'benchmarks/results/prof-' + step.replace(/\W+/g, '-')); mkdirSync(dir, { recursive: true })
  const p = await start(step, ['--cpu-prof', '--cpu-prof-dir=' + dir, '--cpu-prof-interval=200']); await load(2); const l = await load(6); await stop(p)
  const prof = JSON.parse(readFileSync(path.join(dir, readdirSync(dir).find((f) => f.endsWith('.cpuprofile'))), 'utf8'))
  const self = new Map(); let total = 0
  for (const n of prof.nodes) { const h = n.hitCount ?? 0; const f = n.callFrame; if (f.functionName === '(idle)' || f.functionName === '(program)' && false) continue; total += h; const k = (f.functionName || 'anon:' + (f.lineNumber + 1)) + ' ' + f.url.replace(/^.*\/(lib|node_modules)\//, '$1/'); self.set(k, (self.get(k) ?? 0) + h) }
  lines.push('', `### ${step}: ${Math.round(l.requests.average)} req/s while profiled`, '', '| share | µs | function |', '|---|---|---|')
  const us = 1e6 / l.requests.average
  for (const [k, h] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 45)) lines.push(`| ${(h / total * 100).toFixed(1)}% | ${(h / total * us).toFixed(2)} | \`${k}\` |`)
}
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
