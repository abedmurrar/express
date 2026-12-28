// Throwaway: node perf.mjs name=dir: which JS function each V8 helper is called from, and system calls per request.
import { execFileSync, spawn, execSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url)); const PORT = 39181; const perf = '/usr/bin/perf'
const dir = process.argv[2].split('=')[1]
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const opts = (s) => { const c = CHECKS[s]; return { url: `http://127.0.0.1:${PORT}${c.path}`, method: c.method, ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}), connections: 50, workers: 2 } }
const load = (s, d) => autocannon({ ...opts(s), duration: d })
const start = (f, s, flags) => new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, ...flags, path.join(here, 'child.ts'), f, s, String(PORT), ...(f === 'express' ? [dir] : [])], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); q.once('message', () => res(q)); q.once('exit', rej) })
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
const lines = []; const say = (x) => { lines.push(x); console.log(x) }
const clean = (k) => k.replace(/\+0x[0-9a-f]+$/, '').replace(/^JS:[*~^+']*/, 'JS:').replace(/file:\/\/\S*\/|\/home\/runner\/\S*\/(?=lib\/|node_modules\/)/g, '')
const HELPERS = [[/TryStringToIndexOrLookupExisting/, 'string table lookup'], [/^Builtins_KeyedLoadIC/, 'KeyedLoadIC'], [/^Builtins_KeyedStoreIC/, 'KeyedStoreIC'], [/^Builtins_LoadIC/, 'LoadIC'], [/^Builtins_StoreIC/, 'StoreIC'], [/^Builtins_StringToLower/, 'toLowerCase'], [/^Builtins_RegExp|^RegExp/, 'RegExp'], [/^Builtins_StringAdd|WriteToFlat/, 'string concatenation'], [/^Builtins_RecordWrite/, 'write barrier'], [/^Builtins_FindOrdered/, 'Map lookup'], [/ApiGetter|FunctionLengthGetter/, 'function length'], [/GetDerivedMap|PrototypeTransition|SetPrototype/, 'setPrototypeOf']]
for (const [s, f] of [['hello', 'express'], ['mw10', 'express'], ['post-json', 'express'], ['hello', 'fastify'], ['post-json', 'fastify']]) {
  const p = await start(f, s, ['--perf-basic-prof']); await load(s, 4); const out = `/tmp/perf-${s}-${f}.data`
  const rec = spawn('sudo', [perf, 'record', '-g', '-e', 'cpu-clock', '-F', '1999', '-p', String(p.pid), '-o', out, '--', 'sleep', '10'], { stdio: 'ignore' }); const l = await load(s, 12); await new Promise((r) => (rec.exitCode === null ? rec.once('exit', r) : r())); const us = 1e6 / l.requests.average
  const by = new Map(); let n = 0; const add = (k) => by.set(k, (by.get(k) ?? 0) + 1)
  const txt = spawn('sudo', [perf, 'script', '--no-inline', '-i', out, '-F', 'ip,sym'], { stdio: ['ignore', 'pipe', 'ignore'] }); let buf = ''; const sample = (b) => { const st = b.split('\n').map((x) => /^\s*[0-9a-f]+\s+(.*)$/.exec(x)?.[1]).filter(Boolean).map(clean); if (!st.length) return; n++; const js = st.find((x) => x.startsWith('JS:')) ?? '(none)'
    const sys = st.find((x) => /^__x64_sys_|^__do_sys_/.test(x)); if (sys) return add(`kernel | ${sys} | ${js}`)
    const h = HELPERS.find(([re]) => re.test(st[0])); if (h) return add(`${h[1]} | | ${js}`); if (!st[0].startsWith('JS:')) add(`other native | ${st[0].slice(0, 70)} | ${js}`) }
  for await (const c of txt.stdout) { buf += c; let i; while ((i = buf.indexOf('\n\n')) !== -1) { sample(buf.slice(0, i)); buf = buf.slice(i + 2) } }
  say(`\n## ${s} ${f}: ${us.toFixed(2)} µs per request, ${n} samples\n`); say('| µs | what | symbol | called from |'); say('|---|---|---|---|')
  const top = [...by].sort((a, b) => b[1] - a[1]); for (const [k, c] of top.slice(0, 48)) say(`| ${(c / n * us).toFixed(2)} | ${k.slice(0, 190)} |`)
  await stop(p)
}
for (const s of ['hello', 'post-json']) for (const f of ['express', 'fastify']) {
  const p = await start(f, s, []); await load(s, 3); const file = `/tmp/strace-${s}-${f}.txt`
  const st = spawn('sudo', ['strace', '-c', '-f', '-p', String(p.pid), '-o', file], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1000)); const l = await autocannon({ ...opts(s), amount: 40000 }); execSync('sudo pkill -INT strace'); await new Promise((r) => (st.exitCode === null ? st.once('exit', r) : r()))
  say(`\n## system calls per request, ${s} ${f} (${l.requests.total} requests)\n`); for (const x of execSync(`sudo cat ${file}`).toString().split('\n')) { const m = /^\s*[\d.]+\s+[\d.]+\s+\d+\s+(\d+)\s+(?:\d+\s+)?(\w+)$/.exec(x); if (m && m[2] !== 'total' && Number(m[1]) > 400) say(`- ${m[2]}: ${(Number(m[1]) / l.requests.total).toFixed(3)}`) }
  await stop(p)
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
process.exit(0)
