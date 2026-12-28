// Throwaway: node gc.mjs <starts> name=dir ...: garbage collections of the 404 page under a 256 MB heap, per start.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const PORT = 39181; const starts = Number(process.argv[2]); const D = Number(process.env.SECONDS ?? 4)
const given = process.argv.slice(3).map((a) => a.split('=')); const targets = [['5.3.0', undefined, []], ...given.map(([n, d]) => [n, d, []]), ...given.filter(([n]) => n === 'lab/base').map(([n, d]) => [n + ' (no memory limit)', d, ['--max-old-space-size=4096']])]
console.log('CPU:', os.cpus()[0].model, os.cpus().length, 'cores', Math.round(os.totalmem() / 2 ** 30), 'GB')
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const cpu = (p) => { const f = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) * 10000 }
const load = (s, d) => autocannon({ url: `http://127.0.0.1:${PORT}${CHECKS[s].path}`, method: 'GET', connections: 50, duration: d, workers: 2 })
const lines = [`${os.cpus()[0].model}, Node ${process.version}, ${D} s per start, heap limit 256 MB`, '', '| scenario | build | start | CPU µs | p99 ms | scavenges | their ms | MB left after one | mark-compacts | their ms | largest heap MB |', '|---|---|---|---|---|---|---|---|---|---|---|']
for (const s of (process.env.ONLY ?? 'not-found').split(',')) for (let r = 0; r < starts; r++) for (const [name, dir, flags] of targets) {
  let log = ''; const p = await new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, '--max-old-space-size=256', '--trace-gc', '--trace-deopt', '--trace-pretenuring-statistics', ...flags, path.join(here, 'child.ts'), 'express', s, String(PORT), ...(dir ? [dir] : [])], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] }); q.stdout.on('data', (d) => { log += d }); q.once('message', () => res(q)); q.once('exit', rej) })
  await load(s, 2); const early = log; log = ''; const a = cpu(p); const l = await load(s, D); const b = cpu(p); await new Promise((r2) => { p.removeAllListeners('exit'); p.once('exit', r2); p.kill() })
  const g = { s: 0, sms: 0, left: 0, m: 0, mms: 0, max: 0 }
  for (const x of log.matchAll(/: (Scavenge|Mark-Compact|Minor Mark-Compact)[^\d]*([\d.]+) \([\d.]+\) -> ([\d.]+) \([\d.]+\) MB.*?([\d.]+) \/ [\d.]+ ms/g)) { g.max = Math.max(g.max, Number(x[2])); if (x[1] === 'Mark-Compact') { g.m++; g.mms += Number(x[4]) } else { g.s++; g.sms += Number(x[4]); g.left += Number(x[3]) } }
  lines.push(`| ${s} | ${name} | ${r + 1} | ${((b - a) / l.requests.total).toFixed(1)} | ${l.latency.p99} | ${g.s} | ${g.sms.toFixed(0)} | ${(g.left / (g.s || 1)).toFixed(0)} | ${g.m} | ${g.mms.toFixed(0)} | ${g.max.toFixed(0)} |`); console.log(lines.at(-1)); const all = (early + log).split('\n'); const why = all.map((x, i) => [i, x]).filter(([, x]) => /=> *tenure|tenuring changed/.test(x)); console.log(`WHY ${name} start ${r + 1}: ${g.m} mark-compacts, ${why.length} lines`); console.log(why.slice(0, 14).map(([, x]) => 'WHY   ' + x.replace(/\[?\d+:0x[0-9a-f]+\]? */, '').slice(0, 330)).join('\n'))
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
