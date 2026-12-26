// Where each scenario's time goes, in two Express checkouts: V8's CPU profile
// of the count worker (worker.ts, the requests run.ts counts), as a table of
// the functions with the most self time, the baseline's share next to the
// head's. For the Measure workflow, which runs it on a CI runner; a busy
// machine profiles its own load. The .cpuprofile files are kept for Chrome
// DevTools (Performance, Load profile).
//
//   node benchmarks/count/profile.ts --baseline ../base
//   node benchmarks/count/profile.ts --baseline ../base --scenarios format,query --requests 300000 --top 25
//
// The head is this checkout. Both are profiled as they are: build them first
// (`npm run build`).

import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { SCENARIOS } from './scenarios.ts'
import type { Scenario } from './scenarios.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')

const { values: args } = parseArgs({
  options: {
    baseline: { type: 'string' },
    scenarios: { type: 'string', default: SCENARIOS.join(',') },
    requests: { type: 'string', default: '300000' },
    top: { type: 'string', default: '20' },
    out: { type: 'string', default: path.join(repo, 'benchmarks', 'results', 'profiles') }
  }
})

if (args.baseline === undefined) throw new Error('Pass --baseline <dir>, a built checkout to compare with')
const baseline = path.resolve(args.baseline)
const scenarios = args.scenarios.split(',') as Scenario[]
for (const scenario of scenarios) {
  if (!SCENARIOS.includes(scenario)) throw new Error(`Unknown scenario ${scenario}, use ${SCENARIOS.join(', ')}`)
}

interface CallFrame {
  functionName: string
  url: string
  lineNumber: number
}

interface ProfileNode {
  id: number
  callFrame: CallFrame
  hitCount?: number
}

/** Self time per function, as shares of all samples. */
function profile(scenario: Scenario, dir: string, side: string): Map<string, number> {
  const outDir = path.join(args.out, `${scenario}-${side}`)
  mkdirSync(outDir, { recursive: true })
  const run = spawnSync(
    process.execPath,
    [
      '--cpu-prof',
      `--cpu-prof-dir=${outDir}`,
      '--cpu-prof-interval=100',
      path.join(here, 'worker.ts'),
      scenario,
      dir,
      args.requests
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] }
  )
  if (run.status !== 0) throw new Error(`${scenario} in ${dir} failed`)
  const file = readdirSync(outDir).find((name) => name.endsWith('.cpuprofile'))
  if (file === undefined) throw new Error(`no profile in ${outDir}`)
  const { nodes } = JSON.parse(readFileSync(path.join(outDir, file), 'utf8')) as { nodes: ProfileNode[] }

  const self = new Map<string, number>()
  let total = 0
  for (const node of nodes) {
    const hits = node.hitCount ?? 0
    total += hits
    const key = name(node.callFrame, dir)
    self.set(key, (self.get(key) ?? 0) + hits)
  }
  for (const [key, hits] of self) self.set(key, hits / total)
  return self
}

/**
 * A function's name and file, the same in both checkouts: a file of the
 * checkout relative to it, Node's own as `node:...`. An anonymous function
 * gets its line too, which may differ between the two.
 */
function name({ functionName, url, lineNumber }: CallFrame, dir: string): string {
  let file = url
  if (file.startsWith('file://')) file = fileURLToPath(file)
  if (file.startsWith(dir + path.sep)) file = path.relative(dir, file)
  else if (file.includes('/node_modules/')) file = file.slice(file.lastIndexOf('/node_modules/') + 1)
  if (file === '') return functionName || '(native)'
  return `${functionName || `(anonymous):${lineNumber + 1}`} ${file}`
}

/** What a function belongs to, for the totals. */
function group(key: string): string {
  if (key.includes(' lib/')) return "Express's own code (lib/)"
  if (key.includes(' node:')) return 'Node.js'
  if (key.includes(' benchmarks/')) return 'The worker'
  if (key.includes('node_modules/')) return 'Dependencies'
  return 'V8 (garbage collection, compiling, idle, native)'
}

function percent(share: number | undefined): string {
  return share === undefined ? '' : `${(share * 100).toFixed(1)}%`
}

function table(rows: string[][]): string {
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`
  return [line(rows[0] as string[]), line((rows[0] as string[]).map(() => '---')), ...rows.slice(1).map(line)].join(
    '\n'
  )
}

const sections: string[] = [
  `CPU profile of the count worker, ${args.requests} requests per scenario (Node.js ${process.version}), ` +
    `self time as a share of all samples: baseline ${baseline} -> head ${repo}.`
]

for (const scenario of scenarios) {
  const before = profile(scenario, baseline, 'baseline')
  const after = profile(scenario, repo, 'head')

  const totals = new Map<string, [number, number]>()
  for (const [map, i] of [
    [before, 0],
    [after, 1]
  ] as const) {
    for (const [key, share] of map) {
      const sums = totals.get(group(key)) ?? [0, 0]
      sums[i] += share
      totals.set(group(key), sums)
    }
  }

  const top = [...after.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(args.top))
  sections.push(
    `### ${scenario}`,
    table([
      ['part', 'baseline', 'head'],
      ...[...totals.entries()].sort((a, b) => b[1][1] - a[1][1]).map(([part, [b, h]]) => [part, percent(b), percent(h)])
    ]),
    table([
      ['function', 'baseline', 'head'],
      ...top.map(([key, share]) => [`\`${key}\``, percent(before.get(key)) || '-', percent(share)])
    ])
  )
  console.error(`${scenario}: profiled`)
}

const report = sections.join('\n\n')
console.log(report)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## CPU profile\n\n${report}\n`)
