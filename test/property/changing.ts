// Apps whose handlers change the request or the routes on the way: the URL, the
// method, the parameters or the base URL, or a layer of any router, which is added,
// removed, moved or gets another function. Each random app runs on this fork and on
// Express 5.3.0 and gets a few requests, and must call the same handlers with the same
// request, and give the same answers.

import assert from 'node:assert'
import fc from 'fast-check'
import express from '../../'
import baseline from 'express-baseline'
import { close, request, serve } from '../differential/support'
import { addLine, FUZZ, timeout } from './support'

const PATHS = ['/a', '/b', '/:p', '/a/:p', '/:p/:q', '/a/b', '/*rest', '/a{/:o}', '/']
const URLS = ['/a', '/b', '/a/b', '/a/1', '/b/2?x=1', '/A', '/a/', '/', '/a/b/c?y', '/c%20d', '/a/%zz', '/b?q=/a']
const METHODS = ['GET', 'POST', 'HEAD', 'OPTIONS', 'PUT']
const VERBS = ['get', 'post', 'all', 'put'] as const

const path = fc.constantFrom(...PATHS)
const at = fc.option(path, { nil: undefined, freq: 2 })
const change = fc.oneof(
  { weight: 4, arbitrary: fc.constant({ what: 'nothing' }) },
  { weight: 2, arbitrary: fc.record({ what: fc.constant('url'), to: fc.constantFrom(...URLS) }) },
  { weight: 1, arbitrary: fc.record({ what: fc.constant('method'), to: fc.constantFrom(...METHODS) }) },
  { weight: 1, arbitrary: fc.constantFrom({ what: 'params' }, { what: 'param' }, { what: 'no param' }) },
  { weight: 1, arbitrary: fc.record({ what: fc.constant('baseUrl'), to: fc.constantFrom('', '/a', '/z') }) },
  {
    weight: 3,
    arbitrary: fc.record({
      what: fc.constantFrom('use', 'route', 'first', 'remove', 'move', 'handle', 'copy'),
      to: fc.nat(5),
      layer: fc.nat(5),
      at: path
    })
  }
)
const act = fc.record({
  change,
  then: fc.constantFrom('next', 'next', 'next', 'next', 'later', 'route', 'router', 'error', 'answer')
})

const stackOf = (depth: number): fc.Arbitrary<any[]> => {
  const acts = fc.array(act, { minLength: 1, maxLength: 2 })
  const verbs = fc.uniqueArray(fc.constantFrom(...VERBS), { minLength: 1, maxLength: 2 })
  const entries: { weight: number; arbitrary: fc.Arbitrary<any> }[] = [
    { weight: 3, arbitrary: fc.record({ kind: fc.constant('use'), at, acts }) },
    { weight: 5, arbitrary: fc.record({ kind: fc.constant('route'), at: path, verbs, acts }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('error'), at, act }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('param'), name: fc.constantFrom('p', 'q', 'o'), act }) }
  ]
  if (depth > 0) {
    const kind = fc.constantFrom('router', 'router', 'app')
    entries.push({ weight: 3, arbitrary: fc.record({ kind, at, merge: fc.boolean(), stack: stackOf(depth - 1) }) })
    // routers at one path with middleware of their own, as in an app with a file for each:
    // the fork passes by the ones without a route for the request from four on
    const use = fc.record({ kind: fc.constant('use'), at: fc.constant(undefined), acts })
    const route = fc.record({ kind: fc.constant('route'), at: fc.constantFrom('/a', '/b', '/a/:p'), verbs, acts })
    const routes = fc.array(route, { minLength: 1, maxLength: 2 })
    const guarded = fc.tuple(use, routes).map(([first, rest]) => [first, ...rest])
    const many = { minLength: 4, maxLength: 6, size: 'max' } as const
    const routers = fc.oneof(fc.array(guarded, many), fc.array(routes, many))
    entries.push({ weight: 2, arbitrary: fc.record({ kind: fc.constant('routers'), at, routers }) })
  }
  const entry = fc.oneof(...entries)
  // the fork looks for the next layer in an index from eight layers on
  return fc.oneof(
    { weight: 2, arbitrary: fc.array(entry, { minLength: 1, maxLength: 5 }) },
    { weight: 1, arbitrary: fc.array(entry, { minLength: 8, maxLength: 12, size: 'max' }) }
  )
}

// a proxy's request has the host in its URL
const target = fc.constantFrom(...URLS, 'http://localhost/a', 'http://localhost/b/1?x=1')
const sent = fc.record({ method: fc.constantFrom('GET', 'GET', ...METHODS), path: target })

