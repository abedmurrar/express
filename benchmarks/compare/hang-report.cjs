'use strict'

// Throwaway: sums up what hang.sh left in the directory given.

const fs = require('node:fs')
const path = require('node:path')

const dir = process.argv[2]
const files = fs.readdirSync(dir)
for (const side of ['baseline', 'fork']) {
  const failed = new Map()
  let runs = 0
  for (const file of files.filter((name) => name.startsWith(side) && name.endsWith('.json'))) {
    runs++
    for (const test of JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).failures) {
      const key = `${test.file.split('/').pop()}: ${test.fullTitle}\n      ${String(test.err.message).slice(0, 300)}`
      failed.set(key, (failed.get(key) || 0) + 1)
    }
  }
  const open = files.filter((name) => name.startsWith(side) && name.endsWith('.open'))
  console.log(`HANG ${side}: ${runs} runs, ${open.length} did not end`)
  for (const [key, count] of failed) console.log(`HANG   ${count} times: ${key}`)
  for (const file of open) console.log(`HANG ${file}\n${fs.readFileSync(path.join(dir, file), 'utf8')}`)
}
