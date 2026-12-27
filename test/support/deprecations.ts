import path from 'node:path'

// Helpers for checking, in this process, when Express makes a deprecation.
// depd emits a warning as a `deprecation` event, and prints nothing, when the
// process has a listener. Some of Express's warnings are made once per
// process, so a test loads a fresh copy of lib/ for its own flags; depd also
// warns once per call site, so a test that expects one warning from two
// requests sends the second to another handler.

const lib = path.dirname(require.resolve('../../lib/express.js'))

// The next require of any file in lib/ loads it again.
export function forgetExpress() {
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(lib + path.sep)) delete require.cache[key]
  }
}

// A fresh copy of lib/, with its own once-per-process flags.
export function freshExpress() {
  forgetExpress()
  return require('../../lib/express.js')
}

// The messages of the deprecations made while `fn` runs.
export async function warnings(fn: () => Promise<unknown>): Promise<string[]> {
  const seen: string[] = []
  const listener = (err: Error) => {
    seen.push(err.message)
  }
  process.on('deprecation', listener)
  try {
    await fn()
  } finally {
    process.removeListener('deprecation', listener)
  }
  return seen
}
