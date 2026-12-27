'use strict'

// An app under Jest, which most Express apps are tested with. Jest loads
// Express in a context of its own, where Node's errors and promises aren't
// instances of the `Error` and `Promise` Express sees, and its tests fake the
// timers, and spy on or mock Express and Node's modules. The tests are in
// jest-app.cjs, which leaves what it saw in a file.

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const CONFIG = { rootDir: __dirname, testMatch: ['**/jest-app.cjs'], transform: {} }

module.exports = async function run() {
  const args = [require.resolve('jest/bin/jest'), '--runInBand', '--config', JSON.stringify(CONFIG)]
  execFileSync(process.execPath, args, { cwd: __dirname, stdio: ['ignore', 'ignore', 'inherit'] })
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'jest-app.json'), 'utf8'))
}
