'use strict'

// Checks the package as it would be published: packs it, installs the tarball
// in an empty project (so only `dependencies` are there), and checks the file
// list, require and import, a small app and the types. The test suite runs on
// the repository, where every file and every devDependency is present.
//
//   npm run test:package

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const { isBuiltin } = require('node:module')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..')

// npm runs scripts with the path of its own cli.js, which needs no shell on Windows.
const npmCli = process.env.npm_execpath
if (!npmCli) {
  console.error('run it through npm: npm run test:package')
  process.exit(1)
}

function npm(args, cwd) {
  return execFileSync(process.execPath, [npmCli].concat(args), { cwd: cwd, encoding: 'utf8' })
}

function files(dir) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(function (entry) {
      return entry.isFile()
    })
    .map(function (entry) {
      return path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')
    })
}

// Every source file compiled, every licence, the entries and the types; nothing
// else. Four packages are there twice, for monitoring tools and for packagers, and
// so are Express's own files, for pnpm (scripts/build.js).
const TWICE = ['body-parser', 'etag', 'finalhandler', 'router']
const OWN = ['application', 'express', 'request', 'response', 'utils', 'view']

function expectedFiles() {
  const compiled = files(path.join(root, 'src'))
    .filter(function (file) {
      return !file.endsWith('.d.ts')
    })
    .map(function (file) {
      return 'lib/' + file.replace(/\.ts$/, '.js')
    })
  const copied = TWICE.flatMap(function (name) {
    return compiled
      .filter(function (file) {
        return file.startsWith('lib/' + name + '/')
      })
      .map(function (file) {
        return file.replace('lib/', 'lib/node_modules/')
      })
      .concat('lib/node_modules/' + name + '/package.json')
  })
  return ['LICENSE', 'Readme.md', 'index.js', 'index.mjs', 'package.json']
    .concat(
      compiled,
      copied,
      'lib/find-packages.js',
      ['index.js', 'package.json'].concat(OWN.map((name) => 'lib/' + name + '.js')).map(function (file) {
        return 'lib/node_modules/express/' + file
      }),
      files(path.join(root, 'typings')).map(function (file) {
        return 'typings/' + file
      })
    )
    .sort()
}

// The app the two module systems run. Written to the project as check.cjs and
// check.mjs, with a header that loads Express the way each one does.
const APP = `
async function main() {
  const http = require('node:http')
  assert.strictEqual(express, require('express'))
  assert.strictEqual(require('express/index'), express)
  assert.strictEqual(require('express/index.js'), express)
  assert.strictEqual(require('express/lib/express'), express)
  assert.strictEqual(require('express/lib/express.js'), express)
  assert.strictEqual(require('express/package.json').name, '@abedmurrar/express')
  const loaded = Object.keys(require.cache).map((file) => file.split(/[\\\\/]/).slice(-4).join('/'))
  for (const name of twice) {
    const copies = loaded.filter((file) => file.endsWith('/' + name + '/index.js'))
    assert.deepStrictEqual(copies, [folder + '/' + name + '/index.js'])
  }
  // Express's own files: the copies in a folder that isn't named express, or none
  const own = Object.keys(require.cache).filter((file) => /lib[\\\\/]node_modules[\\\\/]express[\\\\/]/.test(file))
  assert.strictEqual(own.length, ownCopies)
  assert.strictEqual(require('express/lib/application'), express.application)
  assert.strictEqual(require('express/lib/request'), express.request)
  assert.strictEqual(require('express/lib/response'), express.response)
  for (const file of libFiles) require('express/' + file)
  for (const name of ['application', 'request', 'response', 'Route', 'Router', 'json', 'raw', 'text', 'urlencoded', 'static']) {
    assert.ok(named[name], 'missing export: ' + name)
    assert.strictEqual(named[name], express[name])
  }

  const app = express()
  app.set('env', 'test') // no stack of the error below on stderr
  const router = new express.Router()
  router.get('/:id', (req, res) => res.json({ id: req.params.id, query: req.query }))
  app.use('/users', router)
  app.post('/body', express.json(), (req, res) => res.status(201).json(req.body))
  app.use('/static', express.static(__dirname))
  app.get('/file', (req, res) => res.sendFile('file.txt', { root: __dirname }))
  app.get('/throw', () => { throw new Error('boom') })

  const server = http.createServer(app).listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  const get = async (path, options) => {
    const res = await fetch(url + path, options)
    return [res.status, res.headers.get('content-type'), await res.text()]
  }
  try {
    const json = 'application/json; charset=utf-8'
    const html = 'text/html; charset=utf-8'
    const text = 'text/plain; charset=utf-8'
    assert.deepStrictEqual(await get('/users/7?a=1&b=2'), [200, json, '{"id":"7","query":{"a":"1","b":"2"}}'])
    const post = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":[1]}' }
    assert.deepStrictEqual(await get('/body', post), [201, json, '{"a":[1]}'])
    assert.deepStrictEqual(await get('/static/file.txt'), [200, text, 'hello'])
    assert.deepStrictEqual(await get('/file'), [200, text, 'hello'])
    const missing = await get('/missing')
    assert.deepStrictEqual(missing.slice(0, 2), [404, html])
    assert.match(missing[2], /Cannot GET \\/missing/)
    assert.strictEqual((await get('/throw'))[0], 500)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
`

