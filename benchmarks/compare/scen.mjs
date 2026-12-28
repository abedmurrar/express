// Throwaway: every scenario over HTTP, CPU per request and where it goes, Express next to Fastify.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS, SCENARIOS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const repo = path.resolve(here, '../..'); const one = process.argv[3]; const PORT = 39181
const targets = { express: (s) => ['express', s, String(PORT), one], fastify: (s) => ['fastify', s, String(PORT)] }
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const start = (args, extra = []) => new Promise((resolve, reject) => {
  const p = spawn('taskset', ['-c', '0,1', process.execPath, ...extra, '--import', path.join(here, 'exit-on-term.mjs'), path.join(here, 'child.ts'), ...args], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  p.once('message', () => resolve(p)); p.once('exit', (c) => reject(new Error(args.join(' ') + ' exited ' + c)))
})
const cpu = (p) => { const f = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' '); return [Number(f[11]) * 10000, Number(f[12]) * 10000] }
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
const load = (s, d) => { const c = CHECKS[s]; return autocannon({ url: `http://127.0.0.1:${PORT}${c.path}`, method: c.method, ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}), connections: 50, duration: d, workers: 2 }) }
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]
const D = Number(process.env.SECONDS ?? 4); const rounds = Number(process.argv[2] ?? 3); const scenarios = process.env.ONLY ? process.env.ONLY.split(',') : SCENARIOS
const lines = [`${os.cpus()[0].model}, Node ${process.version}`, '', '| scenario | Express µs (user + system) | Fastify µs (user + system) | gap µs | Express req/s | Fastify req/s |', '|---|---|---|---|---|---|']
const profiles = []
for (const s of scenarios) {
  const got = { express: [], fastify: [] }
  for (let r = 0; r < rounds; r++) for (const t of r % 2 ? ['fastify', 'express'] : ['express', 'fastify']) {
    const p = await start(targets[t](s)); await load(s, Math.min(2, D)); const a = cpu(p); const l = await load(s, D); const b = cpu(p); await stop(p)
    got[t].push({ user: (b[0] - a[0]) / l.requests.total, sys: (b[1] - a[1]) / l.requests.total, rps: l.requests.average }); console.error(s, t, Math.round(l.requests.average))
  }
  const m = (t, k) => med(got[t].map((x) => x[k])); const sum = (t) => med(got[t].map((x) => x.user + x.sys))
  lines.push(`| ${s} | ${sum('express').toFixed(2)} (${m('express', 'user').toFixed(2)} + ${m('express', 'sys').toFixed(2)}) | ${sum('fastify').toFixed(2)} (${m('fastify', 'user').toFixed(2)} + ${m('fastify', 'sys').toFixed(2)}) | ${(sum('express') - sum('fastify')).toFixed(2)} | ${Math.round(m('express', 'rps'))} | ${Math.round(m('fastify', 'rps'))} |`)
  for (const t of ['express', 'fastify']) {
    const dir = path.join(repo, `benchmarks/results/http-${s}-${t}`); mkdirSync(dir, { recursive: true })
    const p = await start(targets[t](s), ['--cpu-prof', '--cpu-prof-dir=' + dir, '--cpu-prof-interval=200']); await load(s, Math.min(2, D)); const l = await load(s, D + 1); await stop(p)
    const prof = JSON.parse(readFileSync(path.join(dir, readdirSync(dir).find((f) => f.endsWith('.cpuprofile'))), 'utf8'))
    const self = new Map(); const groups = {}; let total = 0
    for (const n of prof.nodes) { const h = n.hitCount ?? 0; const f = n.callFrame; if (f.functionName === '(idle)') continue; total += h
      const file = f.url.replace(/^.*\/node_modules\//, 'nm/').replace(/^.*\/lib\//, 'lib/'); const g = /^write(v|Utf8String|Latin1String|Buffer)$/.test(f.functionName) && !f.url ? 'socket write' : f.functionName === '(garbage collector)' ? 'garbage collector' : file.startsWith('node:') ? 'node.js' : file ? 'framework and handler' : 'V8 and native'
      groups[g] = (groups[g] ?? 0) + h; const k = `${f.functionName || 'anon:' + (f.lineNumber + 1)} ${file}`; self.set(k, (self.get(k) ?? 0) + h) }
    const us = 1e6 / l.requests.average; const show = (h) => (h / total * us).toFixed(2)
    profiles.push('', `### ${s}, ${t}: ${us.toFixed(1)} µs per request while profiled`, '', Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([g, h]) => `${g} ${show(h)}`).join(' · '), '', '| µs | function |', '|---|---|', ...[...self].filter(([k]) => !/^(\(program\)|write(v|Utf8String|Latin1String) )/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, t === 'express' ? 28 : 12).map(([k, h]) => `| ${show(h)} | \`${k}\` |`))
  }
}
const text = [...lines, ...profiles].join('\n'); console.log(text); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n')
