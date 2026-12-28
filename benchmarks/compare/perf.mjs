// Throwaway: node perf.mjs name=dir: Linux perf on Express and Fastify, µs per request by function, side by side.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const PORT = 39181; const perf = '/usr/bin/perf'
const dir = process.argv[2].split('=')[1]
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const load = (s, d) => { const c = CHECKS[s]; return autocannon({ url: `http://127.0.0.1:${PORT}${c.path}`, method: c.method, ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}), connections: 50, duration: d, workers: 2 }) }
const runs = [['hello', 'express'], ['hello', 'fastify'], ['params', 'express'], ['mw10', 'express'], ['routes100', 'express'], ['routes100', 'fastify'], ['json', 'express'], ['json', 'fastify'], ['post-json', 'express'], ['post-json', 'fastify']]
const all = []; const cols = []
for (const [s, f] of runs) {
  const p = await new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, '--perf-basic-prof', path.join(here, 'child.ts'), f, s, String(PORT), ...(f === 'express' ? [dir] : [])], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); q.once('message', () => res(q)); q.once('exit', rej) })
  await load(s, 4); const out = `/tmp/perf-${s}-${f}.data`
  const rec = spawn('sudo', [perf, 'record', '-e', 'cpu-clock', '-F', '4999', '-p', String(p.pid), '-o', out, '--', 'sleep', '15'], { stdio: 'ignore' }); const l = await load(s, 17); await new Promise((r) => (rec.exitCode === null ? rec.once('exit', r) : r()))
  const us = 1e6 / l.requests.average
  const txt = execFileSync('sudo', [perf, 'report', '-i', out, '--stdio', '--no-children', '--percent-limit', '0.02', '--sort', 'symbol'], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
  const m = new Map(); for (const line of txt.split('\n')) { const x = /^\s*([\d.]+)%\s+\[(.)\]\s+(.*?)\s*$/.exec(line); if (!x) continue
    let k = x[3].replace(/0x[0-9a-f]+/g, 'addr').replace(/\s+/g, ' ').replace(/[- ]+$/, '').replace(/^JS:[*~^+']*/, 'JS:').replace(/file:\/\/\S*\/|\/home\/runner\/\S*\/(?=lib\/|node_modules\/)/g, '')
    if (x[2] === 'k') k = '(kernel)'; else if (/^v8::internal::(Scav|Young|Mark|Sweep|Heap|Concurrent|Evac)|Scaveng|MarkCompact/.test(k)) k = '(V8 garbage collection)'
    m.set(k, (m.get(k) ?? 0) + Number(x[1]) / 100 * us) }
  all.push(m); cols.push(`${s} ${f}`); console.log(s, f, us.toFixed(2), 'µs per request'); await new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
}
const v = (k) => all.map((m) => m.get(k) ?? 0); const keys = [...new Set(all.flatMap((m) => [...m.keys()]))]
const weight = (k) => { const x = v(k); return Math.max(x[0] - x[1], x[2] - x[1], x[3] - x[1], x[4] - x[5], x[6] - x[7], x[8] - x[9]) }
const row = (k) => `| ${v(k).map((n) => n.toFixed(2)).join(' | ')} | ${k.slice(0, 120)} |`
const sorted = keys.sort((a, b) => weight(b) - weight(a))
const js = (m) => [...m].filter(([k]) => k.startsWith('JS:') && !k.includes('node:')).reduce((n, [, x]) => n + x, 0); const nodeJs = (m) => [...m].filter(([k]) => k.startsWith('JS:') && k.includes('node:')).reduce((n, [, x]) => n + x, 0); const builtins = (m) => [...m].filter(([k]) => k.startsWith('Builtins_') || k.startsWith('RegExp')).reduce((n, [, x]) => n + x, 0)
const lines = [`${os.cpus()[0].model}, Node ${process.version}`, '', `| ${cols.join(' | ')} | function |`, `|${'---|'.repeat(cols.length + 1)}`, ...[['framework JS', js], ['Node JS', nodeJs], ['V8 builtins', builtins]].map(([n, f]) => `| ${all.map((m) => f(m).toFixed(2)).join(' | ')} | **${n}** |`), ...sorted.slice(0, 75).map(row), `|${' |'.repeat(cols.length)} ... |`, ...sorted.slice(-12).map(row)]
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
