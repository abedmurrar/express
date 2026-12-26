'use strict'

// Adds up Stryker's JSON reports (one per shard of the mutation workflow, see
// stryker.config.js) into one score.
//
//   node scripts/mutation-report.js check <mutation.json>...
//     Prints each file's score and the total, and exits 1 when the total is
//     below the minimum in stryker.config.js, or when two reports have the
//     same file.
//
//   node scripts/mutation-report.js baseline <out.md> <source> <mutation.json>...
//     Writes reports/mutation-baseline.md: the scores and every surviving
//     mutant by file and line. <source> says which run the reports are from.
//
// The score is Stryker's: killed and timed-out mutants over those plus the
// survivors and those no test covers.

const fs = require('node:fs')

const STATUSES = ['Killed', 'Timeout', 'Survived', 'NoCoverage']

function readReports(paths) {
  const files = {}
  for (const path of paths) {
    const report = JSON.parse(fs.readFileSync(path, 'utf8'))
    for (const [name, file] of Object.entries(report.files)) {
      if (Object.hasOwn(files, name)) throw new Error(name + ' is in two reports')
      files[name] = file
    }
  }
  return files
}

function count(mutants) {
  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]))
  for (const mutant of mutants) {
    if (Object.hasOwn(counts, mutant.status)) counts[mutant.status]++
  }
  return counts
}

function score(counts) {
  const detected = counts.Killed + counts.Timeout
  const valid = detected + counts.Survived + counts.NoCoverage
  return valid === 0 ? 100 : (detected / valid) * 100
}

function add(total, counts) {
  for (const status of STATUSES) total[status] += counts[status]
}

function rows(files) {
  const total = count([])
  const list = Object.keys(files)
    .sort()
    .map(function (name) {
      const counts = count(files[name].mutants)
      add(total, counts)
      return { name, counts }
    })
  return { list, total }
}

function minimum() {
  delete process.env.STRYKER_SHARD
  return require('../stryker.config.js').thresholds.break
}

function check(paths) {
  const { list, total } = rows(readReports(paths))
  for (const { name, counts } of list) {
    console.log(score(counts).toFixed(2).padStart(6) + '  ' + name)
  }
  const min = minimum()
  console.log(score(total).toFixed(2).padStart(6) + '  all files (minimum ' + min + ')')
  if (score(total) < min) {
    console.error('The mutation score is below ' + min)
    process.exitCode = 1
  }
}

function cell(text) {
  const line = text.replace(/\s+/g, ' ').trim()
  const short = line.length > 70 ? line.slice(0, 67) + '...' : line
  return short.replace(/\|/g, '\\|').replace(/`/g, "'")
}

function baseline(out, source, paths) {
  const files = readReports(paths)
  const { list, total } = rows(files)
  const lines = [
    '# Mutation testing baseline',
    '',
    source +
      ' The workflow fails below a score of ' +
      minimum() +
      " (`stryker.config.js`). Written by `node scripts/mutation-report.js baseline` from the shards' JSON reports.",
    '',
    'A mutant is one small change Stryker makes to the source, such as `<` to `<=`, a removed call or an emptied string. A mutant is killed when a test fails on it, and survives when none does: either a test is missing, or the change can\'t alter behaviour (an equivalent mutant). The ROADMAP row "Mutation testing: a test or a written reason for every surviving mutant" works through the list below.',
    '',
    '## Scores',
    '',
    '| File | Score | Killed | Timed out | Survived | No test |',
    '|---|---|---|---|---|---|'
  ]
  const tableRow = (name, c) =>
    `| ${name} | ${score(c).toFixed(2)} | ${c.Killed} | ${c.Timeout} | ${c.Survived} | ${c.NoCoverage} |`
  for (const { name, counts } of list) lines.push(tableRow('`' + name + '`', counts))
  lines.push(tableRow('All', total), '', '## Surviving mutants', '')
  lines.push('By file and line. "No test" means no test runs that line. The replacement is shortened to one line.', '')
  for (const { name } of list) {
    const left = files[name].mutants
      .filter((m) => m.status === 'Survived' || m.status === 'NoCoverage')
      .sort(
        (a, b) => a.location.start.line - b.location.start.line || a.location.start.column - b.location.start.column
      )
    if (left.length === 0) continue
    lines.push('### `' + name + '`', '', '| Line | Mutator | Replacement | Status |', '|---|---|---|---|')
    for (const m of left) {
      const status = m.status === 'NoCoverage' ? 'no test' : 'survived'
      lines.push(`| ${m.location.start.line} | ${m.mutatorName} | \`${cell(m.replacement || '')}\` | ${status} |`)
    }
    lines.push('')
  }
  fs.writeFileSync(out, lines.join('\n').trimEnd() + '\n')
  console.log(score(total).toFixed(2) + ' over ' + STATUSES.reduce((n, s) => n + total[s], 0) + ' mutants')
}

const [command, ...args] = process.argv.slice(2)
if (command === 'check' && args.length > 0) {
  check(args)
} else if (command === 'baseline' && args.length > 2) {
  baseline(args[0], args[1], args.slice(2))
} else {
  console.error('usage: mutation-report.js check <mutation.json>...')
  console.error('       mutation-report.js baseline <out.md> <source> <mutation.json>...')
  process.exitCode = 2
}
