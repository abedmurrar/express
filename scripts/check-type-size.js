'use strict'

// Fails when the published type declarations grow past a budget, so they
// can't bloat unnoticed. It counts what `npm pack` would publish, so a new
// declaration file counts as soon as package.json `files` lets it in.
//
// The budget is about 20% above the size when it was set (62,551 bytes). Raise
// it on purpose, in the same PR as the growth, and say why.

const { execFileSync } = require('node:child_process')
const path = require('node:path')

// 6.x raised it from 75,000 to 80,000 (#160): method()'s types, and the
// helpers 6.x removed, still declared (deprecated) so types from
// @types/express fit ours. Then to 81,000 (#162): RouteParameters reading
// all of the path syntax. Then to 83,000 (#204): method() takes any letter
// case, as it does at run time (`AnyCaseHttpMethod`, 1,250 bytes). Then to
// 84,000: a route's parameters keep their types behind a middleware (0.6 KB).
const LIMIT = 84000

const root = path.join(__dirname, '..')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const pack = JSON.parse(
  execFileSync(npm, ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32'
  })
)
const files = pack[0].files.filter(function (file) {
  return /\.d\.[cm]?ts$/.test(file.path)
})
const total = files.reduce(function (sum, file) {
  return sum + file.size
}, 0)

files.forEach(function (file) {
  console.log(String(file.size).padStart(8) + '  ' + file.path)
})
console.log(String(total).padStart(8) + '  total (budget ' + LIMIT + ' bytes)')

if (files.length === 0) {
  console.error('no type declarations in the package')
  process.exitCode = 1
} else if (total > LIMIT) {
  console.error('the type declarations are ' + (total - LIMIT) + ' bytes over budget')
  process.exitCode = 1
}
