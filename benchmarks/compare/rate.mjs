// rate.mjs <rounds> name=dir ...: the time an answer takes, and the server's CPU per request, at set rates below full
// load. RATES="json:5000,15000,25000 app:2000,6000". Servers on CPU 0 and 1, the load on 2 and 3.
import { execFile, spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
const here = path.dirname(fileURLToPath(import.meta.url))
const run = promisify(execFile)
const PORT = '39181'
const rounds = Number(process.argv[2])
const seconds = process.env.SECONDS ?? '5'
const builds = process.argv.slice(3).map((a) => a.split('='))
const targets = [['node', 'node-http'], ...builds.map(([name, dir]) => [name, 'express', dir]), ['fastify', 'fastify']]
const cpu = (pid) => {
  const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')
  return (Number(f[11]) + Number(f[12])) * 10000
}
const load = async (scenario, rate, secs, seed) =>
  JSON.parse(
    (
      await run('taskset', [
        '-c',
        '2,3',
        process.execPath,
        '--no-warnings',
        path.join(here, 'rate-load.mjs'),
        PORT,
        scenario,
        rate,
        secs,
        String(seed)
      ])
    ).stdout
  )
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const say = (line) => {
  console.log(line)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`)
}
say(`${os.cpus()[0].model}, Node ${process.version}, median of ${rounds} rounds of ${seconds} s. Times in µs`)
for (const part of process.env.RATES.split(' ')) {
  const [scenario, list] = part.split(':')
  const rates = list.split(',')
  const own = targets.filter(([, kind]) => kind !== 'node-http' || scenario === 'json')
  const got = Object.fromEntries(rates.map((rate) => [rate, own.map(() => [])]))
  for (let round = 0; round < rounds; round++)
    for (let i = 0; i < own.length; i++) {
      const t = (i + round) % own.length
      const [, kind, dir] = own[t]
      const child = await new Promise((ok, no) => {
        const p = spawn(
          'taskset',
          [
            '-c',
            '0,1',
            process.execPath,
            '--no-warnings',
            path.join(here, 'child.ts'),
            kind,
            scenario,
            PORT,
            dir ?? ''
          ],
          { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }
        )
        p.once('message', () => ok(p))
        p.once('exit', no)
      })
      await load(scenario, rates.at(-1), '3', 1)
      for (const rate of rates) {
        const before = cpu(child.pid)
        const result = await load(scenario, rate, seconds, round + 2)
        got[rate][t].push({ ...result, cpu: (cpu(child.pid) - before) / result.requests })
      }
      await new Promise((ok) => {
        child.removeAllListeners('exit')
        child.once('exit', ok)
        child.kill()
      })
    }
  for (const rate of rates) {
    say(`\n| ${scenario}, ${rate}/s | got | CPU | p50 | p90 | p99 | p99.9 | max | sent late, p99 | most at once |`)
    say('|---|---|---|---|---|---|---|---|---|---|')
    for (const [i, [name]] of own.entries()) {
      const m = (key) => median(got[rate][i].map((g) => g[key]))
      say(
        `| ${name} | ${Math.round(m('rps'))} | ${m('cpu').toFixed(1)} | ${['p50', 'p90', 'p99', 'p999', 'max', 'late99'].map((k) => Math.round(m(k))).join(' | ')} | ${m('most')} |`
      )
      console.log(
        `RAW ${scenario} ${rate} ${name} ${JSON.stringify(got[rate][i].map((g) => [Math.round(g.p50), Math.round(g.p99), Math.round(g.p999), +g.cpu.toFixed(1)]))}`
      )
    }
  }
}
