// Throwaway: node perf-gap.mjs name=dir: where the CPU time of a request goes, by kind of cost, for the same scenario in
// Express, Express without ETag and X-Powered-By, the leanest node:http server and Fastify; and system calls, page
// faults and context switches per request.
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
const STATS = [
  'writev',
  'write',
  'read',
  'readv',
  'epoll_wait',
  'epoll_pwait',
  'epoll_pwait2',
  'epoll_ctl',
  'futex',
  'madvise',
  'mprotect',
  'mmap',
  'munmap',
  'clock_gettime',
  'getrusage'
]
  .map((x) => `syscalls:sys_enter_${x}`)
  .concat('page-faults', 'context-switches', 'cpu-migrations')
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
say(`${os.cpus()[0].model}, Node ${process.version}`)
for (const s of (process.env.PARTS ?? 'hello').split(',')) {
  const all = {}
  for (const [label, args, env] of [
    ['express', ['child.ts', 'express', s, String(PORT), dir], {}],
    ['express, no etag', ['child.ts', 'express', s, String(PORT), dir], { LEAN_HEADERS: '1' }],
    ['leanest', ['floor.ts', s, String(PORT)], {}],
    ['fastify', ['child.ts', 'fastify', s, String(PORT)], {}]
  ]) {
    const p = await start(args, env)
    await load(s, 5)
    const stat = spawn(
      'sudo',
      [perf, 'stat', '-x', ',', '-e', STATS.join(','), '-p', String(p.pid), '--', 'sleep', '4'],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    )
    let err = ''
    stat.stderr.on('data', (d) => {
      err += d
    })
    const l1 = await load(s, 6)
    const counts = new Map(
      err
        .split('\n')
        .map((x) => x.split(','))
        .filter((x) => x.length > 3 && /^\d+$/.test(x[0]))
        .map((x) => [x[2].replace('syscalls:sys_enter_', ''), Number(x[0]) / 4 / l1.requests.average])
    )
    const plain = await load(s, 6)
    const us = 1e6 / plain.requests.average
    const out = `/tmp/gap-${s}-${label.replace(/\W+/g, '-')}.data`
    const rec = spawn(
      'sudo',
      [perf, 'record', '-g', '-e', 'cpu-clock', '-F', '1999', '-p', String(p.pid), '-o', out, '--', 'sleep', '12'],
      { stdio: 'ignore' }
    )
    const l = await load(s, 14)
    if (rec.exitCode === null) await new Promise((r) => rec.once('exit', r))
    const kinds = new Map()
    const fns = new Map()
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
    const per = 1e6 / 1999 / 12 / l.requests.average
    const scale = (m) => new Map([...m].map(([k, c]) => [k, c * per]))
    say(
      `${s}, ${label}: ${us.toFixed(2)} µs per request (${(1e6 / l.requests.average).toFixed(2)} while profiled), main thread busy ${((onMain / 1999 / 12) * 100).toFixed(0)}%, ${n} samples`
    )
    all[label] = { kinds: scale(kinds), fns: scale(fns), counts }
  }
  table(`${s}: µs of CPU per request, by kind of cost`, all, (x) => x.kinds, 0.05)
  table(`${s}: events per request`, all, (x) => x.counts, 0.0005)
  table(
    `${s}: µs per request, by JavaScript function (what it calls outside JavaScript included)`,
    all,
    (x) => x.fns,
    0.12
  )
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
process.exit(0)
