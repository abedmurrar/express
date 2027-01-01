// Throwaway: node ab.mjs <rounds> name=dir ...: CPU per request of several Express builds and Fastify, alternating.
import { Buffer } from 'node:buffer'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, closeSync, openSync, readFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import autocannon from 'autocannon'
import { CHECKS } from './servers.ts'
// GZIP=1: the bodies are sent compressed
if (process.env.GZIP)
  for (const c of Object.values(CHECKS))
    if (c.body) Object.assign(c, { body: gzipSync(c.body), headers: { ...c.headers, 'content-encoding': 'gzip' } })
const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = 39181
const rounds = Number(process.argv[2])
const D = Number(process.env.SECONDS ?? 4)
const builds = process.argv.slice(3).map((a) => a.split('='))
const F = (s) => ['child.ts', 'fastify', s, String(PORT)]
const B = (dir) => (s) => ['child.ts', 'express', s, String(PORT), dir]
const FLAGS = process.env.FLAGSETS?.split(';').map((f) => f.split(' ').filter(Boolean))
const ALL = FLAGS
  ? [
      ...FLAGS.map((f) => [`express ${f.join(' ')}`, B(builds[0][1]), f]),
      ...FLAGS.map((f) => [`fastify ${f.join(' ')}`, F, f])
    ]
  : [
      // WAYS="listen create …": each build once for every way to start its server
      ...builds.flatMap(([n, d]) =>
        process.env.WAYS ? process.env.WAYS.split(' ').map((w) => [`${n}-${w}`, B(d), [], { HOW: w }]) : [[n, B(d), []]]
      ),
      // LEAN=1: the last build again, without ETag and X-Powered-By
      ...(process.env.LEAN ? [[`${builds.at(-1)[0]}-lean`, B(builds.at(-1)[1]), [], { LEAN_HEADERS: '1' }]] : []),
      // QUIET=1: every build again, without X-Powered-By only
      // the same build started with http.createServer(app)
      ...(process.env.CREATE
        ? builds.filter(([n]) => n !== '5.3.0').map(([n, d]) => [`${n}-create`, B(d), [], { HOW: 'create' }])
        : []),
      // with a middleware that replaces res.end, written in two ways
      ...(process.env.ENDS
        ? ['direct', 'named'].map((e) => [`${builds[0][0]}-${e}`, B(builds[0][1]), [], { END: e }])
        : []),
      // with the packages changed by scripts in the workflow
      ...(process.env.PATCHED ? [[`${builds[0][0]}-patched`, B(builds[0][1]), [], { SUFFIX: '-patched' }]] : []),
      ...(process.env.QUIET ? builds.map(([n, d]) => [`${n}-quiet`, B(d), [], { QUIET_HEADERS: '1' }]) : []),
      // SLOTS=1: the last build with req and res in one place of V8 12's cache, and in two
      ...(process.env.SLOTS
        ? ['own', 'shared'].map((s) => [
            `${builds.at(-1)[0]}-${s}`,
            B(builds.at(-1)[1]),
            ['--allow-natives-syntax'],
            { SLOT: s, HOW: 'function' }
          ])
        : []),
      ['fastify', F, []],
      // SCHEMAS=1: Fastify again, with a schema for its JSON answers
      ...(process.env.SCHEMAS ? [['fastify-schema', F, [], { SCHEMA: '1' }]] : [])
    ]
const SETS = {
  'post-json': ALL,
  hello: ALL,
  routes100: ALL,
  api: ALL,
  'api-mounted': ALL,
  shop: ALL,
  json: ALL,
  app: ALL,
  'app-post': ALL,
  static: ALL,
  'static-100k': ALL,
  'static-304': ALL,
  sendfile: ALL,
  'sendfile-root': ALL,
  'json-304': ALL,
  'post-count': ALL,
  'post-form': ALL
}
let targets = SETS.hello
const BROWSER = {
  'sec-ch-ua': '"Chromium";v="142", "Google Chrome";v="142", "Not_A Brand";v="99"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Linux"',
  'upgrade-insecure-requests': '1',
  'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'sec-fetch-site': 'none',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-user': '?1',
  'sec-fetch-dest': 'document',
  'accept-encoding': 'gzip, deflate, br, zstd',
  'accept-language': 'en-US,en;q=0.9',
  cookie: 'theme=dark; sid=s%3Aabcdefghijklmnopqrstuvwxyz012345'
}
let extra = {}
execFileSync('taskset', ['-cp', '2,3', String(process.pid)], { stdio: 'ignore' })
const cpu = (p) => {
  const f = readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' ')
  return (Number(f[11]) + Number(f[12])) * 10000
}
const load = (s, d, conns = 50) => {
  const c = CHECKS[s]
  return autocannon({
    url: `http://127.0.0.1:${PORT}${c.path}`,
    method: c.method,
    // CLOSE=1: a new connection for each request, as nginx made them by default before 1.29.7
    headers: {
      ...extra,
      ...(process.env.CLOSE ? { connection: 'close' } : {}),
      ...(c.body ? { 'content-type': 'application/json' } : {}),
      ...c.headers
    },
    ...(c.body ? { body: c.body } : {}),
    ...(c.requests ? { requests: c.requests.map(({ status, ...request }) => request) } : {}),
    connections: conns,
    duration: d,
    ...(c.method === 'HEAD' ? { setupClient: path.join(here, 'head-client.cjs') } : {}),
    // a worker can't be given a Buffer
    ...(process.env.GZIP ? {} : { workers: conns > 1 ? 2 : 1 })
  })
}
const bytes = (s) =>
  new Promise((ok) => {
    const c = CHECKS[s]
    let t = ''
    const k = net.connect(PORT, '127.0.0.1', () =>
      k.write(
        `${c.method} ${c.path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${c.body ? `${c.headers?.['content-type'] ? '' : 'Content-Type: application/json\r\n'}Content-Length: ${Buffer.byteLength(c.body)}\r\n` : ''}\r\n${(process.env.GZIP ? c.body?.toString('latin1') : c.body) ?? ''}`.replace(
          '\r\n\r\n',
          `\r\n${Object.entries(c.headers ?? {})
            .map((h) => `${h.join(': ')}\r\n`)
            .join('')}\r\n`
        ),
        process.env.GZIP ? 'latin1' : 'utf8'
      )
    )
    k.on('data', (d) => (t += d))
    k.on('close', () => ok(t.replace(/Date: .*\r\n/, '')))
  })
