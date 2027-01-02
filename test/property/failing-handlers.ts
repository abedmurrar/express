// Random apps whose handlers fail and call next() in every way, against Express 5.3.0:
// the same handlers must run in the same order, with the same errors, and give the same
// answers. A handler throws, rejects, or passes an error that needn't be an Error, at
// once or later; it calls next() twice, or after it has answered; and error handlers and
// parameter callbacks do the same. The other random apps in this folder have handlers
// that call next() once, and at most throw an Error.

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setImmediate as turn } from 'node:timers/promises'
import fc from 'fast-check'
import ours from '../..'
import baseline from 'express-baseline'
import finalhandler from '../../lib/finalhandler'
import { addLine, FUZZ, timeout } from './support'

const errors: Record<string, () => unknown> = {
  error: () => new Error('plain'),
  status: () => Object.assign(new Error('with status'), { status: 404 }),
  statusCode: () => Object.assign(new Error('with statusCode'), { statusCode: 503, headers: { 'X-Err': '1' } }),
  badStatus: () => Object.assign(new Error('bad status'), { status: 200 }),
  noStack: () => Object.assign(new TypeError('no stack'), { stack: undefined }),
  object: () => ({ status: 418, message: 'an object' }),
  string: () => 'a string',
  empty: () => '',
  zero: () => 0,
  number: () => 404,
  false: () => false,
  undefined: () => undefined,
  null: () => null,
  route: () => 'route',
  router: () => 'router',
  array: () => ['x'],
  function: () => function named() {}
}

function show(err): string {
  // the fork's message for headers sent already is longer
  if (err instanceof Error) return `${err.name} ${err.message.split(': ')[0]} ${(err as { status?: number }).status}`
  return typeof err === 'function' ? 'function' : `${JSON.stringify(err)}`
}

/** What a handler does. */
const act = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('next', 'next later', 'next in a promise', 'return next') },
  { weight: 3, arbitrary: fc.constantFrom('answer', 'answer in a promise') },
  {
    weight: 6,
    arbitrary: fc.tuple(
      fc.constantFrom(
        'pass',
        'pass later',
        'throw',
        'reject',
        'reject later',
        'set and throw',
        'next, throw',
        'next, reject'
      ),
      fc.constantFrom('route', 'router', 'error', ...Object.keys(errors))
    )
  },
  {
    weight: 2,
    arbitrary: fc.constantFrom('next, next', 'answer, next', 'answer, throw', 'answer, reject', 'half an answer')
  }
)
type Act = string | [string, string]

// Express 5.3.0 itself ends the process when a parameter callback goes on after the request
// has left the router (test/router/fork-edge-cases.ts): when it goes on twice, or late in an
// app that has two calls of next() at work
const twice = (a: Act) => `${a}`.startsWith('next, ')
const late = (a: Act) => /later|promise|reject/.test(`${a}`)
const some = (entries, test: (e) => boolean) => entries.some((e) => test(e) || (e.stack && some(e.stack, test)))
const survives = (entries) =>
  !some(entries, (e) => e.kind === 'param' && twice(e.act)) &&
  !(
    some(entries, (e) => e.kind === 'param' && late(e.act)) && some(entries, (e) => e.acts?.some(twice) || twice(e.act))
  )

// Two calls of next() in one request, and a handler that goes on later in a router with a path:
// both walks then change the same req.url, and which one is first depends on the turns that
// each copy takes
const acts = (e) => e.acts ?? [e.act]
const calls = (entries, test: (a: Act) => boolean) => some(entries, (e) => !e.stack && acts(e).some(test))
const races = (entries) =>
  calls(entries, twice) &&
  some(entries, (e) => e.stack && (e.at ?? '/') !== '/' && calls(e.stack, (a) => /later|promise/.test(`${a}`)))

// When one of two such walks comes back to the slash that the other one's path left, Express 5.3.0
// cuts it off and the fork keeps it, as for a req.url that a handler rewrites
// (docs/fork/differences.md): "/b/a/" and "/ba/". What the request does from there may differ
type Result = { answer: unknown; log: string[] }
const wholeUrl = (line = '') => line.split(' ').slice(1, 3).join('')
function keptSlash(ours: Result, theirs: Result): boolean {
  const i = ours.log.findIndex((line, at) => line !== theirs.log[at])
  const [url, other] = [wholeUrl(ours.log[i]), wholeUrl(theirs.log[i])]
  return url.length > other.length && url.replaceAll('/', '') === other.replaceAll('/', '')
}

const at = fc.constantFrom(undefined, '/', '/a', '/:p', '/:p', '/a/:p', '/:p/:q')

