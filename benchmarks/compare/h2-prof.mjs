// h2-prof.mjs <express dir> <path>: where the time of an HTTP/2 answer goes, in Fastify and in Express with
// app.serverOptions() and Fastify's headers: microseconds of its own per request, by function
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const [dir, url] = process.argv.slice(2)
const tables = {}
let port = 4500
for (const kind of ['fastify', 'options-lean']) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'h2-prof-'))
  const server = spawn(
    'taskset',
    [
      '-c',
      '0',
      process.execPath,
      '--cpu-prof',
      '--cpu-prof-interval',
      '200',
      `--cpu-prof-dir=${out}`,
      new URL('h2-server.cjs', import.meta.url).pathname,
      kind,
      dir,
      String(++port)
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] }
  )
  await once(server.stdout, 'data')
  const run = spawnSync(
    'taskset',
    ['-c', '1-3', 'h2load', '-t', '2', '-c', '10', '-m', '10', '-n', '200000', `http://127.0.0.1:${port}${url}`],
    { encoding: 'utf8' }
  )
  if (!/200000 succeeded/.test(run.stdout)) throw new Error(run.stdout + run.stderr)
  server.kill()
  await once(server, 'exit')
  const profile = JSON.parse(fs.readFileSync(path.join(out, fs.readdirSync(out)[0]), 'utf8'))
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const own = {}
  profile.samples.forEach((id, i) => {
    const { functionName, url } = nodes.get(id).callFrame
    const from = url
      .replace(/^file:\/\//, '')
      .replace(/^.*\/node_modules\/(?!.*\/node_modules\/)/, '')
      .replace(dir, '')
      .replace(/^\//, '')
    const name = `${functionName || '(anonymous)'} ${from}`
    own[name] = (own[name] ?? 0) + profile.timeDeltas[i]
  })
  tables[kind] = Object.fromEntries(Object.entries(own).map(([name, time]) => [name, time / 200000]))
}
const names = [...new Set(Object.values(tables).flatMap(Object.keys))].filter((name) => !name.startsWith('(idle)'))
const { fastify, 'options-lean': express } = tables
const sum = (table) => names.reduce((total, name) => total + (table[name] ?? 0), 0)
console.log(
  `PROF ${url} fastify ${sum(fastify).toFixed(2)} express ${sum(express).toFixed(2)} microseconds per request`
)
for (const name of names.sort(
  (a, b) => (express[b] ?? 0) - (fastify[b] ?? 0) - (express[a] ?? 0) + (fastify[a] ?? 0)
)) {
  const [f, e] = [fastify[name] ?? 0, express[name] ?? 0]
  if (Math.max(f, e) >= 0.1)
    console.log(`PROF ${(e - f).toFixed(2).padStart(6)} fastify ${f.toFixed(2)} express ${e.toFixed(2)}  ${name}`)
}
