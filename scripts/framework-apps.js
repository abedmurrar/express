'use strict'

// Runs an app of each framework that is built on Express (NestJS, the MCP SDK,
// Apollo Server, tRPC, express-ws), one with Socket.IO on its server, and one
// behind the AWS Lambda adapters (serverless-http, serverless-express), on
// Express 5.3.0 and on this repository's package, and fails if any status,
// header or body differs. They use more of Express than an app does: NestJS
// reads the router's stack and options, express-ws adds methods to routers,
// and Socket.IO runs middleware on a response that isn't Node's. One is an app
// under Jest, with faked timers, spies and mocks. Two render a page with each
// of eight view engines, and run 28 middleware packages, each in an app of its
// own. The last one has Express's parts on connect, polka and Fastify, other
// frameworks inside an Express app, and requests that no server made.
//
// Then runs an app of Express alone under Bun, under Deno, and on Node.js as one
// file that esbuild made of it.
//
//   npm run test:frameworks

const assert = require('node:assert')
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')

const root = path.join(__dirname, '..')
const source = path.join(root, 'test', 'frameworks')
const major = Number.parseInt(require('../package.json').version, 10)
const APPS = [
  'nest',
  'mcp',
  'apollo',
  'trpc',
  'express-ws',
  'socketio',
  'lambda',
  'jest',
  'engines',
  'middleware',
  'mixed'
]

// npm runs scripts with the path of its own cli.js, which needs no shell on Windows.
const npmCli = process.env.npm_execpath
if (!npmCli) {
  console.error('run it through npm: npm run test:frameworks')
  process.exit(1)
}

// 6.x sends no ETag with `Cache-Control: no-store`, and none with an answer that
// can't become a 304 (MIGRATING-6.md). A line has the method, then the status.
function expectedHere(line) {
  const method = /(?:^|\| )([A-Z]+) /.exec(line)?.[1]
  const status = /(?:\| |"statusCode":)(\d{3})\b/.exec(line)?.[1]
  const can304 = /^(?:GET|HEAD|QUERY)$/.test(method) && /^(?:2..|304)$/.test(status)
  const none = line.includes('"cache-control":"no-store"') || !can304
  return major > 5 && none ? line.replace(/,"etag":"(?:[^"\\]|\\.)*"/, '') : line
}

// Production, so an error page has no stack trace, which names files.
const env = Object.assign({}, process.env, { NODE_ENV: 'production' })

async function run(command, args, cwd) {
  const { stdout } = await promisify(execFile)(command, args, { cwd, env, timeout: 120000 })
  return stdout
}

const node = (args, cwd) => run(process.execPath, args, cwd)

// How to run test/frameworks/runtime.cjs in `folder`, other than with Node.js.
const RUNTIMES = {
  async bun(folder) {
    const bun = path.join(folder, 'node_modules', 'bun')
    // npm left this out (--ignore-scripts): it puts the executable in place
    await node([path.join(bun, 'install.js')], folder)
    return run(path.join(bun, 'bin', 'bun.exe'), ['runtime.cjs'], folder)
  },
  deno: (folder) => node(['node_modules/deno/bin.cjs', 'run', '--allow-all', 'runtime.cjs'], folder),
  async esbuild(folder) {
    const args = ['runtime.cjs', '--bundle', '--platform=node', '--outfile=bundle.cjs']
    await node(['node_modules/esbuild/bin/esbuild', ...args], folder)
    return node(['bundle.cjs'], folder)
  }
}

// The frameworks with `express` as given, also for the ones that depend on it,
// as docs/fork/install.md says to do it.
async function install(folder, express) {
  // the same times, which the ETag of a file is made from
  fs.cpSync(source, folder, { recursive: true, preserveTimestamps: true })
  const manifest = require(path.join(source, 'package.json'))
  const dependencies = Object.assign({ express }, manifest.dependencies)
  fs.writeFileSync(
    path.join(folder, 'package.json'),
    JSON.stringify({ private: true, dependencies, overrides: { express: '$express' } })
  )
  await node([npmCli, 'install', '--ignore-scripts', '--no-audit', '--no-fund'], folder)
}

async function main() {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'express-frameworks-'))
  const original = path.join(project, 'original')
  const fork = path.join(project, 'fork')
  try {
    const packed = await node([npmCli, 'pack', '--json', '--pack-destination', project], root)
    // npm 11 prints a list, npm 12 an object with the package's name as its key
    const [{ filename }] = Object.values(JSON.parse(packed))
    await Promise.all([install(original, '5.3.0'), install(fork, 'file:../' + filename)])
    for (const app of [...APPS, ...Object.keys(RUNTIMES)]) {
      const start = RUNTIMES[app] ?? ((folder) => node(['run.cjs', app], folder))
      const [expected, actual] = await Promise.all(
        [original, fork].map(async (folder) => JSON.parse((await start(folder)).trim()))
      )
      assert.deepStrictEqual(actual, expected.map(expectedHere))
      console.log('ok: ' + app + ', the same ' + expected.length + ' answers')
    }
  } finally {
    fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 })
  }
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
