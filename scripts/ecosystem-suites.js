'use strict'

// Runs the own test suites of community middleware that test against Express,
// once with `express` pointing at the original Express 5.3.0 and once at this
// repository, and fails if any test that passes on 5.3.0 fails here. Some of
// these suites were written for Express 4, so tests that fail on 5.3.0 too are
// reported but not counted against us.
//
//   node scripts/ecosystem-suites.js [package ...]
//
// With --apps, the same for applications and servers built on Express 5, each
// at the release named below. They take longer, so they run weekly and by hand.
//
//   node scripts/ecosystem-suites.js --apps [app ...]

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
// Outside the repo, so no config file of ours (.mocharc.yml, package.json,
// biome.json) is found by the suites' own tools looking in parent folders.
const cache = process.env.ECOSYSTEM_CACHE || path.join(os.homedir(), '.cache', 'express-fork-ecosystem')
const baseline = path.join(root, 'node_modules', 'express-baseline')

// Each suite runs at the release tag for the installed version, with the
// package's own test command minus lint and coverage and with a JSON reporter.
// runner: mocha, jest or vitest; args: the runner's arguments; before: a setup
// command run once after checkout; pretest: one run before every suite run;
// lockfile: install with `npm ci` from the package's own lock file.
const PACKAGES = {
  cors: { repo: 'expressjs/cors', runner: 'mocha', args: ['--require', 'test/support/env'] },
  'express-session': {
    repo: 'expressjs/session',
    runner: 'mocha',
    before: ['sh', ['./test/support/gencert.sh']],
    args: ['--require', 'test/support/env', '--check-leaks', '--no-exit', 'test/']
  },
  multer: { repo: 'expressjs/multer', runner: 'mocha', args: ['--exit', '--check-leaks', 'test/'] },
  'express-rate-limit': { repo: 'express-rate-limit/express-rate-limit', runner: 'jest', args: [] },
  'http-proxy-middleware': { repo: 'chimurai/http-proxy-middleware', runner: 'vitest', args: [] },
  'express-basic-auth': { repo: 'LionC/express-basic-auth', runner: 'mocha', args: ['test.js'] },
  // Its tests need the versions in its lock file (js-yaml 3, TypeScript 5.8).
  // ts-node only strips types here: this repository ships its own, which, like
  // @types/express-serve-static-core 5.1, its sources don't compile against
  // (its lock file has 5.0), and this suite compares runtime behaviour.
  'express-openapi-validator': {
    repo: 'cdimascio/express-openapi-validator',
    runner: 'mocha',
    lockfile: true,
    // Three of its tests race, on Express 5.3.0 as often as here. Two send a file
    // to a server that answers without reading it and closes (write EPIPE). One
    // sends a file before supertest listens for the answer: when that comes
    // first, the test times out and its server stays open, so without --exit
    // mocha never ends (5% of 915 runs on 5.3.0 on a busy runner, 6% of 883
    // here). A test that fails because of Express fails each time.
    args: [
      '--retries',
      '2',
      '--exit',
      '--require',
      'source-map-support/register',
      '--require',
      'ts-node/register/transpile-only',
      '--files',
      '--recursive',
      'test/**/*.spec.ts',
      'test/*.spec.ts'
    ]
  },
  'express-fileupload': {
    repo: 'richardgirges/express-fileupload',
    runner: 'mocha',
    // Some tests move the generated fixtures away, so they are made again before each run.
    pretest: ['node', ['test/pretests.js']],
    args: ['test/**/*.spec.js']
  },
  'express-mongo-sanitize': { repo: 'fiznool/express-mongo-sanitize', runner: 'mocha', args: ['test.js'] },
  // Two of its tests proxy to https://github.com; they are left out so a
  // network error can't fail the job. The test of the same name that proxies
  // to a local server still runs.
  'express-http-proxy': {
    repo: 'villadora/express-http-proxy',
    runner: 'mocha',
    args: [
      '--recursive',
      '--exit',
      '--grep',
      '(returns a Promise|from github) is able to read and manipulate the response',
      '--invert',
      'test'
    ]
  },
  'express-slow-down': { repo: 'express-rate-limit/express-slow-down', runner: 'jest', args: [] },
  'express-list-endpoints': { repo: 'AlbertoFdzM/express-list-endpoints', runner: 'mocha', args: ['test'] },
  // Mocha 5 reads the option after an unknown one (`--no-config`) as its
  // value unless it starts with a dash, so the file list comes after `--exit`.
  'express-static-gzip': { repo: 'tkoenig89/express-static-gzip', runner: 'mocha', args: ['--exit', 'test/*.spec.js'] },
  'express-xss-sanitizer': { repo: 'AhmedAdelFahim/express-xss-sanitizer', runner: 'mocha', args: ['test'] },
  'express-mung': { repo: 'richardschneider/express-mung', runner: 'mocha', args: ['--exit', 'test'] },
  // Its tests open the docs pages in headless Chrome through puppeteer, which
  // `--ignore-scripts` keeps from downloading a browser: set
  // PUPPETEER_EXECUTABLE_PATH to an installed Chrome (CI uses the runner's).
  // Without one, every test fails on 5.3.0 as well, so none is counted.
  'swagger-ui-express': { repo: 'scottie1984/swagger-ui-express', runner: 'mocha', args: ['test/*.spec.js'] },
  // Its gulpfile sets `global.expect` before running mocha on test/spec.
  hpp: {
    repo: 'analog-nico/hpp',
    runner: 'mocha',
    before: ['sh', ['-c', 'echo "global.expect = require(\'chai\').expect" > test/expect.js']],
    args: ['--require', './test/expect.js', 'test/spec/']
  }
}