const med = (x) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)]
const lines = [
  `${os.cpus()[0].model}, Node ${process.version}, median of ${rounds}: CPU µs per request (requests per second; mean / p99 latency)`
]
for (const name of (process.env.ONLY ?? 'post-json@50,post-json@50@browser').split(',')) {
  const [s, cs, b] = name.split('@')
  extra = b ? BROWSER : {}
  targets = SETS[s] ?? ALL
  lines.push(
    '',
    `| ${name}, ${process.env.LABEL ?? `${process.env.ROUTES ?? 100} routes`} | ${targets.map(([n]) => n).join(' | ')} |`,
    `|---|${targets.map(() => '---').join('|')}|`
  )
  const conns = Number(cs)
  const got = targets.map(() => [])
  const raw = {}
  for (let r = 0; r < rounds; r++)
    for (let i = 0; i < targets.length; i++) {
      const t = (i + r) % targets.length
      const p = await new Promise((res, rej) => {
        const fd = openSync('/tmp/gc.log', 'w')
        const q = spawn(
          'taskset',
          [
            '-c',
            '0,1',
            process.execPath,
            '--trace-gc',
            ...targets[t][2],
            path.join(here, targets[t][1](s)[0]),
            ...targets[t][1](s).slice(1)
          ],
          { stdio: ['ignore', fd, 'inherit', 'ipc'], env: { ...process.env, ...targets[t][3] } }
        )
        closeSync(fd)
        q.once('message', () => res(q))
        q.once('exit', rej)
      })
      if (r === 0) raw[targets[t][0]] = await bytes(s)
      if (s === 'two names')
        for (let i = 0; i < 40; i++)
          await (await fetch(`http://127.0.0.1:${PORT}${i % 2 ? '/post/abc' : '/user/abc'}`)).text()
      await load(s, Math.min(D, 2), conns)
      const a = cpu(p)
      const l = await load(s, D, conns)
      const b = cpu(p)
      await new Promise((r2) => {
        p.removeAllListeners('exit')
        p.once('exit', r2)
        p.kill()
      })
      const log = readFileSync('/tmp/gc.log', 'utf8')
      const ms = [...log.matchAll(/(Scavenge|Mark-Compact).*? ([\d.]+) \/ [\d.]+ ms/g)]
      const kind = (k) => ms.filter((m) => m[1] === k)
      const sum = (x) => x.reduce((n, m) => n + Number(m[2]), 0)
      got[t].push({
        sc: kind('Scavenge').length,
        scMs: sum(kind('Scavenge')),
        mc: kind('Mark-Compact').length,
        mcMs: sum(kind('Mark-Compact')),
        cpu: (b - a) / l.requests.total,
        rps: l.requests.average,
        lat: l.latency.average,
        p99: l.latency.p99
      })
    }
  const all = Object.entries(raw)
  const odd = all.slice(0, -1).filter(([, t]) => t !== all.at(-2)[1])
  console.log(
    `BYTES ${name}: ${odd.length ? `DIFFERENT ${odd.map(([n, t]) => `${n}\n${t.slice(0, 300)}`).join('\n---\n')}\n=== ${all.at(-2)[0]}\n${all.at(-2)[1].slice(0, 300)}` : 'the same'}`
  )
  lines.push(
    `| ${name} | ${got.map((g) => `${med(g.map((x) => x.cpu)).toFixed(2)} (${Math.round(med(g.map((x) => x.rps))).toLocaleString('en-US')}; ${med(g.map((x) => x.lat)).toFixed(2)} / ${med(g.map((x) => x.p99))} ms)`).join(' | ')} |`
  )
  for (const [i, g] of got.entries())
    console.log(
      `GC ${s} ${targets[i][0]}: scavenges ${med(g.map((x) => x.sc))} (${med(g.map((x) => x.scMs)).toFixed(0)} ms), full ${med(g.map((x) => x.mc))} (${med(g.map((x) => x.mcMs)).toFixed(0)} ms)`
    )
  console.error(lines.at(-1), got.map((g) => g.map((x) => x.cpu.toFixed(2)).join(' ')).join(' / '))
}
console.log(lines.join('\n'))
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
// autocannon leaves a timer running when answers take their time
process.exit()