const HEADERS = {
  'check.cjs': "const assert = require('node:assert')\nconst express = require('express')\nconst named = express\n",
  'check.mjs': [
    "import assert from 'node:assert'",
    "import { createRequire } from 'node:module'",
    "import express, * as named from 'express'",
    'const require = createRequire(import.meta.url)',
    'const __dirname = import.meta.dirname',
    ''
  ].join('\n')
}

// Compiled by this repository's tsc, against the installed declarations.
const TYPES = `
import express, { type Request, type Response, type Router, json } from 'express'

const app = express()
const router: Router = express.Router()
router.get('/:id', (req: Request, res: Response) => {
  res.json({ id: req.params.id })
})
app.use('/users', json(), router)
// @ts-expect-error a status is a number
app.get('/', (_req, res) => res.status('200'))
`

const TSCONFIG = {
  compilerOptions: {
    module: 'nodenext',
    target: 'es2022',
    lib: ['es2022'],
    types: ['node'],
    typeRoots: [path.join(root, 'node_modules', '@types')],
    strict: true,
    noEmit: true
  },
  files: ['types.cts', 'types.mts']
}

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'express-package-'))

function write(name, content) {
  fs.writeFileSync(path.join(project, name), content)
}

function run(label, args) {
  execFileSync(process.execPath, args, { cwd: project, stdio: 'inherit' })
  console.log('ok: ' + label)
}

try {
  // npm 11 prints a list, npm 12 an object with the package's name as its key
  const [{ filename: tarball }] = Object.values(
    JSON.parse(npm(['pack', '--json', '--pack-destination', project], root))
  )

  // The release-age window applies to what an install gets here too.
  fs.copyFileSync(path.join(root, '.npmrc'), path.join(project, '.npmrc'))
  // installed under the name `express`, as the docs say to install it
  // (express@npm:@abedmurrar/express), so require('express') and the
  // middleware that requires it get the fork
  write(
    'package.json',
    JSON.stringify({ name: 'express-package-check', private: true, dependencies: { express: 'file:./' + tarball } })
  )
  npm(['install', '--no-audit', '--no-fund'], project)

  const installed = path.join(project, 'node_modules', 'express')
  const packed = files(installed)
    .filter(function (file) {
      return !file.startsWith('node_modules/')
    })
    .sort()
  assert.deepStrictEqual(packed, expectedFiles())
  console.log('ok: ' + packed.length + ' files, the expected list')

  const libFiles = packed.filter(function (file) {
    return /^lib\/.*\.js$/.test(file)
  })

  // An undeclared package can still load, when another dependency brings it in.
  const required = new Set()
  libFiles.forEach(function (file) {
    const code = fs.readFileSync(path.join(installed, file), 'utf8')
    for (const match of code.matchAll(/^(?:var|const) .*\brequire\(["']([^."'][^"']*)["']\)/gm)) {
      if (!isBuiltin(match[1])) required.add(match[1])
    }
  })
  const { dependencies } = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'))
  assert.deepStrictEqual(Array.from(required).sort(), Object.keys(dependencies).sort())
  console.log('ok: ' + required.size + ' packages required, each a dependency')

  // Node lets no app load a node_modules path through "exports": these are
  // loaded by lib/express.js, as in Express 5.3.0, where they aren't in lib/.
  const reachable = libFiles.filter(function (file) {
    return !file.startsWith('lib/node_modules/')
  })

  write('file.txt', 'hello')
  function runApp(folder, label, ownCopies) {
    const values = Object.entries({ libFiles: reachable, twice: TWICE, folder, ownCopies }).map(function (entry) {
      return 'const ' + entry[0] + ' = ' + JSON.stringify(entry[1]) + '\n'
    })
    Object.keys(HEADERS).forEach(function (name) {
      write(name, HEADERS[name] + values.join('') + APP)
      run(name + label + ' (Node ' + process.version + ')', [name])
    })
  }
  runApp('lib/node_modules', '', 0)

  write('tsconfig.json', JSON.stringify(TSCONFIG))
  write('types.cts', TYPES)
  write('types.mts', TYPES)
  run('types', [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'])

  // pnpm's layout: a folder with the package's real name, and a link to it
  const scoped = path.join(project, 'node_modules', '@abedmurrar', 'express')
  fs.mkdirSync(path.dirname(scoped))
  fs.renameSync(installed, scoped)
  fs.symlinkSync(scoped, installed, 'junction')
  runApp('lib/node_modules', " in pnpm's layout", OWN.length + 1)

  // What electron-builder and @electron/packager leave of the package.
  fs.rmSync(path.join(scoped, 'lib', 'node_modules'), { recursive: true })
  runApp('express/lib', " in pnpm's layout, without the node_modules folder in lib", 0)
  fs.unlinkSync(installed)
  fs.renameSync(scoped, installed)
  runApp('express/lib', ' without the node_modules folder in lib', 0)
} finally {
  fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 })
}