// version: the release to test, since none of these is installed here;
// env: added to the suite's environment; alsoInstall: installed with express;
// expected: the tests a breaking change of 6.x makes fail, by its section in
// MIGRATING-6.md. Each must still fail, so the list never goes stale.
const APPS = {
  'functions-framework': {
    repo: 'GoogleCloudPlatform/functions-framework-nodejs',
    version: '5.1.0',
    lockfile: true,
    before: ['npx', ['tsc', '-p', '.']],
    runner: 'mocha',
    args: ['--recursive', '--exit', 'build/test']
  },
  'firebase-functions': {
    repo: 'firebase/firebase-functions',
    version: '7.4.1',
    lockfile: true,
    runner: 'mocha',
    // its .mocharc.yaml; types aren't checked, as for express-openapi-validator
    args: [
      '--extension',
      'ts',
      '--require',
      'ts-node/register/transpile-only',
      '--require',
      'source-map-support/register',
      '--file',
      './mocha/setup.ts',
      '--exit',
      'spec/**/*.spec.ts'
    ]
  },
  // Needs MongoDB on localhost:27017. A fixed seed, so both runs have the same order.
  'parse-server': {
    repo: 'parse-community/parse-server',
    version: '9.12.0',
    lockfile: true,
    before: ['npm', ['run', 'build']],
    runner: 'jasmine',
    // Left out: "can set trust proxy" sets a hop count, which throws on 6.x
    // (MIGRATING-6.md, "trust proxy no longer takes a hop count"). Parse Server
    // is listening by then, so the test leaves that server running, and it
    // answers the later tests that start one with other options.
    args: ['--seed=1', '--filter=^(?!middlewares can set trust proxy$)'],
    // Refused by express.json() before Parse Server sees them: a 400 as well,
    // without Parse Server's own error code
    expected: {
      'JSON bodies with `__proto__` get a 400': [
        'Vulnerabilities Request denylist (GHSA-q342-9w2p-57fp) Denylist bypass via sibling nested objects denies constructor after a sibling nested object',
        'Vulnerabilities Request denylist (GHSA-q342-9w2p-57fp) Denylist bypass via sibling nested objects denies __proto__ after a sibling nested object',
        'Vulnerabilities (GHSA-c442-97qw-j6c6) SQL Injection via $regex query operator field name in PostgreSQL adapter (GHSA-9ccr-fpp6-78qf) Schema poisoning via __proto__ bypassing requestKeywordDenylist and addField CLP rejects __proto__ in request body via HTTP',
        'Vulnerabilities Object prototype pollution denies object prototype to be polluted with keyword "constructor"'
      ]
    },
    env: { TESTING: '1', MONGODB_VERSION: '8.0.4', MONGODB_TOPOLOGY: 'standalone' },
    // It loads router/lib/layer without listing router, which it finds only
    // where npm puts Express 5.3.0's: neither run here has it there, and an app
    // on the fork has to install it (docs/fork/compatibility.md). 2.2.0 is its
    // lockfile's: 2.3.0 no longer sets layer.params, which every batch request
    // reads, and 468 of its tests then fail on Express 5.3.0 too
    alsoInstall: ['router@2.2.0']
  }
}

function sh(cmd, args, cwd, opts) {
  return execFileSync(
    cmd,
    args,
    Object.assign({ cwd: cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }, opts)
  )
}

function installedVersion(name) {
  return JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version
}

