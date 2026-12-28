// Throwaway: node ab.mjs <rounds> name=dir ...: CPU per request of several Express builds and Fastify, alternating.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const PORT = 39181; const rounds = Number(process.argv[2]); const D = Number(process.env.SECONDS ?? 4)
const builds = process.argv.slice(3).map((a) => a.split('=')); const targets = [...builds.map(([n, d]) => [n, (s) => ['express', s, String(PORT), d]]), ['5.3.0', (s) => ['express', s, String(PORT)]], ['fastify', (s) => ['fastify', s, String(PORT)]]]
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const cpu = (p) => { const f = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) * 10000 }
const load = (s, d) => { const c = CHECKS[s]; return autocannon({ url: `http://127.0.0.1:${PORT}${c.path}`, method: c.method, ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}), connections: 50, duration: d, workers: 2 }) }
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]
const lines = [`${os.cpus()[0].model}, Node ${process.version}, median of ${rounds}: CPU µs per request (requests per second)`, '', `| scenario | ${targets.map(([n]) => n).join(' | ')} |`, `|---|${targets.map(() => '---').join('|')}|`]
for (const s of (process.env.ONLY ?? 'not-found').split(',')) {
  const got = targets.map(() => [])
  for (let r = 0; r < rounds; r++) for (let i = 0; i < targets.length; i++) {
    const t = (i + r) % targets.length
    const p = await new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, '--max-old-space-size=256', path.join(here, 'child.ts'), ...targets[t][1](s)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); q.once('message', () => res(q)); q.once('exit', rej) })
    await load(s, Math.min(D, 2)); const a = cpu(p); const l = await load(s, D); const b = cpu(p); await new Promise((r2) => { p.removeAllListeners('exit'); p.once('exit', r2); p.kill() })
    got[t].push({ cpu: (b - a) / l.requests.total, rps: l.requests.average, p99: l.latency.p99, max: l.latency.max })
  }
  lines.push(`| ${s} | ${got.map((g) => `${med(g.map((x) => x.cpu)).toFixed(2)} (${Math.round(med(g.map((x) => x.rps))).toLocaleString('en-US')})`).join(' | ')} |`); console.log(targets.map(([n], i) => `${n}: ` + got[i].map((x) => `${Math.round(x.rps)}/${x.cpu.toFixed(1)}us/p99 ${x.p99}/max ${x.max}`).join('  ')).join('\n')); console.error(lines.at(-1), got.map((g) => g.map((x) => x.cpu.toFixed(2)).join(' ')).join(' / '))
}
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
