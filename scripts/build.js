'use strict'

// Compiles src/ into lib/ (what the tests run against), and copies the vendored
// packages' licences next to their code. Plain Node, so it works on Windows too.
//
//   node scripts/build.js            lib/ as src/ has it
//   node scripts/build.js --package  lib/ as it is published: see moveRouter()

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

if (process.argv.includes('--package')) moveRouter()

// Monitoring tools (Sentry, Datadog, New Relic and others) find Express 5's
// router by its path, `node_modules/router/`, and its version, and patch it as
// it loads. In lib/router/ they don't see it: no route names, no middleware
// timings, and with Sentry no error reports. So the published package has it in
// lib/node_modules/router/, with a package.json. npm, pnpm and Yarn leave a
// node_modules folder inside lib/ alone, and lib/ requires it by its path, so
// it is no dependency. The tests use lib/router/, because coverage and
// mutation testing skip every node_modules folder; scripts/check-package.js
// and scripts/monitoring-tools.js test the published layout.
function moveRouter() {
  const from = path.join(lib, 'router')
  const to = path.join(lib, 'node_modules', 'router')
  const moved = (file) =>
    file === from || file.startsWith(from + path.sep) ? path.join(to, path.relative(from, file)) : file

  // The relative paths between the router and the rest of lib/ change.
  for (const name of fs.readdirSync(lib, { recursive: true })) {
    if (!name.endsWith('.js')) continue
    const file = path.join(lib, name)
    const code = fs.readFileSync(file, 'utf8')
    const updated = code.replace(/\brequire\('(\.{1,2}\/[^']+)'\)/g, (call, id) => {
      const target = path.resolve(path.dirname(file), id)
      if (moved(file) === file && moved(target) === target) return call
      const relative = path
        .relative(path.dirname(moved(file)), moved(target))
        .split(path.sep)
        .join('/')
      return "require('" + (relative.startsWith('.') ? relative : './' + relative) + "')"
    })
    if (updated !== code) fs.writeFileSync(file, updated)
  }

  fs.mkdirSync(path.dirname(to))
  fs.renameSync(from, to)

  // The version is the router release src/router/ follows (VENDORED.md).
  const manifest = {
    name: 'router',
    version: '2.3.0',
    private: true,
    description: "Express's own copy of router, changed: see VENDORED.md in its repository",
    license: 'MIT',
    main: 'index.js'
  }
  fs.writeFileSync(path.join(to, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
}
