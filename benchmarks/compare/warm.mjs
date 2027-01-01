// warm.mjs <rounds> name=dir ...: the server's CPU time for its first requests, one after the other, while V8 still
// interprets and compiles. Every round starts each server in a new process. Compiling in other threads counts too.
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
const rounds = Number(process.argv[2])
const targets = [...process.argv.slice(3).map((a) => a.split('=')), ['fastify', 'fastify']]
const UNTIL = [0, 1, 10, 100, 1000, 10_000]
const server = fileURLToPath(new URL('warm-server.cjs', import.meta.url))
const BODY = JSON.stringify({ name: 'Ada', tags: ['a', 'b'] })
const KINDS = [
  ['GET', '/api/users/7'],
  ['GET', '/api/users'],
  ['POST', '/api/users', BODY],
  ['GET', '/api/orders/12'],
  ['GET', '/api/users/8'],
  ['DELETE', '/api/users/7']
]
const ask = (agent, port, [method, path, body]) =>
  new Promise((ok, no) => {
    const headers = { 'x-id': 'abc', authorization: 'Bearer x' }
    if (body) Object.assign(headers, { 'content-type': 'application/json', 'content-length': body.length })
    const req = http.request({ agent, port, host: '127.0.0.1', method, path, headers }, (res) => {
      if (res.statusCode >= 300) no(new Error(`${method} ${path}: ${res.statusCode}`))
      res.resume().on('end', ok)
    })
    req.on('error', no)
    req.end(body)
  })
const got = targets.map(() => UNTIL.slice(1).map(() => []))
for (let round = 0; round < rounds; round++)
  for (let i = 0; i < targets.length; i++) {
    const t = (i + round) % targets.length
    const child = fork(server, [targets[t][1]], { env: { ...process.env, NODE_ENV: 'production' } })
    const [{ port }] = await once(child, 'message')
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
    const used = async () => {
      child.send('cpu')
      return (await once(child, 'message'))[0]
    }
    let before = await used()
    for (let b = 1; b < UNTIL.length; b++) {
      for (let n = UNTIL[b - 1]; n < UNTIL[b]; n++) await ask(agent, port, KINDS[n % KINDS.length])
      const now = await used()
      got[t][b - 1].push((now - before) / (UNTIL[b] - UNTIL[b - 1]))
      before = now
    }
    agent.destroy()
    child.kill()
    await once(child, 'exit')
  }
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]
const lines = [
  `${os.cpus()[0].model}, Node ${process.version}, median of ${rounds} processes: CPU µs per request`,
  '',
  `| Requests | ${targets.map(([name]) => name).join(' | ')} |`,
  `|---|${targets.map(() => '---').join('|')}|`,
  ...UNTIL.slice(1).map(
    (to, b) =>
      `| ${UNTIL[b] + 1} to ${to} | ${targets.map((_, t) => median(got[t][b]).toFixed(to > 100 ? 1 : 0)).join(' | ')} |`
  ),
  `| all ${UNTIL.at(-1)}, ms | ${targets
    .map((_, t) =>
      (got[t].reduce((sum, list, b) => sum + median(list) * (UNTIL[b + 1] - UNTIL[b]), 0) / 1000).toFixed(0)
    )
    .join(' | ')} |`
]
console.log(lines.join('\n'))
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`)
