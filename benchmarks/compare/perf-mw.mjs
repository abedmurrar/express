// Throwaway: node perf-mw.mjs name=dir: what ten middleware cost, by JavaScript function and by the code that ran.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = 39181
const perf = '/usr/bin/perf'
const dir = process.argv[2].split('=')[1]
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const load = (s, d) => {
  const c = CHECKS[s]
  return autocannon({
    url: `http://127.0.0.1:${PORT}${c.path}`,
    method: c.method,
    ...(c.body ? { body: c.body, headers: { 'content-type': 'application/json' } } : {}),
    connections: 50,
    workers: 2,
    duration: d
  })
}
const start = (args, env) =>
  new Promise((res, rej) => {
    const q = spawn('taskset', ['-c', '0,1', process.execPath, '--perf-basic-prof', ...args], {
      cwd: here,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc']
    })
    q.once('message', () => res(q))
    q.once('exit', rej)
  })
const stop = (p) =>
  new Promise((r) => {
    p.removeAllListeners('exit')
    p.once('exit', r)
    p.kill()
  })
const lines = []
const say = (x) => {
  lines.push(x)
  console.log(x)
}
const add = (m, k) => m.set(k, (m.get(k) ?? 0) + 1)
const GC =
  /Scaveng|MarkCompact|Sweep|Heap::|GCTracer|EvacuateYoung|ArrayBufferSweeper|MarkingVisitor|IncrementalMarking|MinorMC|MemoryAllocator/
const CRYPTO = /crypto|EVP_|sha1|SHA1|OPENSSL|ossl_|CRYPTO_/
function kind(st, main) {
  if (!main) return `other threads: ${st.some((x) => GC.test(x)) ? 'garbage collection' : 'compiling and the rest'}`
  const sys = st.find((x) => /^__x64_sys_/.test(x))
  if (st.some((x) => /page_fault/.test(x))) return 'kernel: page faults'
  if (sys) return `kernel: ${sys.replace('__x64_sys_', '')}`
  if (st.some((x) => /^(asm_|do_syscall_64|entry_SYSCALL|syscall_|ret_from|irqentry)/.test(x)))
    return 'kernel: interrupts and entry'
  if (st.some((x) => GC.test(x))) return 'garbage collection'
  if (st.some((x) => CRYPTO.test(x))) return 'crypto (C++)'
  const js = st.find((x) => x.startsWith('JS:'))
  if (js === undefined) return 'C++ with no JavaScript under it (parser, libuv)'
  const where =
    /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(js)?.[1] ??
    (/node:/.test(js)
      ? "Node's JavaScript"
      : /servers\.ts|floor\.ts/.test(js)
        ? 'the handlers'
        : /\/lib\//.test(js)
          ? 'Express'
          : 'other JavaScript')
  return `${where}${/^(JS:|Builtins_)/.test(st[0]) ? '' : ', C++ it calls'}`
}
const table = (title, all, pick, min) => {
  const names = Object.keys(all)
  const keys = [...new Set(names.flatMap((n) => [...pick(all[n]).keys()]))]
    .map((k) => [k, ...names.map((n) => pick(all[n]).get(k) ?? 0)])
    .filter((r) => Math.max(...r.slice(1)) >= min)
    .sort((a, b) => b[1] - b.at(-1) - (a[1] - a.at(-1)))
  say(`\n## ${title}\n`)
  say(`| ${['what', ...names, 'first minus last'].join(' | ')} |`)
  say(`|${'---|'.repeat(names.length + 2)}`)
  for (const [k, ...v] of keys)
    say(`| ${k.slice(0, 120)} | ${v.map((x) => x.toFixed(2)).join(' | ')} | ${(v[0] - v.at(-1)).toFixed(2)} |`)
}
const T = [
  ['hello', ['child.ts', 'express', 'hello', String(PORT), dir], {}, true],
  ['ten, next() only', ['child.ts', 'express', 'mw10', String(PORT), dir], { MW_KIND: 'empty' }, true],
  ['ten, req.hits', ['child.ts', 'express', 'mw10', String(PORT), dir], { MW_KIND: 'req' }, false],
  ['ten, res.locals', ['child.ts', 'express', 'mw10', String(PORT), dir], {}, true],
  [
    'thirty, next() only',
    ['child.ts', 'express', 'mw10', String(PORT), dir],
    { MW_KIND: 'empty', MW_COUNT: '30' },
    true
  ],
  ['fastify hello', ['child.ts', 'fastify', 'hello', String(PORT)], {}, false],
  ['fastify, ten hooks', ['child.ts', 'fastify', 'mw10', String(PORT)], {}, false]
]
const median = (a) => a.toSorted((x, y) => x - y)[a.length >> 1]
const got = new Map(T.map(([l]) => [l, []]))
for (let r = 0; r < 7; r++) {
  for (const [label, args, env] of r % 2 ? T.toReversed() : T) {
    const p = await start(args, env)
    await load('hello', 3)
    got.get(label).push(1e6 / (await load('hello', 4)).requests.average)
    await stop(p)
  }
}
say(`${os.cpus()[0].model}, Node ${process.version}`)
say('\n| target | µs per request, median of 7 | lowest | highest |\n|---|---|---|---|')
for (const [l, v] of got)
  say(`| ${l} | ${median(v).toFixed(2)} | ${Math.min(...v).toFixed(2)} | ${Math.max(...v).toFixed(2)} |`)
