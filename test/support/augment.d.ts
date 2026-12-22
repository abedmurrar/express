// Properties the tests read or set that the published types don't declare,
// merged into the global interfaces as an app declares its own (see
// typings/core.d.ts). Only test/tsconfig.json sees this file.

export {}

// Methods the router and its routes have at run time, which upstream's router
// tests call directly; the published types (as @types/express's) leave them out.
declare module '../../typings/core' {
  interface IRouter {
    handle(req: any, res: any, callback?: (err?: any) => void): void
  }
  interface IRoute {
    dispatch(req: any, res: any, done: (err?: any) => void): void
  }
}

declare global {
  // test/support/vitest-setup.ts gives the tests mocha's API on top of
  // Vitest's, and passes Vitest's own forms through: a timeout as it()'s third
  // argument, and an options object before the function. Vitest's afterAll is
  // a global too (vitest.config.js sets `globals`).
  namespace Mocha {
    interface TestFunction {
      (title: string, fn: Func | AsyncFunc, timeout: number): Test
      (title: string, options: { timeout?: number }, fn: Func | AsyncFunc): Test
    }
    interface PendingTestFunction {
      (title: string, fn: Func | AsyncFunc, timeout: number): Test
    }
    interface SuiteFunction {
      (title: string, options: { concurrency?: boolean }, fn: (this: Suite) => void): Suite
    }
  }
  function afterAll(fn: Mocha.Func | Mocha.AsyncFunc): void

  namespace Express {
    // what the tests' middleware stores on the request and response
    interface Request {
      asyncLocalStorage?: any
      authChecked?: any
      called?: any
      count?: any
      counter?: any
      fake?: any
      foo?: any
      foobar?: any
      fromChild?: any
      fromParent?: any
      greeting?: any
      hit?: any
      later?: any
      loaded?: any
      ms?: any
      order?: any
      querystring?: any
      recovered?: any
      scope?: any
      session?: any
      thing?: any
      user?: any
      users?: any
      who?: any
    }
    interface Response {
      fake?: any
      farewell?: any
      foo?: any
      later?: any
      scope?: any
      shout?: any
    }
    interface Application {
      // Express sets these at run time; @types/express declares neither
      // (the parent app of a mounted app, and the view cache)
      parent?: any
      cache?: any
      // the registered view engines, by extension
      engines?: any
      // set by the tests
      foo?: any
      seen?: any
    }
  }

  // what the tests read from Node's errors (`code`) and set on errors they
  // pass to Express and body-parser, as http-errors' errors have them
  interface Error {
    code?: string
    status?: number
    type?: string
    expose?: boolean
    headers?: Record<string, string>
  }
}
