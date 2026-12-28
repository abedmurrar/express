// Throwaway: per scenario, what Express costs more than Fastify by function, and the hot lines of Express's own.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const repo = path.resolve(here, '../..'); const one = process.argv[3]; const PORT = 39181
const args = { express: (s) => ['express', s, String(PORT), one], fastify: (s) => ['fastify', s, String(PORT)] }
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const D = Number(process.env.SECONDS ?? 12)
const load = (s, d) => { const c = CHECKS[s]; return autocannon({ url: `http://127.0.0.1:${PORT}${c.path}`, method: c.method, ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}), connections: 50, duration: d, workers: 2 }) }
const out = []
for (const s of (process.env.ONLY ?? 'params,post-json,query,hello').split(',')) {
  const all = {}; const lines = new Map()
  for (const t of ['express', 'fastify']) {
    const dir = path.join(repo, `benchmarks/results/lines-${s}-${t}`); mkdirSync(dir, { recursive: true })
    const p = await new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, '--cpu-prof', '--cpu-prof-dir=' + dir, '--cpu-prof-interval=100', '--import', path.join(here, 'exit-on-term.mjs'), path.join(here, 'child.ts'), ...args[t](s)], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); q.once('message', () => res(q)); q.once('exit', rej) })
    await load(s, Math.min(D, 2)); const l = await load(s, D); await new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
    const prof = JSON.parse(readFileSync(path.join(dir, readdirSync(dir)[0]), 'utf8')); const us = 1e6 / l.requests.average; const self = new Map(); let total = 0
    for (const n of prof.nodes) if (n.callFrame.functionName !== '(idle)') total += n.hitCount ?? 0
    for (const n of prof.nodes) { const f = n.callFrame; if (f.functionName === '(idle)' || !n.hitCount) continue
      const k = `${f.functionName || 'anon:' + (f.lineNumber + 1)} ${f.url.replace(/^.*\/(?=lib\/|node_modules\/)/, '')}`; const v = n.hitCount / total * us; self.set(k, (self.get(k) ?? 0) + v)
      if (t === 'express' && f.url.startsWith('file://') || f.url.startsWith('/')) for (const pt of n.positionTicks ?? []) { const key = `${f.url}\n${pt.line}`; const e = lines.get(k) ?? new Map(); e.set(key, (e.get(key) ?? 0) + pt.ticks / total * us); if (t === 'express') lines.set(k, e) } }
    all[t] = self; all[t + 'us'] = us
  }
  out.push('', `### ${s}: Express ${all.expressus.toFixed(1)} µs, Fastify ${all.fastifyus.toFixed(1)} µs while profiled`, '', '| more µs | Express | Fastify | function |', '|---|---|---|---|')
  const keys = new Set([...all.express.keys(), ...all.fastify.keys()].filter((k) => !/ (lib|node_modules)\//.test(k)))
  for (const [k, d] of [...keys].map((k) => [k, (all.express.get(k) ?? 0) - (all.fastify.get(k) ?? 0)]).sort((a, b) => b[1] - a[1]).slice(0, 30)) out.push(`| ${d.toFixed(2)} | ${(all.express.get(k) ?? 0).toFixed(2)} | ${(all.fastify.get(k) ?? 0).toFixed(2)} | \`${k}\` |`)
  out.push('', '| µs | hot lines of Express |', '|---|---|')
  for (const [k, v] of [...all.express].filter(([k]) => / lib\//.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 24)) {
    out.push(`| ${v.toFixed(2)} | **${k}** |`)
    for (const [at, x] of [...(lines.get(k) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 4)) { const [u, n] = at.split('\n'); const file = u.startsWith('file://') ? fileURLToPath(u) : u; const text = existsSync(file) ? readFileSync(file, 'utf8').split('\n')[n - 1]?.trim().replaceAll('|', '¦').slice(0, 110) : ''; out.push(`| ${x.toFixed(2)} | ${n}: \`${text}\` |`) }
  }
}
console.log(out.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out.join('\n') + '\n')