const all = {}
const s = 'hello'
for (const [label, args, env, profiled] of T) {
  if (!profiled) continue
  const p = await start(args, env)
  await load(s, 5)
  const us = median(got.get(label))
  const out = `/tmp/gap-${s}-${label.replace(/\W+/g, '-')}.data`
  const rec = spawn(
    'sudo',
    [perf, 'record', '-g', '-e', 'cpu-clock', '-F', '4999', '-p', String(p.pid), '-o', out, '--', 'sleep', '12'],
    { stdio: 'ignore' }
  )
  const l = await load(s, 14)
  if (rec.exitCode === null) await new Promise((r) => rec.once('exit', r))
  const kinds = new Map()
  const fns = new Map()
  const leaves = new Map()
  let n = 0
  let onMain = 0
  const sample = (b) => {
    const [head, ...rest] = b.replace(/^\n+/, '').split('\n')
    const tid = Number(/(\d+)\s*$/.exec(head)?.[1])
    const st = rest.map((x) => /^\s*[0-9a-f]+\s+(.*)$/.exec(x)?.[1]?.replace(/\+0x[0-9a-f]+$/, '')).filter(Boolean)
    if (!st.length) return
    n++
    const main = tid === p.pid
    if (main) onMain++
    const k = kind(st, main)
    add(kinds, k)
    if (main)
      add(
        leaves,
        st[0]
          .replace(/^JS:[*~^+']*/, 'JS ')
          .replace(/file:\/\/\S*\/|\/home\/runner\/\S*\/(?=lib\/|node_modules\/)/g, '')
      )
    if (main && !k.startsWith('kernel') && k !== 'garbage collection')
      add(
        fns,
        st
          .find((x) => x.startsWith('JS:'))
          ?.replace(/^JS:[*~^+']*/, '')
          .replace(/file:\/\/\S*\/|\/home\/runner\/\S*\/(?=lib\/|node_modules\/)/g, '') ?? '(no JS)'
      )
  }
  const txt = spawn('sudo', [perf, 'script', '--no-inline', '-i', out, '-F', 'comm,tid,ip,sym'], {
    stdio: ['ignore', 'pipe', 'ignore']
  })
  let buf = ''
  for await (const c of txt.stdout) {
    buf += c
    let i
    while ((i = buf.indexOf('\n\n')) !== -1) {
      sample(buf.slice(0, i))
      buf = buf.slice(i + 2)
    }
  }
  await stop(p)
  execFileSync('sudo', ['truncate', '-s', '0', out])
  // CPU time: samples are taken only while a thread runs
  const per = 1e6 / 4999 / 12 / l.requests.average
  const scale = (m) => new Map([...m].map(([k, c]) => [k, c * per]))
  say(
    `${s}, ${label}: ${us.toFixed(2)} µs per request (${(1e6 / l.requests.average).toFixed(2)} while profiled), main thread busy ${((onMain / 4999 / 12) * 100).toFixed(0)}%, ${n} samples`
  )
  all[label] = { kinds: scale(kinds), fns: scale(fns), leaves: scale(leaves) }
}
table('µs of CPU per request, by kind of cost', all, (x) => x.kinds, 0.05)
table('µs per request, by JavaScript function (what it calls outside JavaScript included)', all, (x) => x.fns, 0.05)
table('µs per request, by the code that ran', all, (x) => x.leaves, 0.05)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
process.exit(0)
