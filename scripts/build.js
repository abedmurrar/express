'use strict'

// Compiles src/ into lib/ (what is published and what the tests run against),
// and copies the vendored packages' licences next to their code. Plain Node,
// so it works on Windows too.

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const lib = path.join(root, 'lib')

fs.rmSync(lib, { recursive: true, force: true })
execFileSync(
  process.execPath,
  [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.build.json'],
  { cwd: root, stdio: 'inherit' }
)

for (const dir of [
  'accepts',
  'body-parser',
  'bytes',
  'content-disposition',
  'content-type',
  'cookie',
  'cookie-signature',
  'encodeurl',
  'escape-html',
  'etag',
  'finalhandler',
  'forwarded',
  'fresh',
  'ipaddr',
  'media-typer',
  'mime-types',
  'negotiator',
  'on-finished',
  'parseurl',
  'path-to-regexp',
  'proxy-addr',
  'qs',
  'range-parser',
  'raw-body',
  'router',
  'send',
  'serve-static',
  'statuses',
  'type-is',
  'vary'
]) {
  fs.copyFileSync(path.join(root, 'src', dir, 'LICENSE'), path.join(lib, dir, 'LICENSE'))
}

// statuses loads its code list with require('./codes.json'), which tsc doesn't copy
fs.copyFileSync(path.join(root, 'src', 'statuses', 'codes.json'), path.join(lib, 'statuses', 'codes.json'))