// Clone `url` at the release `version`: its tag, "v1.2.3" or "1.2.3". A
// release published without a tag (express-openapi-validator 5.7.2 and 5.8.2)
// is checked out at the commit that set package.json's version to it: the
// oldest commit that adds or removes that "version" line.
function cloneRelease(url, version, dir) {
  for (const tag of ['v' + version, version]) {
    try {
      sh('git', ['-c', 'advice.detachedHead=false', 'clone', '-q', '--depth', '1', '--branch', tag, url, dir], root)
      return
    } catch {}
  }
  // the whole history: on a blobless clone, git log -S fetches each package.json
  // one request at a time
  sh('git', ['clone', '-q', '--no-checkout', url, dir], root)
  const commits = sh('git', ['log', '--format=%H', '-S', '"version": "' + version + '"', '--', 'package.json'], dir)
    .trim()
    .split('\n')
  const commit = commits[commits.length - 1]
  if (!commit) throw new Error(url + ' has no tag and no package.json commit for ' + version)
  sh('git', ['-c', 'advice.detachedHead=false', 'checkout', '-q', commit], dir)
}

function checkout(name, spec) {
  const version = spec.version || installedVersion(name)
  const dir = path.join(cache, name + '-' + version)
  if (!fs.existsSync(path.join(dir, 'package.json'))) {
    fs.mkdirSync(cache, { recursive: true })
    cloneRelease('https://github.com/' + spec.repo + '.git', version, dir)
    const install = spec.lockfile ? ['ci'] : ['install', '--no-package-lock']
    sh('npm', install.concat(['--ignore-scripts', '--no-audit', '--no-fund']), dir)
    if (spec.before) sh(spec.before[0], spec.before[1], dir)
  }
  return { dir: dir, version: version }
}

// Point the package's `express` at a directory (installed as a link, under the
// name `express` whatever the directory's package is called).
// With a lock file, npm keeps the locked versions of everything else.
// A release candidate, such as 6.0.0-rc.0, is in no range that doesn't name
// one, so npm refuses it next to a package with a peer dependency on
// "express >= 4.11" (express-slow-down's express-rate-limit): `--force` makes
// that a warning.
function useExpress(dir, spec, expressDir) {
  const keep = spec.lockfile ? [] : ['--no-package-lock']
  const { version } = JSON.parse(fs.readFileSync(path.join(expressDir, 'package.json'), 'utf8'))
  if (version.includes('-')) keep.push('--force')
  sh(
    'npm',
    ['install', '--no-save', '--ignore-scripts', '--no-audit', '--no-fund'].concat(keep, [
      'express@file:' + expressDir,
      ...(spec.alsoInstall || [])
    ]),
    dir
  )
  const linked = fs.realpathSync(path.join(dir, 'node_modules', 'express'))
  if (linked !== fs.realpathSync(expressDir)) throw new Error('express in ' + dir + ' did not link to ' + expressDir)
}

// How long one run of a suite may take. Mocha waits for whatever a test left
// open, so a suite can hang, and then only the job's own limit ended it, without
// saying which suite it was. With --apps, all of them take 17 minutes together.
const TIMEOUT = 20 * 60 * 1000

// The error of each test that failed in the latest run, for a regression.
const errors = new Map()

