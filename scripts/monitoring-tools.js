'use strict'

// Runs an app under monitoring tools (Sentry, Datadog, New Relic, Elastic,
// OpenTelemetry) and two that block attacks (Datadog's protection, Aikido's
// firewall), on Express 5.3.0 and on this repository's package, and fails if they
// record anything else (route names, middleware, errors) or let another attack
// through. The tools patch Express by
// file path and version, so this uses the package as it would be published
// (scripts/build.js --package), installed under the name `express`, by npm and
// in the layout that pnpm gives it.
//
//   npm run test:monitoring

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..')
const major = Number.parseInt(require('../package.json').version, 10)
// Elastic, Aikido and OpenTelemetry's Express instrumentation support Express 4 and 5 only.
const TOOLS = [
  'sentry',
  'datadog',
  'datadog-protection',
  'datadog-code-security',
  'newrelic',
  ...(major < 6 ? ['elastic', 'aikido', 'opentelemetry'] : [])
]

// What 5.3.0 has to show under each tool, so a tool that sees nothing on
// either (a new version of it, say) doesn't pass.
const SEEN = {
  sentry: ['error thrown in GET /thrown/:x', 'span GET /api/users/:id route /api/users/:id'],
  datadog: [/^express\.request GET \/two\/:x route \/two\/:x error 0, router\.middleware logger /],
  'datadog-protection': [
    'response POST /attack/json 403',
    'response POST /attack/form 403',
    'response POST /attack/text 403',
    'response POST /attack/use 403',
    /^response GET \/attack\/query\S* 403$/,
    /^response GET \/attack\/param\/\S* 403$/,
    'response POST /api/items 201'
  ],
  'datadog-code-security': [
    /^weakness PATH_TRAVERSAL in app\.cjs at POST \/attack\/json$/,
    /^weakness PATH_TRAVERSAL in app\.cjs at POST \/attack\/form$/,
    /^weakness PATH_TRAVERSAL in app\.cjs at POST \/attack\/text$/
  ],
  newrelic: [/^WebTransaction\/Expressjs\/GET\/\/thrown\/:x 500 errors thrown .*\/Expressjs\/logger /],
  elastic: [
    'transaction GET /api/users/:id HTTP 2xx',
    'error unhandled thrown in GET /unhandled/thrown/:x',
    'error unhandled rejected in GET /unhandled/rejected/:x'
  ],
  // the error of the read it blocked
  aikido: [
    'response POST /attack/json 500',
    'response POST /attack/form 500',
    'response POST /attack/text 500',
    'response POST /attack/use 500',
    /^response GET \/attack\/query\S* 500$/,
    /^response GET \/attack\/param\/\S* 500$/
  ],
  opentelemetry: ['span GET /api/users/:id route /api/users/:id']
}

// How each tool's documentation starts it for an app that uses `import`.
const HOOKS = {
  sentry: [],
  datadog: ['--import', 'dd-trace/register.js'],
  'datadog-protection': ['--import', 'dd-trace/register.js'],
  'datadog-code-security': ['--import', 'dd-trace/register.js'],
  newrelic: ['--import', 'newrelic/esm-loader.mjs'],
  elastic: ['--experimental-loader', 'elastic-apm-node/loader.mjs'],
  aikido: ['-r', '@aikidosec/firewall/instrument'],
  opentelemetry: ['--experimental-loader', '@opentelemetry/instrumentation/hook.mjs']
}

// npm runs scripts with the path of its own cli.js, which needs no shell on Windows.
const npmCli = process.env.npm_execpath
if (!npmCli) {
  console.error('run it through npm: npm run test:monitoring')
  process.exit(1)
}

function npm(args, cwd) {
  return execFileSync(process.execPath, [npmCli].concat(args), { cwd: cwd, encoding: 'utf8' })
}

function install(folder, spec) {
  fs.mkdirSync(folder)
  fs.writeFileSync(
    path.join(folder, 'package.json'),
    JSON.stringify({ private: true, dependencies: { express: spec } })
  )
  npm(['install', '--ignore-scripts', '--no-audit', '--no-fund'], folder)
  fs.copyFileSync(path.join(root, 'test', 'monitoring', 'app.mjs'), path.join(folder, 'app.mjs'))
}

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'express-monitoring-'))

function record(tool, folder, how) {
  const args = ['-r', './local-only.cjs']
  if (how === 'import') {
    args.push(...HOOKS[tool], '--import', './preload.mjs', path.join(folder, 'app.mjs'), tool)
  } else {
    args.push('run.cjs', tool, path.join(project, folder))
    if (how === 'subscribe') args.push('subscribe')
  }
  const env = { ...process.env, AIKIDO_BLOCK: 'true' }
  const out = execFileSync(process.execPath, args, { cwd: project, encoding: 'utf8', env, timeout: 60000 })
  // A layer has a `path` here, as in router 2.2.0; 2.3.0 has none.
  // OpenTelemetry adds it to a handler's name: `request handler - /users/:id`.
  return JSON.parse(out.trim().split('\n').at(-1)).map((line) => line.replace(/^(span request handler) - \S+/, '$1'))
}

try {
  fs.cpSync(path.join(root, 'test', 'monitoring'), project, { recursive: true })
  // OpenTelemetry's SDK allows an older @opentelemetry/api than its instrumentations need
  npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps'], project)
  // npm 11 prints a list, npm 12 an object with the package's name as its key
  const [{ filename: tarball }] = Object.values(
    JSON.parse(npm(['pack', '--json', '--pack-destination', project], root))
  )
  install(path.join(project, 'original'), '5.3.0')
  install(path.join(project, 'fork'), 'file:../' + tarball)

  // pnpm keeps the package in a folder with its real name, and links to it
  fs.cpSync(path.join(project, 'fork'), path.join(project, 'pnpm'), { recursive: true })
  const modules = path.join(project, 'pnpm', 'node_modules')
  fs.mkdirSync(path.join(modules, '@abedmurrar'))
  fs.renameSync(path.join(modules, 'express'), path.join(modules, '@abedmurrar', 'express'))
  fs.symlinkSync(path.join(modules, '@abedmurrar', 'express'), path.join(modules, 'express'), 'junction')

  for (const tool of TOOLS) {
    // `subscribe`: with a subscriber to Express's own tracing channel as well
    for (const how of ['require', 'subscribe', 'import']) {
      const original = record(tool, 'original', how)
      for (const line of SEEN[tool]) {
        assert.ok(
          original.some((seen) => (typeof line === 'string' ? seen === line : line.test(seen))),
          tool + ' does not show on 5.3.0: ' + line
        )
      }
      assert.deepStrictEqual(record(tool, 'fork', how), original)
      if (how !== 'subscribe') assert.deepStrictEqual(record(tool, 'pnpm', how), original)
      console.log('ok: ' + tool + ' (' + how + '), the same ' + original.length + ' lines')
    }
  }
} finally {
  fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 })
}
