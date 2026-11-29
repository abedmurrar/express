'use strict'

// Fails when code points at upstream Express where it should point at this
// fork: an expressjs.com link, or a github.com/expressjs/express link that
// isn't a citation. Citations stay upstream (ROADMAP.md, "Update every project
// URL to the fork"): issues, pull requests, commits, discussions, advisories,
// compares, release tags, and files at a fixed commit or tag.
//
// Code only: the tracked .js, .ts, .mjs, .cjs, .mts and .cts files, outside
// research/ and docs/ (the docs credit expressjs.com on purpose, as their
// CC BY 4.0 licence asks). Plain Node, so it runs on every system in CI.

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

const CODE = /\.(js|ts|mjs|cjs|mts|cts)$/
const SKIP = /^(research|docs|node_modules)\//
const UPSTREAM = /https?:\/\/(?:www\.)?(?:expressjs\.com|github\.com\/expressjs\/express)\b[^\s'"`)>\]}]*/g
const CITATION =
  /^https?:\/\/github\.com\/expressjs\/express\/(?:issues|pull|commit|discussions|security\/advisories|compare|releases\/tag)\/|^https?:\/\/github\.com\/expressjs\/express\/(?:blob|tree)\/(?:[0-9a-f]{7,40}|v?\d+\.\d+\.\d+)\//

function check(files, read) {
  const found = []
  for (const file of files) {
    if (!CODE.test(file) || SKIP.test(file)) continue
    const lines = read(file).split('\n')
    for (let i = 0; i < lines.length; i++) {
      for (const url of lines[i].match(UPSTREAM) || []) {
        if (!CITATION.test(url)) found.push(file + ':' + (i + 1) + ': ' + url)
      }
    }
  }
  return found
}

module.exports = { check }

if (require.main === module) {
  const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  const found = check(files, function (file) {
    return fs.readFileSync(path.join(root, file), 'utf8')
  })

  if (found.length > 0) {
    console.error('Upstream links in code (point them at the fork, or cite an issue, PR or commit):')
    for (const line of found) console.error('  ' + line)
    process.exit(1)
  }

  console.log('No upstream links in code apart from citations.')
}
