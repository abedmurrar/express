'use strict'

// Runs the random tests (test/property/ and the other files that use fast-check or
// FUZZ_SEED) with other seeds than the fixed ones of a normal run, and prints each
// failure once, with its counterexample and the seeds that found it:
//
//   node scripts/random-tests.js <first seed> <how many seeds>
//
// The random tests workflow (.github/workflows/random-tests.yml) runs it every week.

const { spawnSync } = require('node:child_process')
const { globSync, mkdtempSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')

const [first, count] = process.argv.slice(2).map(Number)
if (!Number.isSafeInteger(first) || !(count > 0)) {
  console.error('usage: node scripts/random-tests.js <first seed> <how many seeds>')
  process.exit(2)
}

const files = globSync('test/**/*.ts', { exclude: (name) => name.includes('node_modules') }).filter(
  (file) => !file.endsWith('support.ts') && /fast-check|(PROPERTY|FUZZ)(_SEED|\b)/.test(readFileSync(file, 'utf8'))
)
const reports = mkdtempSync(path.join(tmpdir(), 'random-tests-'))
const vitest = path.join(path.dirname(require.resolve('vitest/package.json')), 'vitest.mjs')
const found = new Map()

for (let seed = first; seed < first + count; seed++) {
  const file = path.join(reports, `${seed}.json`)
  const run = spawnSync(process.execPath, [vitest, 'run', '--reporter=json', `--outputFile=${file}`, ...files], {
    env: { ...process.env, PROPERTY_SEED: String(seed), FUZZ_SEED: String(seed) },
    encoding: 'utf8',
    maxBuffer: 1 << 28
  })
  let report
  try {
    report = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    // the run ended before its report
    add('no report', seed, run.stderr)
    continue
  }
  console.log(`seed ${seed}: ${report.numPassedTests} passed, ${report.numFailedTests} failed`)
  for (const { name, status, message, assertionResults } of report.testResults) {
    const where = path.relative('.', name)
    if (status === 'failed' && assertionResults.length === 0) add(where, seed, message)
    for (const test of assertionResults) {
      if (test.status === 'failed') add(`${where}: ${test.fullName}`, seed, test.failureMessages.join('\n'))
    }
  }
}

function add(title, seed, message) {
  const entry = found.get(title)
  if (entry) entry.seeds.push(seed)
  else found.set(title, { seeds: [seed], message })
}

for (const [title, { seeds, message }] of found) {
  console.log(`\n${title}\nseeds: ${seeds.join(', ')}\n${message.slice(0, 30000)}`)
}
console.log(`\n${files.length} files, ${count} seeds from ${first}: ${found.size} different failures`)
process.exitCode = found.size > 0 ? 1 : 0
