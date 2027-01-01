'use strict'

// Vitest runs every test file under test/, with the same exclusions as the old
// .mocharc.yml. test/support/vitest-setup.ts gives the suite mocha's API
// (done callbacks, before/after, `this.timeout` and `this.skip`, the global
// leak check), so the test bodies are unchanged from the mocha days.

const path = require('node:path')
const { defineConfig } = require('vitest/config')

// this directory with forward slashes, as Vite writes module paths (on Windows too)
const ROOT = __dirname.split(path.sep).join('/')

// RegExp.escape() is Node.js 24's
function escapeRegExp(str) {
  return str.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
}

module.exports = defineConfig({
  test: {
    globals: true,
    // Not in threads of one process, where on Windows a process that a test starts can
    // inherit the output of one that another test starts at the same moment, which then
    // waits for both to end.
    pool: 'forks',
    include: ['test/**/*.ts'],
    exclude: [
      'test/**/support/**',
      'test/**/fixtures/**',
      'test/**/support.ts',
      'test/differential/scenarios.ts',
      'test/differential/generated.ts',
      'test/types/**',
      'test/types-drift/**',
      '**/node_modules/**'
    ],
    setupFiles: ['test/support/env.ts', 'test/support/vitest-setup.ts'],
    // Node loads Express itself (index.js and lib/), as `require` does, so a
    // test's `import` and its `require` get the same module instances.
    server: { deps: { external: [new RegExp(escapeRegExp(ROOT) + '/(index\\.js|lib/)')] } },
    testTimeout: 10000,
    hookTimeout: 10000,
    // Measured with `--coverage` (npm run test-ci): the built lib/, reported on
    // src/ through the source maps. Each side of `&&`, `||`, `??` and `?:` and
    // a missing `else` counts as a branch.
    coverage: {
      // @vitest/coverage-v8, with a fix: see the file.
      provider: 'custom',
      customProviderModule: path.join(__dirname, 'test', 'support', 'coverage-provider.mjs'),
      // The tests also run Express in child processes.
      autoAttachSubprocess: true,
      include: ['index.js', 'index.mjs', 'lib/**/*.js'],
      reporter: ['text', 'lcovonly'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 }
    }
  }
})
