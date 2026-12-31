// h2.mjs <rounds> <express dir> [<changed express dir>]: requests per second over HTTP/2 (h2load), the servers one after
// the other in each round on one CPU, h2load on the others. Prints medians, and each against Fastify.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import http2 from 'node:http2'
const [rounds, dir, changed] = [Number(process.argv[2]), process.argv[3], process.argv[4]]
const KINDS = changed
  ? ['fastify', 'express', 'options', 'express-lean', 'options-lean']
  : ['node', 'fastify', 'express', 'express-lean', 'express-made']
const PATHS = {
  hello: '/',
  json: '/json',
  mounted: '/users/7/friends/42',
  mw10: '/mw',
  ...(changed && { app: '/in/42' })
}
const seconds = process.env.SECONDS_EACH ?? '3'
const results = {}
async function look(port, path) {
  const session = http2.connect(`http://127.0.0.1:${port}`)
  const stream = session.request({ ':path': path })
  const [headers] = await once(stream, 'response')
  let body = ''
  for await (const chunk of stream.setEncoding('utf8')) body += chunk
  session.close()
  return `${headers[':status']} ${body.length} ${Object.keys(headers)
    .filter((name) => !name.startsWith(':'))
    .sort()}`
}
let port = 4100
for (let round = 0; round < rounds; round++) {
  for (let k = 0; k < KINDS.length; k++) {
    const kind = KINDS[(k + round) % KINDS.length]
    const at = ++port
    const server = spawn(
      'taskset',
      [
        '-c',
        '0',
        process.execPath,
        new URL('h2-server.cjs', import.meta.url).pathname,
        kind,
        kind.startsWith('options') ? changed : dir,
        String(at)
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    )
    await once(server.stdout, 'data')
    for (const [name, path] of Object.entries(PATHS)) {
      if (round === 0) console.log(kind, name, await look(at, path))
      if (process.env.LOOK) continue
      const run = spawnSync(
        'taskset',
        [
          '-c',
          '1-3',
          'h2load',
          '-t',
          '2',
          '-c',
          '10',
          '-m',
          '10',
          '-D',
          seconds,
          '--warm-up-time',
          '1',
          `http://127.0.0.1:${at}${path}`
        ],
        { encoding: 'utf8' }
      )
      const rate = Number(/([\d.]+) req\/s/.exec(run.stdout)?.[1])
      const failed = /(\d+) failed, (\d+) errored/.exec(run.stdout)
      if (!rate || failed?.[1] !== '0' || failed?.[2] !== '0') throw new Error(run.stdout + run.stderr)
      ;((results[name] ??= {})[kind] ??= []).push(rate)
    }
    server.kill()
    await once(server, 'exit')
  }
}
const median = (list) => list.toSorted((a, b) => a - b)[list.length >> 1]
for (const [name, kinds] of Object.entries(results)) {
  const fastify = median(kinds.fastify)
  console.log(
    `H2 ${name.padEnd(8)} ${KINDS.map((kind) => `${kind} ${Math.round(median(kinds[kind]))} (${(fastify / median(kinds[kind])).toFixed(3)})`).join(' | ')}`
  )
}
