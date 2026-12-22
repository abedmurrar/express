// Gives the test suite mocha's API on top of Vitest, so the tests written for
// mocha run unchanged:
//
// - a test or hook function that takes an argument gets mocha's `done`
//   callback: done() passes, done(err) fails, and a second call is an error;
//   an uncaught exception while it runs fails it at once, as in mocha;
// - functions run with a mocha-like `this`: `this.skip()` skips, `this.slow()`
//   does nothing, and `this.timeout(ms)` in a describe block raises the timeout
//   of the tests and hooks registered after it in that block and the blocks
//   inside it (never below vitest.config.js's timeouts). Vitest starts a
//   test's timer before the test runs, so inside a running test or hook a
//   call can't raise it: one asking for more than the configured timeout
//   throws, and the test passes its timeout as it()'s third argument instead;
// - `before` and `after` are `beforeAll` and `afterAll`;
// - in `beforeEach` and `afterEach`, `this.currentTest` is the test, with
//   mocha's `title` and `state` (`'passed'` or `'failed'` once it has run);
// - mocha's --check-leaks: a test file must not add properties to globalThis.

// mocha shares one `this` between a describe block's hooks and tests, and a
// nested block's context inherits from its parent's. Hooks and tests use the
// context of the block they are defined in.
import { test as config } from '../../vitest.config.js'
const kTimeout = Symbol('timeout')
let currentTest
let running = false
const rootContext = {
  timeout(ms) {
    if (!running) {
      this[kTimeout] = ms
      return
    }
    if (ms > config.testTimeout) {
      throw new Error(
        'this.timeout(' +
          ms +
          ') inside a running test or hook cannot raise its timeout: ' +
          'pass it as the third argument of it() or call it in the describe block'
      )
    }
  },
  slow() {},
  skip() {
    if (currentTest && typeof currentTest.skip === 'function') currentTest.skip()
    throw new Error('this.skip() is only supported inside tests')
  }
}
let currentContext = rootContext

// mocha fails the running test on an uncaught exception, such as an assertion
// thrown inside a callback, at once. Without this, `done` is never called and
// the test waits for its timeout. Vitest still reports the error as well, so
// only a run that already fails changes. Tests in a file run one at a time,
// so the exception belongs to the done-style test that is running.
let failRunning = null
process.on('uncaughtException', function (err) {
  if (failRunning) failRunning(err)
})

function withDone(fn) {
  if (typeof fn !== 'function') return fn
  const context = currentContext
  // No declared parameters: Vitest reads the first parameter of test and hook
  // functions to look for fixtures, so its context comes from `arguments`.
  return function () {
    currentTest = arguments[0]
    running = true
    try {
      if (fn.length === 0) return fn.call(context)
    } finally {
      running = false
    }
    return new Promise<void>(function (resolve, reject) {
      let called = false
      function fail(err) {
        if (failRunning === fail) failRunning = null
        reject(err instanceof Error ? err : new Error(String(err)))
      }
      function done(err) {
        if (called) throw new Error('done() called multiple times')
        called = true
        if (err) fail(err)
        else {
          if (failRunning === fail) failRunning = null
          resolve()
        }
      }
      failRunning = fail
      running = true
      try {
        fn.call(context, done)
      } catch (err) {
        fail(err)
      } finally {
        running = false
      }
    })
  }
}

// The child context is made when describe() is called, inside the parent's
// callback: Vitest may run a nested block's callback after the parent's
// callback has returned.
function withContext(fn) {
  if (typeof fn !== 'function') return fn
  const context = Object.create(currentContext)
  return function () {
    const saved = currentContext
    currentContext = context
    try {
      return fn.call(context)
    } finally {
      currentContext = saved
    }
  }
}

function wrapDescribe(original) {
  function wrapped(name, fn, options) {
    return original(name, withContext(fn), options)
  }
  wrapped.skip = function (name, fn, options) {
    return original.skip(name, withContext(fn), options)
  }
  wrapped.only = function (name, fn, options) {
    return original.only(name, withContext(fn), options)
  }
  wrapped.todo = original.todo
  return wrapped
}

// The timeout a describe block asked for with this.timeout(ms), when it is
// longer than the configured one; otherwise Vitest's own default applies.
function blockTimeout(configured) {
  const ms = currentContext[kTimeout]
  return ms > configured ? ms : undefined
}

function wrapTest(original) {
  function wrapped(name, fn, options) {
    return original(name, withDone(fn), options === undefined ? blockTimeout(config.testTimeout) : options)
  }
  wrapped.skip = function (name, fn, options) {
    return original.skip(name, withDone(fn), options === undefined ? blockTimeout(config.testTimeout) : options)
  }
  wrapped.only = function (name, fn, options) {
    return original.only(name, withDone(fn), options === undefined ? blockTimeout(config.testTimeout) : options)
  }
  wrapped.todo = original.todo
  return wrapped
}

function wrapHook(original) {
  return function (fn, timeout) {
    return original(withDone(fn), timeout === undefined ? blockTimeout(config.hookTimeout) : timeout)
  }
}

// mocha's `this.currentTest` in beforeEach and afterEach, from the test
// Vitest passes the hook (its result is set before afterEach runs)
const MOCHA_STATES = { pass: 'passed', fail: 'failed' }

function wrapEachHook(original) {
  return function (fn, timeout) {
    if (typeof fn !== 'function') return wrapHook(original)(fn, timeout)
    const context: any = currentContext
    const hook = withDone(fn)
    // no declared parameters, as in withDone()
    return original(
      function () {
        const task = arguments[0].task
        context.currentTest = { title: task.name, state: MOCHA_STATES[task.result && task.result.state] }
        return hook.apply(this, arguments)
      },
      timeout === undefined ? blockTimeout(config.hookTimeout) : timeout
    )
  }
}

// typed as any: @types/mocha types these globals for the test files, and the
// wrapped Vitest functions don't match its declarations
globalThis.describe = wrapDescribe(globalThis.describe) as any
globalThis.it = wrapTest(globalThis.it) as any
globalThis.test = wrapTest(globalThis.test) as any
globalThis.before = wrapHook(globalThis.beforeAll) as any
globalThis.after = wrapHook(globalThis.afterAll) as any
globalThis.beforeAll = wrapHook(globalThis.beforeAll)
globalThis.afterAll = wrapHook(globalThis.afterAll) as any
globalThis.beforeEach = wrapEachHook(globalThis.beforeEach) as any
globalThis.afterEach = wrapEachHook(globalThis.afterEach) as any

// mocha's --check-leaks, per test file
const globalsAtStart = new Set(Object.keys(globalThis))
globalThis.afterAll(function () {
  const leaked = Object.keys(globalThis).filter(function (key) {
    return !globalsAtStart.has(key)
  })
  if (leaked.length) throw new Error('global leak detected: ' + leaked.join(', '))
})
