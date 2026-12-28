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
const start = (file, args, flags) => new Promise((res, rej) => { const q = spawn('taskset', ['-c', '0,1', process.execPath, ...flags, path.join(here, file), ...args], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); q.once('message', () => res(q)); q.once('exit', rej) })
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.once('exit', r); p.kill() })
const lines = []; const say = (x) => { lines.push(x); console.log(x) }
const clean = (k) => k.replace(/\+0x[0-9a-f]+$/, '').replace(/^JS:[*~^+']*/, 'JS:').replace(/file:\/\/\S*\/|\/home\/runner\/\S*\/(?=lib\/|node_modules\/)/g, '')
const HELPERS = [[/TryStringToIndexOrLookupExisting/, 'string table lookup'], [/^Builtins_KeyedLoadIC/, 'KeyedLoadIC'], [/^Builtins_KeyedStoreIC/, 'KeyedStoreIC'], [/^Builtins_LoadIC/, 'LoadIC'], [/^Builtins_StoreIC/, 'StoreIC'], [/^Builtins_StringToLower/, 'toLowerCase'], [/^Builtins_RegExp|^RegExp/, 'RegExp'], [/^Builtins_StringAdd|WriteToFlat/, 'string concatenation'], [/^Builtins_RecordWrite/, 'write barrier'], [/^Builtins_FindOrdered/, 'Map lookup'], [/ApiGetter|FunctionLengthGetter/, 'function length'], [/GetDerivedMap|PrototypeTransition|SetPrototype/, 'setPrototypeOf']]
import { hash } from 'node:crypto'
import os from 'node:os'
say(`${os.cpus()[0].model}, Node ${process.version}`)
for (const [n, f] of [["hash('sha1') of 12 bytes", () => hash('sha1', 'Hello World!', 'base64')], ["hash('md5')", () => hash('md5', 'Hello World!', 'base64')], ['Buffer.byteLength', () => Buffer.byteLength('Hello World!')]]) {
  for (let r = 0; r < 3; r++) { const t = process.hrtime.bigint(); for (let i = 0; i < 1e6; i++) f(); if (r === 2) say(`${n}: ${Number(process.hrtime.bigint() - t) / 1e6} ns`) }
}
const express = (s) => ['child.ts', ['express', s, String(PORT), dir]]; const floor = (s) => ['floor.ts', [s, String(PORT)]]
const all = {}
for (const [label, s, [file, args]] of (process.env.PARTS ?? 'post-json,routes100').split(',').flatMap((s) => [['express ' + s, s, express(s)], ['leanest ' + s, s, floor(s)], ['fastify ' + s, s, ['child.ts', ['fastify', s, String(PORT)]]]])) {

  const p = await start(file, args, ['--perf-basic-prof']); await load(s, 4); const out = `/tmp/perf-${label.replace(' ', '-')}.data`
  const rec = spawn('sudo', [perf, 'record', '-g', '-e', 'cpu-clock', '-F', '2999', '-p', String(p.pid), '-o', out, '--', 'sleep', '14'], { stdio: 'ignore' }); const l = await load(s, 16); await new Promise((r) => (rec.exitCode === null ? rec.once('exit', r) : r())); const us = 1e6 / l.requests.average
  const js = new Map(); const leaf = new Map(); const pair = new Map(); let n = 0; const add = (m, k) => m.set(k, (m.get(k) ?? 0) + 1)
  const sample = (b) => { const st = b.split('\n').map((x) => /^\s*[0-9a-f]+\s+(.*)$/.exec(x)?.[1]).filter(Boolean).map(clean); if (!st.length) return; n++
    const kernel = st.some((x) => /^__x64_sys_|^do_syscall_64|^asm_/.test(x)); add(js, kernel ? `(kernel) ${st.find((x) => /^__x64_sys_|^asm_/.test(x)) ?? ''}` : st.find((x) => x.startsWith('JS:')) ?? '(no JS)'); if (!kernel) add(pair, `${st.find((x) => x.startsWith('JS:')) ?? '(no JS)'} <- ${st[0]}`); add(leaf, kernel ? `(kernel) ${st[0]}` : st[0]) }
  const txt = spawn('sudo', [perf, 'script', '--no-inline', '-i', out, '-F', 'ip,sym'], { stdio: ['ignore', 'pipe', 'ignore'] }); let buf = ''
  for await (const c of txt.stdout) { buf += c; let i; while ((i = buf.indexOf('\n\n')) !== -1) { sample(buf.slice(0, i)); buf = buf.slice(i + 2) } }
  const us1 = (m) => new Map([...m].map(([k, c]) => [k, c / n * us])); all[label] = { js: us1(js), leaf: us1(leaf), pair: us1(pair) }; say(`${label}: ${us.toFixed(2)} µs per request, ${n} samples`); await stop(p)
}
for (const [a, b] of (process.env.PARTS ?? 'post-json,routes100').split(',').map((x) => ['express ' + x, 'leanest ' + x])) for (const kind of ['js', 'pair']) {
  const A = all[a][kind]; const B = all[b][kind]
  const keys = [...new Set([...A.keys(), ...B.keys()])].map((k) => [k, A.get(k) ?? 0, B.get(k) ?? 0]).sort((x, y) => Math.abs(y[1] - y[2]) - Math.abs(x[1] - x[2]))
  say(`\n## ${a} against ${b}, ${kind === 'js' ? 'by JS function, helpers included' : 'by symbol'}\n`); say(`| difference | ${a} | ${b} | what |`); say('|---|---|---|---|')
  for (const [k, x, y] of keys.slice(0, 110)) say(`| ${(x - y).toFixed(2)} | ${x.toFixed(2)} | ${y.toFixed(2)} | ${k.slice(0, 170)} |`)
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
process.exit(0)
