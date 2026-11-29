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

var { execFileSync } = require('node:child_process')
var fs = require('node:fs')
var path = require('node:path')

var root = path.join(__dirname, '..')

var CODE = /\.(js|ts|mjs|cjs|mts|cts)$/
var SKIP = /^(research|docs|node_modules)\//
var UPSTREAM = /https?:\/\/(?:www\.)?(?:expressjs\.com|github\.com\/expressjs\/express)\b[^\s'"`)>\]}]*/g
var CITATION =
  /^https?:\/\/github\.com\/expressjs\/express\/(?:issues|pull|commit|discussions|security\/advisories|compare|releases\/tag)\/|^https?:\/\/github\.com\/expressjs\/express\/(?:blob|tree)\/(?:[0-9a-f]{7,40}|v?\d+\.\d+\.\d+)\//

function check(files, read) {
  var found = []
  for (var file of files) {
    if (!CODE.test(file) || SKIP.test(file)) continue
    var lines = read(file).split('\n')
    for (var i = 0; i < lines.length; i++) {
      for (var url of lines[i].match(UPSTREAM) || []) {
        if (!CITATION.test(url)) found.push(file + ':' + (i + 1) + ': ' + url)
      }
    }
  }
  return found
}

module.exports = { check }

if (require.main === module) {
  var files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  var found = check(files, function (file) {
    return fs.readFileSync(path.join(root, file), 'utf8')
  })

  if (found.length > 0) {
    console.error('Upstream links in code (point them at the fork, or cite an issue, PR or commit):')
    for (var line of found) console.error('  ' + line)
    process.exit(1)
  }

  console.log('No upstream links in code apart from citations.')
}
