// Runs a checkout's random tests with other seeds than CI's: node seeds.mjs <runs> <first seed> <name=dir...>
// Prints each failure once, with its counterexample and the seeds that found it.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const [runs, first, ...builds] = process.argv.slice(2)
for (const build of builds) {
  const [name, dir] = build.split(/=(.*)/s)
  const files = execFileSync(
    'grep',
    ['-rlE', 'fast-check|\\b(FUZZ|PROPERTY)\\b|(PROPERTY|FUZZ)_(SEED|RUNS)', 'test', '--include=*.ts'],
    { cwd: dir, encoding: 'utf8' }
  )
    .split('\n')
    .filter((file) => file && !/support\.ts$/.test(file))
  const found = new Map()
  let passed = 0
  for (let seed = Number(first); seed < Number(first) + Number(runs); seed++) {
    const out = path.join(dir, `seeds-${seed}.json`)
    const started = Date.now()
    spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${out}`, ...files], {
      cwd: dir,
      env: { ...process.env, PROPERTY_SEED: String(seed), FUZZ_SEED: String(seed) },
      stdio: 'ignore'
    })
    let report
    try {
      report = JSON.parse(readFileSync(out, 'utf8'))
    } catch (err) {
      console.log(`SEEDS ${name} seed ${seed}: no report (${err.message})`)
      continue
    }
    passed += report.numPassedTests
    console.log(
      `SEEDS ${name} seed ${seed}: ${report.numPassedTests} passed, ${report.numFailedTests} failed, ${Math.round((Date.now() - started) / 1000)} s`
    )
    for (const suite of report.testResults) {
      const file = path.relative(dir, suite.name)
      if (suite.status === 'failed' && !suite.assertionResults.length)
        found.set(file, { seeds: [seed], message: suite.message })
      for (const test of suite.assertionResults) {
        if (test.status !== 'failed') continue
        const key = `${file} | ${test.title}`
        const entry = found.get(key)
        if (entry) entry.seeds.push(seed)
        else found.set(key, { seeds: [seed], message: test.failureMessages.join('\n') })
      }
    }
  }
  console.log(`SEEDS ${name}: ${files.length} files, ${passed} tests passed, ${found.size} different failures`)
  for (const [key, { seeds, message }] of found)
    console.log(`FOUND ${name} | ${key} | seeds ${seeds.join(' ')}\n${message.slice(0, 2500)}\nEND`)
}