/** An app of `entries` on `express`, which writes each call to `log`. */
function build(express, app, entries, log: string[]): void {
  const targets: any[] = []
  const stackAt = (n: number) => {
    const target = targets[n % targets.length]
    return (target.router ?? target).stack
  }

  const called = (tag: string, req, about = '') => {
    const { method, baseUrl, url, params, route } = req
    addLine(log, `${tag} ${method} ${baseUrl} ${url} ${req.path} ${JSON.stringify(params)} ${route?.path} ${about}`)
  }
  const added = (name: string) => (req, _res, next) => {
    called(name, req)
    next()
  }

  function perform({ change, then }, tag: string, req, res, next, ofParam = false): void {
    // a layer that moves or copies itself would be called forever
    const { what, to, layer } = log.length < 30 ? change : { what: 'nothing' }
    // not where the router may have put a slash in front of the URL, which 5.3.0 takes from
    // the new one afterwards (docs/fork/differences.md): at the mount path itself, and when
    // what is left after it is from the URL that a parameter's handler has set
    if (what === 'url' && (/^\/(\?|$)/.test(req.url) || (req.ofParam && !ofParam))) {
      log.push('not rewritten')
    } else if (what === 'url' || what === 'method' || what === 'baseUrl') {
      req[what] = to
      req.ofParam ||= ofParam && what === 'url'
    } else if (what === 'params') req.params = { p: 'set' }
    else if (what === 'param') req.params.p = 'changed'
    else if (what === 'no param') delete req.params.p
    else if (what === 'use') targets[to % targets.length].use(change.at, added(`${tag}+`))
    else if (what === 'route') targets[to % targets.length].get(change.at, added(`${tag}+`))
    else if (what !== 'nothing') {
      const stack = stackAt(to)
      const index = layer % stack.length
      if (what === 'first') {
        targets[to % targets.length].use(change.at, added(`${tag}+`))
        stack.unshift(stack.pop())
      } else if (what === 'remove') stack.splice(index, 1)
      else if (what === 'move') stack.push(...stack.splice(index, 1))
      // a router without layers has none to copy, and 5.3.0 fails on `undefined` among them
      else if (what === 'copy') stack.splice(index, 0, ...stack.slice(index, index + 1))
      else if (stack[index] && stack[index].handle.length < 4) {
        const { handle } = stack[index]
        stack[index].handle = function (req, res, next) {
          called(`${tag}~`, req)
          return handle.call(this, req, res, next)
        }
      }
    }

    if (then === 'answer') res.send(tag)
    else if (then === 'later') setImmediate(next)
    else if (then === 'error') next(new Error(tag))
    else if (then === 'next') next()
    else next(then)
    // what runs inside next(), and what on a later turn
    addLine(log, `${tag} is back`)
  }

  ;(function add(target, entries, prefix) {
    targets.push(target)
    for (const [i, e] of entries.entries()) {
      const tag = prefix + i
      const mount = e.at === undefined ? [] : [e.at]
      const handlers = e.acts?.map((act, n: number) => (req, res, next) => {
        called(`${tag}.${n}`, req)
        perform(act, `${tag}.${n}`, req, res, next)
      })

      if (e.kind === 'use') target.use(...mount, ...handlers)
      else if (e.kind === 'route') {
        const route = target.route(e.at)
        for (const verb of e.verbs) route[verb](...handlers)
      } else if (e.kind === 'error') {
        target.use(...mount, (err, req, res, next) => {
          called(tag, req, err.message)
          perform(e.act, tag, req, res, next)
        })
      } else if (e.kind === 'param') {
        target.param(e.name, (req, res, next, value, name) => {
          called(tag, req, `${name}=${value}`)
          perform(e.act, tag, req, res, next, true)
        })
      } else if (e.kind === 'routers') {
        for (const [n, stack] of e.routers.entries()) {
          const router = express.Router()
          add(router, stack, `${tag}.${n}/`)
          target.use(...mount, router)
        }
      } else {
        const inner = e.kind === 'app' ? express() : express.Router({ mergeParams: e.merge })
        add(inner, e.stack, `${tag}/`)
        target.use(...mount, inner)
      }
    }
  })(app, entries, '')
}

async function run(express, entries, requests) {
  const log: string[] = []
  const server = await serve(express, (app, express) => {
    app.set('env', 'test')
    build(express, app, entries, log)
  })
  const results: unknown[] = []
  for (const r of requests) {
    const { status, headers, body } = await request(server, { ...r, timeout: 2000 })
    results.push({ status, headers, body, log: log.splice(0) })
  }
  await close(server)
  return results
}

describe('property: requests and routes that change on the way', function () {
  this.timeout(timeout(FUZZ.numRuns, 30))

  it('call the same handlers as on Express 5.3.0, for ' + FUZZ.numRuns + ' random apps', async function () {
    const { stackTraceLimit } = Error
    Error.stackTraceLimit = 0
    try {
      await fc.assert(
        fc.asyncProperty(
          stackOf(2),
          fc.array(sent, { minLength: 1, maxLength: 4 }),
          async function (entries, requests) {
            const [expected, actual] = await Promise.all([
              run(baseline, entries, requests),
              run(express, entries, requests)
            ])
            assert.deepStrictEqual(actual, expected)
          }
        ),
        FUZZ
      )
    } finally {
      Error.stackTraceLimit = stackTraceLimit
    }
  })
})
