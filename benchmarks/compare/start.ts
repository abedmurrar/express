// How long a new process takes from loading a framework to its first answer:
// what a serverless cold start or a restart waits for, after Node itself has
// started. For the Measure workflow, which runs it on a CI runner.
//
//   node benchmarks/compare/start.ts --baseline ../base [--rounds 41]
//
// The head is this checkout, the baseline another one; build both first
// (`npm run build`). Each round starts every server once, in a new process and
// in another order, and once more with Node's compile cache
// (NODE_COMPILE_CACHE) filled by an earlier start.

import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')

const { values: args } = parseArgs({
  options: {
    baseline: { type: 'string' },
    rounds: { type: 'string', default: '41' }
  }
})

if (args.baseline === undefined) throw new Error('Pass --baseline <dir>, a built checkout to compare with')
const rounds = Number(args.rounds)

function express(id: string): string {
  return `const app = require(${JSON.stringify(id)})()
app.get('/', (req, res) => res.send('Hello World'))
const server = app.listen(0, () => ask(server.address().port))`
}

// Each answers `GET /` with the same text, then asks itself for it.
const SERVERS: Record<string, string> = {
  'express 5.3.0 (npm)': express('express-original'),
  base: express(path.resolve(args.baseline)),
  head: express(repo),
  fastify: `const app = require('fastify')()
app.get('/', (req, reply) => reply.send('Hello World'))
app.listen({ port: 0 }, () => ask(app.server.address().port))`,
  'koa and @koa/router': `const Koa = require('koa')
const { Router } = require('@koa/router')
const app = new Koa()
const router = new Router()
router.get('/', (ctx) => { ctx.body = 'Hello World' })
app.use(router.routes())
const server = app.listen(0, () => ask(server.address().port))`,
  hono: `const { Hono } = require('hono')
const { serve } = require('@hono/node-server')
const app = new Hono()
app.get('/', (c) => c.text('Hello World'))
serve({ fetch: app.fetch, port: 0 }, (info) => ask(info.port))`,
  'node:http': `const server = require('node:http').createServer((req, res) => res.end('Hello World'))
server.listen(0, () => ask(server.address().port))`
}

const ASK = `const start = performance.now()
function ask(port) {
  require('node:http').get({ port, agent: false }, (res) => {
    let body = ''
    res.on('data', (chunk) => { body += chunk })
    res.on('end', () => {
      const ms = performance.now() - start
      if (res.statusCode !== 200 || body !== 'Hello World') throw new Error(res.statusCode + ' ' + body)
      process.stdout.write(JSON.stringify([ms, Object.keys(require.cache).length]), () => process.exit())
    })
  })
}
`

const cache = mkdtempSync(path.join(os.tmpdir(), 'express-start-'))

// NODE_ENV as in production, where a cold start matters
function start(name: string, cached: boolean): [ms: number, files: number] {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' }
  if (cached) env.NODE_COMPILE_CACHE = cache
  else delete env.NODE_COMPILE_CACHE
  return JSON.parse(execFileSync(process.execPath, ['-e', ASK + SERVERS[name]], { cwd: here, env, encoding: 'utf8' }))
}

function quantile(values: number[], q: number): number {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.round((sorted.length - 1) * q)] as number
}

const names = Object.keys(SERVERS)
const files = new Map<string, number>()
const times = new Map<string, number[]>()

try {
  // Fills the compile cache; the first start of each also warms the disk's.
  for (const name of names) files.set(name, start(name, true)[1])

  for (let round = 0; round < rounds; round++) {
    for (const cached of round % 2 === 0 ? [false, true] : [true, false]) {
      for (let i = 0; i < names.length; i++) {
        const name = names[(i + round) % names.length] as string
        const key = `${name} ${cached}`
        times.set(key, [...(times.get(key) ?? []), start(name, cached)[0]])
      }
    }
  }
} finally {
  rmSync(cache, { recursive: true, force: true })
}

function cell(name: string, cached: boolean): string {
  const values = times.get(`${name} ${cached}`) as number[]
  return `${quantile(values, 0.5).toFixed(1)} (${quantile(values, 0.25).toFixed(1)} to ${quantile(values, 0.75).toFixed(1)})`
}

const table = [
  '## From loading the framework to the first answer, in ms',
  '',
  `Node ${process.version}, ${os.cpus()[0]?.model}. The middle of ${rounds} new processes, and the range half of them fall in.`,
  '',
  '| Server | Files loaded | ms | ms with a filled compile cache |',
  '|---|---|---|---|',
  ...names.map((name) => `| ${name} | ${files.get(name)} | ${cell(name, false)} | ${cell(name, true)} |`),
  ''
].join('\n')

console.log(table)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table)