function stack(depth: number, act: fc.Arbitrary<Act>) {
  const acts = fc.array(act, { minLength: 1, maxLength: 3 })
  const kinds: { weight: number; arbitrary: fc.Arbitrary<Record<string, any>> }[] = [
    { weight: 4, arbitrary: fc.record({ kind: fc.constant('use'), at, acts }) },
    { weight: 5, arbitrary: fc.record({ kind: fc.constantFrom('get', 'get', 'all', 'post'), at, acts }) },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant('error'), at, act }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('param'), act }) }
  ]
  if (depth > 0) {
    const kind = fc.constantFrom('router', 'app')
    kinds.push({ weight: 3, arbitrary: fc.record({ kind, at, stack: stack(depth - 1, act) }) })
  }
  return fc.array(fc.oneof(...kinds), { minLength: 1, maxLength: 5 })
}

const request = fc.record({
  method: fc.constantFrom('GET', 'GET', 'GET', 'POST', 'HEAD'),
  path: fc.constantFrom('/', '/a', '/a/b', '/b')
})

// What Express does itself, for the second rule
const FIXTURES = path.join(__dirname, '../fixtures')
const NAME = path.join(FIXTURES, 'name.txt')
const own: Record<string, (req, res, next) => void> = {
  sendFile: (_req, res) => res.sendFile(NAME),
  'sendFile, next': (_req, res, next) => res.sendFile(NAME, next),
  'sendFile of a folder': (_req, res) => res.sendFile('blog', { root: FIXTURES }),
  'download of nothing': (_req, res) => res.download(path.join(FIXTURES, 'none')),
  static: ours.static(FIXTURES),
  'static, setHeaders throws': ours.static(FIXTURES, {
    setHeaders() {
      throw new Error('setHeaders')
    }
  }),
  render: (_req, res) => res.render('name'),
  'render, engine throws': (_req, res) => res.render('name', { fail: true }),
  'render of nothing': (_req, res) => res.render('none'),
  redirect: (_req, res) => res.redirect('/a'),
  'format of nothing': (_req, res) => res.format({ 'image/png': assert.fail }),
  'an invalid header': (_req, res) => res.set('X', 'a\nb'),
  'json parser': ours.json({ type: () => true }),
  'text parser': ours.text({ type: () => true, limit: 2 }),
  'another app': ours().use((_req, _res, next) => next()),
  'closed connection': (_req, res) => res.destroy()
}

function perform(what: Act, text: string, res, next) {
  if (typeof what === 'string' && own[what]) return own[what](res.req, res, next)
  const [kind, name] = Array.isArray(what) ? what : [what]
  const err = name === undefined ? undefined : errors[name]?.()
  switch (kind) {
    case 'next':
      return void next()
    case 'next later':
      return void setImmediate(next)
    case 'next in a promise':
      return Promise.resolve().then(() => next())
    case 'return next':
      return next()
    case 'answer':
      return void res.send(text)
    case 'answer in a promise':
      return Promise.resolve().then(() => void res.send(text))
    case 'pass':
      return void next(err)
    case 'pass later':
      return void setImmediate(next, err)
    case 'throw':
      throw err
    case 'reject':
      return Promise.reject(err)
    case 'reject later':
      return new Promise((_resolve, reject) => void setImmediate(reject, err))
    case 'set and throw':
      res.status(409).set('X-Before', '1')
      throw err
    case 'next, throw':
      next()
      throw err
    case 'next, reject':
      next()
      return Promise.reject(err)
    case 'next, next':
      next()
      return void next()
    case 'answer, next':
      res.send(text)
      return void next()
    case 'answer, throw':
      res.send(text)
      throw new Error('after the answer')
    case 'answer, reject':
      res.send(text)
      return Promise.reject(new Error('after the answer'))
    case 'half an answer':
      if (!res.writableEnded) res.write('half ')
      return void next(new Error('half way'))
  }
}

function add(express, target, entries, log: string[], prefix: string): void {
  for (const [i, e] of entries.entries()) {
    const tag = prefix + i
    const called = (name: string, req, res, about = '') =>
      addLine(
        log,
        `${name} ${req.baseUrl} ${req.url} ${JSON.stringify(req.params)} ${res.statusCode} ${res.headersSent} ${about}`
      )
    const path = e.at === undefined ? [] : [e.at]

    if (e.kind === 'error') {
      target.use(...path, (err, req, res, next) => {
        called(tag, req, res, show(err))
        return perform(e.act, `${tag} ${show(err)}`, res, next)
      })
    } else if (e.kind === 'param') {
      target.param('p', (req, res, next, value) => {
        called(tag, req, res, value)
        return perform(e.act, tag, res, next)
      })
    } else if (e.stack) {
      // without X-Powered-By: 5.3.0 sets it after an answer too, which throws
      const inner = e.kind === 'app' ? express().disable('x-powered-by') : express.Router()
      add(express, inner, e.stack, log, `${tag}/`)
      target.use(...path, inner)
    } else {
      const handlers = e.acts.map((a: Act, n: number) => (req, res, next) => {
        called(`${tag}.${n}`, req, res)
        return perform(a, `${tag}.${n}`, res, next)
      })
      if (e.kind === 'use') target.use(...path, ...handlers)
      else target[e.kind](e.at ?? '/a', ...handlers)
    }
  }
}

