// Memory-leak check: runs scripts/heap-check.js in a child process (it needs
// --expose-gc, and a heap of its own, away from the other test files that
// share this process). For every instruction-count scenario, plus req.signal
// read on every request, the heap after a full GC must not grow from one
// batch of requests to the next. The script explains the tolerance.
//
// CI sends 2,000 requests a batch (about 2 s), which catches anything that
// keeps a request, a response or a closure. The long run (about 40 s) also
// catches a leak of a few dozen bytes a request:
//
//   HEAP_REQUESTS=100000 npx vitest run test/robustness/memory.js
//   node --expose-gc scripts/heap-check.js --requests 100000

import assert from 'node:assert'
import path from 'node:path'
import { execFile } from 'node:child_process'

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'heap-check.js')

function run(args) {
  // no coverage for the child: NODE_V8_COVERAGE keeps per-function
  // counters, and every line of lib/ is covered by the other tests anyway
  const env = Object.assign({}, process.env)
  delete env.NODE_V8_COVERAGE
  return new Promise<any>(function (resolve) {
    execFile(
      process.execPath,
      ['--expose-gc', SCRIPT].concat(args),
      { env: env, maxBuffer: 1024 * 1024 },
      function (err, stdout, stderr) {
        const results = stdout
          .trim()
          .split('\n')
          .filter(Boolean)
          .map(function (line) {
            return JSON.parse(line)
          })
        resolve({ code: err ? err.code : 0, results: results, output: stdout + stderr })
      }
    )
  })
}

const SCENARIOS = [
  'hello',
  'json',
  'params',
  'mw10',
  'routes100',
  'api100',
  'mounted',
  'post-json',
  'not-found',
  'query',
  'format',
  'post-form',
  'static',
  'listen',
  'static-304',
  'sendfile',
  'signal'
]

describe('robustness: memory', function () {
  it('keeps the heap flat over a long run of each scenario', async function () {
    const out = await run(['--requests', process.env.HEAP_REQUESTS || '2000'])
    assert.strictEqual(out.code, 0, out.output)
    assert.deepStrictEqual(
      out.results.map(function (r) {
        return r.scenario + (r.leaked ? ' leaked' : '')
      }),
      SCENARIOS,
      out.output
    )
  }, 60000)

  // at CI's batch size: 2,000 requests a batch, where keeping each request
  // grows the heap by 7 MB or more a batch, 25 times the limit. At 300 the
  // margin was 4 times (1.1 MB), and the first scenario's first batch,
  // which can free more than 150 KB left from startup, once came under the
  // limit on a loaded machine and passed as clean
  it('catches a planted leak (every request kept in a module-level array)', async function () {
    const out = await run(['--requests', '2000', '--plant-leak'])
    assert.strictEqual(out.code, 1, out.output)
    assert.deepStrictEqual(
      out.results.map(function (r) {
        return r.scenario + (r.leaked ? ' leaked' : '')
      }),
      SCENARIOS.map(function (name) {
        return name + ' leaked'
      }),
      out.output
    )
  }, 60000)
})
