'use strict'

// Compiles src/ into lib/ (what the tests run against), and copies the vendored
// packages' licences next to their code. Plain Node, so it works on Windows too.
//
//   node scripts/build.js            lib/ as src/ has it
//   node scripts/build.js --package  lib/ as it is published: see copyRouter()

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

if (process.argv.includes('--package')) copyRouter()

// Monitoring tools (Sentry, Datadog, New Relic and others) find Express 5's
// router by its path, `node_modules/router/`, and its version, and patch it as
// it loads. In lib/router/ they don't see it: no route names, no middleware
// timings, and with Sentry no error reports. So the published package has a
// copy in lib/node_modules/router/, with a package.json, and Express loads that
// one. npm, pnpm and Yarn leave a node_modules folder inside lib/ alone, but
// electron-builder and @electron/packager leave it out of the app they make:
// there Express loads lib/router/, the same code (lib/find-router.js).
//
// It isn't a dependency, `"router": "npm:@abedmurrar/router@..."`, because pnpm
// puts such a package in node_modules/@abedmurrar/router/, where no tool looks.
//
// The tests use lib/router/, because coverage and mutation testing skip every
// node_modules folder; scripts/check-package.js, scripts/framework-apps.js and
// scripts/monitoring-tools.js test the published layout.
function copyRouter() {
  const from = path.join(lib, 'router')
  const to = path.join(lib, 'node_modules', 'router')
  const requires = /\brequire\('(\.{1,2}\/[^']+)'\)/g

  for (const entry of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name.endsWith('.map')) continue
    const file = path.join(entry.parentPath, entry.name)
    const copy = path.join(to, path.relative(from, file))
    // The copy is one folder deeper, for what it requires outside the router.
    const code = fs.readFileSync(file, 'utf8').replace(requires, (call, id) => {
      const inside = path.resolve(path.dirname(file), id).startsWith(from + path.sep)
      return inside ? call : "require('../" + id + "')"
    })
    fs.mkdirSync(path.dirname(copy), { recursive: true })
    fs.writeFileSync(copy, code)
  }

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

  // Express's own files get every module of the router from the same copy.
  const modules = new Set()
  for (const name of fs.readdirSync(lib)) {
    if (!name.endsWith('.js')) continue
    const file = path.join(lib, name)
    const code = fs.readFileSync(file, 'utf8')
    const updated = code.replace(/\brequire\('\.\/(router(?:\/[^']+)?)'\)/g, (_call, id) => {
      modules.add(id)
      return "require('./find-router')['" + id + "']"
    })
    if (updated !== code) fs.writeFileSync(file, updated)
  }

  // Each path is written out, so that bundlers find the files.
  const load = (folder) =>
    Array.from(modules, (id) => "  exports['" + id + "'] = require('" + folder + id + "')\n").join('')
  fs.writeFileSync(
    path.join(lib, 'find-router.js'),
    "'use strict'\n\n" +
      '// The router where monitoring tools look for it, or the same code in ./router\n' +
      '// when a packager left out the node_modules folder (made by scripts/build.js).\n' +
      'try {\n' +
      load('./node_modules/') +
      '} catch (err) {\n' +
      "  if (err.code !== 'MODULE_NOT_FOUND') throw err\n" +
      load('./') +
      '}\n'
  )
}
