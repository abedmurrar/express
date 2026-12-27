'use strict'

// Compiles src/ into lib/ (what the tests run against), and copies the vendored
// packages' licences next to their code. Plain Node, so it works on Windows too.
//
//   node scripts/build.js            lib/ as src/ has it
//   node scripts/build.js --package  also the packages to publish: see stagePackages()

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

if (process.argv.includes('--package')) stagePackages()

// The two packages as they are published, in dist/node_modules/: `express`,
// and `router`, which Express depends on. Monitoring tools (Sentry, Datadog,
// New Relic and others) find Express 5's router by its path,
// `node_modules/router/`, and its version, and patch it as it loads. In
// lib/router/ they don't see it: no route names, no middleware timings, and
// with Sentry no error reports. As a dependency it is where they look, and
// tools that copy installed packages (electron-builder) copy it.
//
// The repository keeps the router in lib/router/, which the tests load, so
// installing the repository needs no published router. scripts/check-package.js,
// scripts/framework-apps.js, scripts/monitoring-tools.js and
// scripts/ecosystem-suites.js test the staged packages.
function stagePackages() {
  const dist = path.join(root, 'dist')
  const modules = path.join(dist, 'node_modules')
  fs.rmSync(dist, { recursive: true, force: true })

  const inside = (file, dir) => file === dir || file.startsWith(dir + '/')

  // Where a file of lib/ goes in each package, or undefined. The router has
  // its own copy of the modules it shares with Express.
  const packages = {
    express: (file) => (inside(file, 'router') || inside(file, 'path-to-regexp') ? undefined : 'lib/' + file),
    router: (file) => {
      if (inside(file, 'router')) return file.slice('router/'.length)
      return ['parseurl', 'path-to-regexp', 'error-code', 'error-code.js'].some((shared) => inside(file, shared))
        ? 'lib/' + file
        : undefined
    }
  }

  const files = fs
    .readdirSync(lib, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.map'))
    .map((entry) => path.relative(lib, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))

  for (const [name, place] of Object.entries(packages)) {
    for (const file of files) {
      const to = place(file)
      if (to === undefined) continue
      const target = path.join(modules, name, to)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      if (!file.endsWith('.js')) {
        fs.copyFileSync(path.join(lib, file), target)
        continue
      }
      // Paths between modules change, and Express's to the router become `router`
      const code = fs.readFileSync(path.join(lib, file), 'utf8')
      const updated = code.replace(/\brequire\('(\.{1,2}\/[^']+)'\)/g, (_call, id) => {
        const required = path.posix.join(path.posix.dirname(file), id)
        const placed = place(required)
        if (placed === undefined) {
          if (name === 'express' && inside(required, 'router')) return "require('" + required + "')"
          throw new Error(name + ': ' + file + ' requires ' + required + ', which is not in the package')
        }
        const relative = path.posix.relative(path.posix.dirname(to), placed)
        return "require('" + (relative.startsWith('.') ? relative : './' + relative) + "')"
      })
      fs.writeFileSync(target, updated)
    }
  }

  const router = JSON.parse(fs.readFileSync(path.join(root, 'src', 'router', 'package.json'), 'utf8'))
  for (const file of ['package.json', 'README.md']) {
    fs.copyFileSync(path.join(root, 'src', 'router', file), path.join(modules, 'router', file))
  }

  for (const file of ['LICENSE', 'Readme.md', 'index.js', 'index.mjs']) {
    fs.copyFileSync(path.join(root, file), path.join(modules, 'express', file))
  }
  fs.cpSync(path.join(root, 'typings'), path.join(modules, 'express', 'typings'), { recursive: true })
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  // `private` keeps the repository itself from being published
  delete manifest.private
  // the exact version, because Express uses files inside it
  manifest.dependencies.router = 'npm:' + router.name + '@' + router.version
  fs.writeFileSync(path.join(modules, 'express', 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
}
