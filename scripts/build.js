'use strict'

// Compiles src/ into lib/ (what the tests run against), and copies the vendored
// packages' licences next to their code. Plain Node, so it works on Windows too.
//
//   node scripts/build.js            lib/ as src/ has it
//   node scripts/build.js --package  lib/ as it is published: see copyPackages()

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

// The packages that monitoring and security tools patch, with the version each
// follows (VENDORED.md), which the tools check.
const PATCHED = {
  // route names, middleware and errors: Sentry, Datadog, New Relic and others
  router: '2.3.0',
  // bodies, which Datadog's protection searches for attacks
  'body-parser': '2.4.0',
  // errors that no error handler took: Elastic
  finalhandler: '2.1.1',
  // the SHA-1 of a body, which Datadog and Contrast report as a weak hash anywhere else
  etag: '1.8.1'
}

if (process.argv.includes('--package')) copyPackages()

// The tools find a package by its path, such as `node_modules/router/`, and its
// version, and patch it as it loads. In lib/router/ they don't see it: no route
// names, no middleware timings, and with Sentry no error reports. So the
// published package has a copy of each of these in lib/node_modules/, with a
// package.json, and Express loads that one. npm, pnpm and Yarn leave a
// node_modules folder inside lib/ alone, but electron-builder and
// @electron/packager leave it out of the app they make: there Express loads
// lib/router/ and the others, the same code (lib/find-packages.js).
//
// They aren't dependencies, `"router": "npm:@abedmurrar/router@..."`, because pnpm
// puts such a package in node_modules/@abedmurrar/router/, where no tool looks.
//
// The tests use lib/router/ and the others, because coverage and mutation testing
// skip every node_modules folder; scripts/check-package.js,
// scripts/framework-apps.js and scripts/monitoring-tools.js test the published
// layout.
function copyPackages() {
  const requires = /\brequire\('(\.{1,2}\/[^']+)'\)/g

  // Every file gets the modules of these packages from the same copy: Express's
  // own files, and the packages that use another, as send uses etag.
  const modules = new Set()
  for (const entry of fs.readdirSync(lib, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue
    const file = path.join(entry.parentPath, entry.name)
    const [own] = path.relative(lib, file).split(path.sep)
    const code = fs.readFileSync(file, 'utf8')
    const updated = code.replace(requires, (call, id) => {
      const wanted = path.relative(lib, path.resolve(path.dirname(file), id)).replaceAll(path.sep, '/')
      const [name] = wanted.split('/')
      if (name === own || !Object.hasOwn(PATCHED, name)) return call
      modules.add(wanted)
      const up = path.relative(path.dirname(file), lib).replaceAll(path.sep, '/') || '.'
      return `require('${up}/find-packages')['${wanted}']`
    })
    if (updated !== code) fs.writeFileSync(file, updated)
  }

  for (const [name, version] of Object.entries(PATCHED)) {
    const from = path.join(lib, name)
    const to = path.join(lib, 'node_modules', name)
    for (const entry of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.name.endsWith('.map')) continue
      const file = path.join(entry.parentPath, entry.name)
      const copy = path.join(to, path.relative(from, file))
      // The copy is one folder deeper, for what it requires outside its package.
      const code = fs.readFileSync(file, 'utf8').replace(requires, (call, id) => {
        const inside = path.resolve(path.dirname(file), id).startsWith(from + path.sep)
        return inside ? call : "require('../" + id + "')"
      })
      fs.mkdirSync(path.dirname(copy), { recursive: true })
      fs.writeFileSync(copy, code)
    }

    const manifest = {
      name,
      version,
      private: true,
      description: "Express's own copy of " + name + ', changed: see VENDORED.md in its repository',
      license: 'MIT',
      main: 'index.js'
    }
    fs.writeFileSync(path.join(to, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  }

  // Each path is written out, so that bundlers find the files. A getter, so a
  // package loads when a file asks for it, as with a plain require(): one of
  // them may load a file of Express that needs another.
  const getters = Array.from(
    modules,
    (id) =>
      `  get '${id}'() {\n` +
      '    try {\n' +
      `      return require('./node_modules/${id}')\n` +
      '    } catch (err) {\n' +
      "      if (err.code !== 'MODULE_NOT_FOUND') throw err\n" +
      `      return require('./${id}')\n` +
      '    }\n' +
      '  }'
  )
  fs.writeFileSync(
    path.join(lib, 'find-packages.js'),
    "'use strict'\n\n" +
      '// The packages where monitoring tools look for them, or the same code in this\n' +
      '// folder when a packager left out node_modules (made by scripts/build.js).\n' +
      'module.exports = {\n' +
      getters.join(',\n') +
      '\n}\n'
  )
}
