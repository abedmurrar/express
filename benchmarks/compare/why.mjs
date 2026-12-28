// Throwaway: why the comparison benchmark shows a wider gap than ladder.mjs.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
const here = path.dirname(fileURLToPath(import.meta.url)); const repo = path.resolve(here, '../..'); const one = process.argv[3]
const PORT = 39181; const DEF = 'app: get(res.send), defaults'
const ladder = (step, dir = repo) => [path.join(here, 'ladder-server.mjs'), step, String(PORT), dir]
const child = (fw, dir) => ['--max-old-space-size=256', path.join(here, 'child.ts'), fw, 'hello', String(PORT), ...(dir ? [dir] : [])]
const ALL = 'express-original,fastify,koa,@koa/router,@koa/bodyparser,hono,@hono/node-server,polka'
const STEPS = {
  'benchmark server, express master': [child('express', repo)], 'benchmark server, express one write': [child('express', one)], 'benchmark server, fastify': [child('fastify')],
  'small server, express master': [ladder(DEF)], 'small server, express one write': [ladder(DEF, one)], 'small server, fastify': [ladder('fastify')],
  'small, express master, 256 MB cap': [['--max-old-space-size=256', ...ladder(DEF)]],
  'small, express master, all frameworks loaded': [ladder(DEF), ALL], 'small, fastify, all frameworks loaded': [ladder('fastify'), ALL],
  'small, express master, express 5.3.0 loaded': [ladder(DEF), 'express-original'], 'small, express master, hono loaded': [ladder(DEF), 'hono,@hono/node-server'], 'small, express master, koa and polka loaded': [ladder(DEF), 'koa,@koa/router,@koa/bodyparser,polka'], 'small, express master, fastify loaded': [ladder(DEF), 'fastify']
}
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const start = ([args, preload = '']) => new Promise((resolve, reject) => {
  const p = spawn('taskset', ['-c', '0,1', process.execPath, ...args], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: { ...process.env, PRELOAD: preload } })
  p.once('message', () => resolve(p)); p.once('exit', (c) => reject(new Error(args.join(' ') + ' exited ' + c)))
})
const cpu = (p) => { const f = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) * 10000 }
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
const load = (s) => autocannon({ url: `http://127.0.0.1:${PORT}/`, connections: 50, duration: s, workers: 2 })
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]
const names = Object.keys(STEPS).filter((n) => !process.env.ONLY || n.includes(process.env.ONLY)); const out = new Map(names.map((s) => [s, []])); const rounds = Number(process.argv[2] ?? 5)
for (let r = 0; r < rounds; r++) for (let i = 0; i < names.length; i++) {
  const n = names[(i + r * 5) % names.length]; const p = await start(STEPS[n]); await load(2)
  const a = cpu(p); const l = await load(Number(process.env.SECONDS ?? 4)); const b = cpu(p); await stop(p)
  out.get(n).push({ cpu: (b - a) / l.requests.total, rps: l.requests.average }); console.error(r, n, Math.round(l.requests.average))
}
const lines = [`${os.cpus()[0].model}, siblings of CPU 0: ${readFileSync('/sys/devices/system/cpu/cpu0/topology/thread_siblings_list', 'utf8').trim()}, Node ${process.version}`, '', '| server | CPU µs/request | req/s | runs (req/s) |', '|---|---|---|---|']
for (const [s, x] of out) lines.push(`| ${s} | ${med(x.map((y) => y.cpu)).toFixed(2)} | ${Math.round(med(x.map((y) => y.rps)))} | ${x.map((y) => Math.round(y.rps)).join(', ')} |`)
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