// Run the suite and return a map of test title -> 'passed' | 'failed'. `on`
// says in an error which Express it ran on.
function runSuite(dir, spec, on) {
  let out
  errors.clear()
  if (spec.pretest) sh(spec.pretest[0], spec.pretest[1], dir)
  const bin = path.join(dir, 'node_modules', '.bin', spec.runner)
  // The JSON report goes to a file, so what the tests print can't corrupt it.
  // Vitest's report has the same shape as Jest's. Mocha before 9 can only
  // print it, after anything the tests print.
  const report = path.join(dir, 'ecosystem-report.json')
  const args = {
    mocha: ['--no-config'].concat(spec.args, ['--reporter', 'json', '--reporter-options', 'output=' + report]),
    jest: spec.args.concat(['--json', '--outputFile', report, '--silent']),
    vitest: ['run'].concat(spec.args, ['--reporter', 'json', '--outputFile', report, '--silent']),
    jasmine: spec.args.concat(['--reporter=' + path.join(__dirname, 'jasmine-json-reporter.js')])
  }[spec.runner]
  fs.rmSync(report, { force: true })
  try {
    out = sh(bin, args, dir, {
      env: Object.assign({}, process.env, { NODE_ENV: 'test', FORCE_COLOR: '0', ECOSYSTEM_REPORT: report }, spec.env),
      timeout: TIMEOUT
    })
  } catch (err) {
    if (err.code === 'ETIMEDOUT')
      throw new Error(
        path.basename(dir) +
          ' was still running on ' +
          on +
          ' after ' +
          TIMEOUT / 60000 +
          ' minutes:\n' +
          err.stdout.slice(-4000)
      )
    out = err.stdout // a non-zero exit only means some tests failed
    if (!fs.existsSync(report) && out.indexOf('{') === -1)
      throw new Error('no test report from ' + dir + ':\n' + err.stderr)
  }
  const json = fs.existsSync(report)
    ? JSON.parse(fs.readFileSync(report, 'utf8'))
    : JSON.parse(out.slice(out.lastIndexOf('{\n  "stats"')))
  const results = {}
  // A title used by more than one test gets a number, so each one is compared.
  function add(title, status, error) {
    let key = title
    for (let n = 2; key in results; n++) key = title + ' (' + n + ')'
    results[key] = status
    if (status === 'failed') errors.set(key, String(error).slice(0, 600).trimEnd().replaceAll('\n', '\n    '))
  }
  if (spec.runner === 'mocha') {
    json.passes.forEach(function (t) {
      add(t.fullTitle, 'passed')
    })
    json.failures.forEach(function (t) {
      add(t.fullTitle, 'failed', t.err.message)
    })
  } else if (spec.runner === 'jasmine') {
    json.forEach(function (t) {
      add(t.fullName, t.status, t.message)
    })
    printReasons(json)
  } else {
    json.testResults.forEach(function (file) {
      file.assertionResults.forEach(function (t) {
        if (t.status === 'passed' || t.status === 'failed') add(t.fullName, t.status, (t.failureMessages || [])[0])
      })
    })
  }
  return results
}

// The most common failure messages, so a run says why tests fail on Express
// 5.3.0 as well, such as a service this machine doesn't have.
function printReasons(tests) {
  const counts = {}
  tests.forEach(function (t) {
    if (t.status !== 'failed') return
    const reason = String(t.message).split('\n')[0].slice(0, 160)
    counts[reason] = (counts[reason] || 0) + 1
  })
  Object.keys(counts)
    .sort(function (a, b) {
      return counts[b] - counts[a]
    })
    .slice(0, 8)
    .forEach(function (reason) {
      console.log('  ' + counts[reason] + ' failed: ' + reason)
    })
}

function main() {
  const args = process.argv.slice(2)
  const suites = args[0] === '--apps' ? APPS : PACKAGES
  const picked = suites === APPS ? args.slice(1) : args
  const names = picked.length ? picked : Object.keys(suites)
  let problems = 0
  names.forEach(function (name) {
    const spec = suites[name]
    if (!spec) throw new Error('unknown package: ' + name)
    const co = checkout(name, spec)
    useExpress(co.dir, spec, baseline)
    const before = runSuite(co.dir, spec, 'Express 5.3.0')
    useExpress(co.dir, spec, root)
    const after = runSuite(co.dir, spec, 'this fork')
    const titles = Object.keys(before)
    const expected = Object.values(spec.expected || {}).flat()
    const regressed = titles.filter(function (t) {
      return before[t] === 'passed' && after[t] !== 'passed' && !expected.includes(t)
    })
    const stale = expected.filter(function (t) {
      return before[t] !== 'passed' || after[t] !== 'failed'
    })
    const alsoFailOn530 = titles.filter(function (t) {
      return before[t] === 'failed'
    })
    const missing = titles.filter(function (t) {
      return !(t in after)
    })
    const passed = titles.length - alsoFailOn530.length
    console.log(
      name +
        '@' +
        co.version +
        ': ' +
        titles.length +
        ' tests; ' +
        passed +
        ' pass on Express 5.3.0; ' +
        (passed - regressed.length - expected.length + stale.length) +
        ' of those pass on this fork' +
        (expected.length ? '; ' + (expected.length - stale.length) + ' fail by a breaking change' : '') +
        (alsoFailOn530.length
          ? '; ' + alsoFailOn530.length + ' fail on 5.3.0 as well' + (suites === APPS ? '' : ' (written for Express 4)')
          : '')
    )
    regressed.concat(missing).forEach(function (t) {
      console.log('  REGRESSION: ' + t + '\n    ' + (errors.get(t) || 'not run'))
    })
    stale.forEach(function (t) {
      console.log('  NO LONGER DIFFERENT, remove it from `expected`: ' + t)
    })
    problems += regressed.length + missing.length + stale.length
  })
  if (problems) {
    console.log(problems + ' test(s) differ from Express 5.3.0')
    process.exit(1)
  }
}

main()
