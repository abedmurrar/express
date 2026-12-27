'use strict'

// Express depends on one exact version of its router package
// (scripts/build.js --package), so a router that changed needs a new version.
// Fails when the version in src/router/package.json is on npm with other
// content. Prints `published` when it is there with the same content, and
// `new` when it isn't there yet and the release has to publish it.
//
//   npm run check:router-version

const { execFileSync } = require('node:child_process')
const path = require('node:path')

const root = path.join(__dirname, '..')
const { name, version } = require('../src/router/package.json')

// npm runs scripts with the path of its own cli.js, which needs no shell on Windows.
const npmCli = process.env.npm_execpath
if (!npmCli) {
  console.error('run it through npm: npm run check:router-version')
  process.exit(1)
}

async function main() {
  const res = await fetch('https://registry.npmjs.org/' + name.replace('/', '%2f') + '/' + version)
  if (res.status === 404) return 'new'
  if (!res.ok) throw new Error('npm answered ' + res.status + ' for ' + name + '@' + version)

  // the repository's .npmrc leaves out releases younger than 7 days
  const published = '--diff=' + name + '@' + version
  const built = '--diff=' + path.join(root, 'dist', 'node_modules', 'router')
  const args = [npmCli, 'diff', '--min-release-age=0', published, built]
  const diff = execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8' }).trim()
  if (diff === '') return 'published'

  console.error(diff)
  throw new Error(name + '@' + version + ' is on npm with other content: raise the version in src/router/package.json')
}

main().then(console.log, (err) => {
  console.error(err.message)
  process.exitCode = 1
})
