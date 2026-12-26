'use strict'

// Mutation testing with Stryker (`npx stryker run`; the mutation workflow runs
// it in CI). Stryker makes one small change to the source at a time (a
// mutant) and runs the tests that cover it; a mutant no test catches is a
// missing assertion or a change that can't alter behaviour.
// reports/mutation-baseline.md has the scores and a reason or a test for
// every surviving mutant.

// A full run takes longer than one CI job may (288 of 330 minutes on
// 2026-12-25), so the mutation workflow runs it in parallel jobs, one per
// shard: STRYKER_SHARD picks the files to mutate, and each shard keeps its own
// incremental file and report. scripts/mutation-report.js adds up the shards'
// reports and fails below the minimum score; a shard alone has no minimum.
// Without STRYKER_SHARD, Stryker mutates every file and checks the minimum.
//
// Most of a run is waiting: a mutant that makes an endless loop is tested until
// Stryker's time limit, up to about three minutes, and a pull request that
// changes tests tries most of those again. So the files with the most of them
// are spread over the shards. The two "rest" shards take every file the
// others don't name, so a new file is always in one.
const ROUTER_LAYER = ['src/router/lib/layer.ts', 'src/router/lib/route.ts']
const APP = ['src/application.ts', 'src/express.ts', 'src/view.ts']
const SHARDS = {
  'router-index': ['src/router/index.ts'],
  'router-layer': ROUTER_LAYER,
  'router-rest': ['src/router/**/*.ts', '!src/router/index.ts', ...ROUTER_LAYER.map((file) => '!' + file)],
  'send-response': ['src/send/**/*.ts', 'src/response.ts'],
  app: APP,
  'core-rest': ['src/*.ts', '!src/response.ts', ...APP.map((file) => '!' + file)]
}

const shard = process.env.STRYKER_SHARD
if (shard !== undefined && !Object.hasOwn(SHARDS, shard)) {
  throw new Error('STRYKER_SHARD must be one of ' + Object.keys(SHARDS).join(', ') + ', not ' + shard)
}
const reports = shard === undefined ? 'reports' : 'reports/' + shard

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
module.exports = {
  packageManager: 'npm',
  testRunner: 'vitest',
  vitest: {
    configFile: 'vitest.config.js',
    // Related mode finds a file's tests through Vite's import graph, which
    // doesn't see the tests' CommonJS require() of lib/, so it finds none.
    related: false
  },
  // Express's own code, plus the router and send it carries. The other
  // vendored packages in src/<package>/ are left out: each is a fork of ours
  // with a differential property test against the npm package it came from
  // (VENDORED.md), which is what pins their behaviour.
  mutate: shard === undefined ? ['src/*.ts', 'src/router/**/*.ts', 'src/send/**/*.ts'] : SHARDS[shard],
  // The tests load lib/, so the mutated src/ is compiled in the sandbox.
  // `tsc` and not `npm run build`: Stryker runs this before it links
  // node_modules into the sandbox, and scripts/build.js looks for tsc under
  // the sandbox's own node_modules. tsc comes from the project's
  // node_modules/.bin, which Stryker puts on the PATH. The licences and
  // codes.json that scripts/build.js copies come from the lib/ that is
  // copied into the sandbox, so run `npm run build` before Stryker.
  // There is no type checker plugin: @stryker-mutator/typescript-checker
  // drives the TypeScript compiler API, and TypeScript 7 has none.
  buildCommand: 'tsc -p tsconfig.build.json',
  // Stryker marks these files `// @ts-nocheck`, so a mutant that breaks a
  // type still compiles and gets tested. Only src/ is compiled.
  disableTypeChecks: 'src/**/*.ts',
  // The Vitest runner always measures coverage per test; set here so the
  // intent is visible.
  coverageAnalysis: 'perTest',
  // Not Stryker's default `.stryker-tmp`: send treats a path segment that
  // starts with a dot as a dotfile, so every res.sendFile test answered 404
  // inside a dot folder.
  tempDirName: 'stryker-tmp',
  incremental: true,
  incrementalFile: reports + '/stryker-incremental.json',
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: reports + '/mutation/mutation.html' },
  jsonReporter: { fileName: reports + '/mutation/mutation.json' },
  // break: the run fails below this score. The full runs of 2026-12-25
  // scored 91.35 and 92.04 (reports/mutation-baseline.md). A shard has none:
  // scripts/mutation-report.js reads this one for the shards' total.
  thresholds: { high: 80, low: 60, break: shard === undefined ? 90 : null }
}