// Without ports: thousands of short connections use up those of a Windows runner
let served = 0
const FOLDER = fs.mkdtempSync(path.join(os.tmpdir(), 'express-failing-'))
const socketPath = (): string =>
  process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(FOLDER)}-${served++}` : path.join(FOLDER, `${served++}`)

function send(socketPath: string, { method, path }, wait: number): Promise<unknown[]> {
  return new Promise((resolve) => {
    const req = http.request({ socketPath, method, path, agent: false }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => (body += chunk))
      res.on('error', (err: NodeJS.ErrnoException) => resolve(['cut off', res.statusCode, body, err.code]))
      res.on('end', () => {
        const { date, ...headers } = res.headers
        // a page with a stack or with that longer message
        if (/<pre>.*(&nbsp;at |sent to the client)/s.test(body)) {
          body = body.replace(/(<pre>.*?)(: res\.|<br>).*(?=<\/pre>)/s, '$1')
          delete headers['content-length']
        }
        if (method === 'HEAD') delete headers['content-length']
        resolve([res.statusCode, headers, body])
      })
    })
    req.on('error', (err: NodeJS.ErrnoException) => resolve(['failed', err.code]))
    req.setTimeout(wait, () => {
      resolve(['no answer'])
      req.destroy()
    })
    req.end()
  })
}

async function run(express, entries, requests, wait: number): Promise<Result[]> {
  const log: string[] = []
  const app = express().disable('x-powered-by').set('env', 'test')
  app.set('views', FIXTURES).set('view engine', 'txt')
  app.engine('txt', (_file, options, callback) => {
    if (options.fail) throw new Error('engine')
    setImmediate(callback, null, 'a view')
  })
  add(express, app, entries, log, '')
  // 5.3.0's own final handler ends the process when two calls of next() get to it
  const server = http.createServer((req, res) => app(req, res, finalhandler(req, res, { env: 'test' })))
  const address = socketPath()
  await new Promise<void>((resolve) => void server.listen(address, resolve))
  const results: Result[] = []
  for (const r of requests) {
    const answer = await send(address, r, wait)
    // what still runs after the answer, one turn for each handler that goes on later
    for (let i = 0; i < wait / 10; i++) await turn()
    results.push({ answer, log: log.splice(0) })
  }
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  return results
}

describe('handlers that fail, against Express 5.3.0', function () {
  this.timeout(timeout(FUZZ.numRuns, 80))

  after(function () {
    fs.rmSync(FOLDER, { recursive: true })
  })

  it(`run in the same order and give the same answers, in ${FUZZ.numRuns} random apps`, async function () {
    await fc.assert(
      fc.asyncProperty(
        stack(2, act).filter((entries) => survives(entries) && !races(entries)),
        fc.array(request, { minLength: 2, maxLength: 4 }),
        async function (entries, requests) {
          const both = (wait: number) =>
            Promise.all([run(ours, entries, requests, wait), run(baseline, entries, requests, wait)])
          const same = (actual: Result[], expected: Result[]) => {
            const known = actual.map((r, i) => calls(entries, twice) && keptSlash(r, expected[i]!))
            assert.deepStrictEqual(
              actual.filter((_r, i) => !known[i]),
              expected.filter((_r, i) => !known[i])
            )
          }
          let [actual, expected] = await both(100)
          try {
            same(actual, expected)
          } catch {
            // a handler may never answer; on a slow machine, one that does may need longer
            ;[actual, expected] = await both(1000)
            same(actual, expected)
          }
        }
      ),
      FUZZ
    )
  })

  // with what 5.3.0 doesn't survive too. The test run fails on an error that nothing catches
  it(`never end the process, in ${FUZZ.numRuns} more, with files, views and body parsers`, async function () {
    const any = fc.oneof({ weight: 2, arbitrary: act }, { weight: 1, arbitrary: fc.constantFrom(...Object.keys(own)) })
    const requests = fc.array(
      fc.record({
        method: fc.constantFrom('GET', 'GET', 'POST', 'HEAD'),
        path: fc.constantFrom('/', '/a', '/a/b', '/blog', '/a/blog', '/name.txt')
      }),
      { minLength: 2, maxLength: 4 }
    )
    await fc.assert(
      fc.asyncProperty(any, stack(2, any), requests, async function (act, entries, requests) {
        await run(ours, [{ kind: 'param', act }, ...entries], requests, 50)
      }),
      { ...FUZZ, seed: FUZZ.seed + 1 }
    )
  })
})
