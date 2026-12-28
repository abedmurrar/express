// Throwaway: node perf.mjs name=dir ...: Linux perf on the server in the params scenario, by symbol, V8's C++ included.
import { execFileSync, spawn, execSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const PORT = 39181; const s = 'params'
const perf = execSync("sudo find /usr -name perf -type f -perm -u+x | grep -v completion | sort | tail -1").toString().trim(); if (!perf) throw new Error('no perf'); console.log('perf:', perf)
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const load = (d) => autocannon({ url: `http://127.0.0.1:${PORT}${CHECKS[s].path}`, connections: 50, duration: d, workers: 2 })
const all = {}
for (const [name, dir] of process.argv.slice(2).map((a) => a.split('='))) {
  const p = await new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, '--perf-basic-prof', path.join(here, 'child.ts'), 'express', s, String(PORT), dir], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); q.once('message', () => res(q)); q.once('exit', rej) })
  await load(3); const out = `/tmp/perf-${name.replaceAll('/', '_')}.data`
  const rec = spawn('sudo', [perf, 'record', '-e', 'cpu-clock', '-F', '4999', '-p', String(p.pid), '-o', out, '--', 'sleep', '8'], { stdio: 'inherit' }); const l = await load(10); await new Promise((r) => (rec.exitCode === null ? rec.once('exit', r) : r()))
  const us = 1e6 / l.requests.average
  const txt = execFileSync('sudo', [perf, 'report', '-i', out, '--stdio', '--no-children', '--percent-limit', '0.02', '--sort', 'symbol'], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
  const m = new Map(); for (const line of txt.split('\n')) { const x = /^\s*([\d.]+)%\s+\[(.)\]\s+(.*?)\s*$/.exec(line); if (x) { const k = `${x[2]} ${x[3].replace(/^JS:[*~^+']*/, 'JS:').replace(/file:\/\/\S*\/|\/home\/runner\/\S*\/(?=lib\/)/g, '')}`; m.set(k, (m.get(k) ?? 0) + Number(x[1]) / 100 * us) } }
  all[name] = m; console.log(name, us.toFixed(2), 'µs per request', m.size, 'symbols'); await new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
}
const [a, b] = Object.keys(all); const rows = [...new Set([...all[a].keys(), ...all[b].keys()])].filter((k) => !k.startsWith('k ')).map((k) => [k, all[a].get(k) ?? 0, all[b].get(k) ?? 0]).sort((x, y) => (y[1] - y[2]) - (x[1] - x[2]))
const lines = [`| µs more in ${a} | ${a} | ${b} | symbol |`, '|---|---|---|---|', ...rows.slice(0, 45).map(([k, x, y]) => `| ${(x - y).toFixed(2)} | ${x.toFixed(2)} | ${y.toFixed(2)} | ${k.slice(0, 150)} |`), '| | | | ... |', ...rows.slice(-12).map(([k, x, y]) => `| ${(x - y).toFixed(2)} | ${x.toFixed(2)} | ${y.toFixed(2)} | ${k.slice(0, 150)} |`)]
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
