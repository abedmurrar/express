// Throwaway: node ab.mjs <rounds> name=dir ...: CPU per request of several Express builds and Fastify, alternating.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, closeSync, openSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const PORT = 39181; const rounds = Number(process.argv[2]); const D = Number(process.env.SECONDS ?? 4)
const builds = process.argv.slice(3).map((a) => a.split('=')); const COUNT = { seeds: ['--hash-seed=1', '--random-seed=1'], predictable: ['--single-threaded', '--predictable'], 'old space 512': ['--initial-old-space-size=512'], 'turbofan 3000': ['--invocation-count-for-turbofan=3000'], 'maglev 400': ['--invocation-count-for-maglev=400'], 'both tiers late': ['--invocation-count-for-turbofan=3000', '--invocation-count-for-maglev=400'] }
const ALL = [...COUNT.seeds, ...COUNT.predictable, ...COUNT['old space 512'], ...COUNT['both tiers late'], '--no-allocation-site-pretenuring']
const [[, DIR]] = builds
const targets = [...Object.entries({ default: [], ...COUNT, all: ALL }).map(([set, flags]) => [`express, ${set}`, (s) => ['express', s, String(PORT), DIR], flags]), ['fastify, default', (s) => ['fastify', s, String(PORT)], []], ['fastify, all', (s) => ['fastify', s, String(PORT)], ALL]]
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const cpu = (p) => { const f = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) * 10000 }
const load = (s, d) => { const c = CHECKS[s]; return autocannon({ url: `http://127.0.0.1:${PORT}${c.path}`, method: c.method, ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}), connections: 50, duration: d, workers: 2 }) }
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]
const lines = [`${os.cpus()[0].model}, Node ${process.version}, median of ${rounds}: CPU µs per request (requests per second)`, '', `| scenario | ${targets.map(([n]) => n).join(' | ')} |`, `|---|${targets.map(() => '---').join('|')}|`]
for (const s of (process.env.ONLY ?? 'params,hello').split(',')) {
  const got = targets.map(() => [])
  for (let r = 0; r < rounds; r++) for (let i = 0; i < targets.length; i++) {
    const t = (i + r) % targets.length
    const p = await new Promise((res, rej) => { const fd = openSync('/tmp/gc.log', 'w'); const q = spawn('taskset', ['-c', '0,1', process.execPath, '--trace-gc', ...targets[t][2], path.join(here, 'child.ts'), ...targets[t][1](s)], { stdio: ['ignore', fd, 'inherit', 'ipc'] }); closeSync(fd); q.once('message', () => res(q)); q.once('exit', rej) })
    await load(s, Math.min(D, 2)); const a = cpu(p); const l = await load(s, D); const b = cpu(p); await new Promise((r2) => { p.removeAllListeners('exit'); p.once('exit', r2); p.kill() })
    const log = readFileSync('/tmp/gc.log', 'utf8'); const ms = [...log.matchAll(/(Scavenge|Mark-Compact).*? ([\d.]+) \/ [\d.]+ ms/g)]; const kind = (k) => ms.filter((m) => m[1] === k); const sum = (x) => x.reduce((n, m) => n + Number(m[2]), 0)
    got[t].push({ sc: kind('Scavenge').length, scMs: sum(kind('Scavenge')), mc: kind('Mark-Compact').length, mcMs: sum(kind('Mark-Compact')), cpu: (b - a) / l.requests.total, rps: l.requests.average })
  }
  lines.push(`| ${s} | ${got.map((g) => `${med(g.map((x) => x.cpu)).toFixed(2)} (${Math.round(med(g.map((x) => x.rps))).toLocaleString('en-US')})`).join(' | ')} |`); for (const [i, g] of got.entries()) console.log(`GC ${s} ${targets[i][0]}: scavenges ${med(g.map((x) => x.sc))} (${med(g.map((x) => x.scMs)).toFixed(0)} ms), full ${med(g.map((x) => x.mc))} (${med(g.map((x) => x.mcMs)).toFixed(0)} ms)`); console.error(lines.at(-1), got.map((g) => g.map((x) => x.cpu.toFixed(2)).join(' ')).join(' / '))
}
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
