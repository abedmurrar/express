// Several requests at once in random apps: each one must do, see and answer exactly what it
// does on Express 5.3.0 when it is alone. The fork remembers more between requests than
// Express 5.3.0 does, such as headers, types and the paths of a router, and how far each
// request is in them. A mistake there could give one client what belongs to another.
//
// All requests of an app are held until every one has arrived. Then one at a time goes on, in
// a random order, from one wait of its handlers to the next. Each carries its own number in
// its URL, query, headers and body, and its handlers write down all they see of it, before
// and after each wait. test/robustness/concurrency.ts has 500 requests in one fixed app.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setImmediate as turn } from 'node:timers/promises'
import fc from 'fast-check'
import ours from '../..'
import baseline from 'express-baseline'
import { addLine, FUZZ, timeout } from './support'

const FIXTURES = path.join(__dirname, '../fixtures')
const NAME = path.join(FIXTURES, 'name.txt')

/** What a handler does after its waits. Most go on, so a request gets through many layers. */
const act = fc.oneof(
  { weight: 10, arbitrary: fc.constantFrom('next', 'next', 'next', 'locals', 'type', 'header', 'url', 'parse') },
  { weight: 2, arbitrary: fc.constantFrom('route', 'router', 'fail', 'reject') },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      ...['json', 'jsonp', 'text', 'object', 'buffer', 'file', 'download', 'redirect', 'format', 'view', 'status'],
      ...['cookie', 'parts', 'nothing new']
    )
  }
)
const step = fc.record({ waits: fc.constantFrom(0, 0, 1, 1, 2), act })
const steps = fc.array(step, { minLength: 1, maxLength: 3 })
const at = fc.constantFrom('/', '/a', '/b', '/:p', '/a/:p', '/:p/:q', '/a/b', '/a{/:p}', '/a/*rest')
const mount = fc.constantFrom('/', '/a', '/a', '/b', '/:p')

// Apps are only in apps: after one in a router, Express 5.3.0 goes on with its `req.app`
// (docs/fork/differences.md)
function stack(depth: number, inApp: boolean) {
  const kinds: { weight: number; arbitrary: fc.Arbitrary<Record<string, any>> }[] = [
    { weight: 3, arbitrary: fc.record({ kind: fc.constant('use'), at: mount, steps }) },
    { weight: 8, arbitrary: fc.record({ kind: fc.constantFrom('get', 'post', 'all'), at, steps }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('error'), at: mount, steps }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('param'), steps: fc.tuple(step) }) }
  ]
  if (depth > 0) {
    const router = { kind: fc.constant('router'), at: mount, mergeParams: fc.boolean(), stack: stack(depth - 1, false) }
    kinds.push({ weight: 2, arbitrary: fc.record(router) })
    if (inApp) {
      const app = { kind: fc.constant('app'), at: mount, stack: stack(depth - 1, true) }
      kinds.push({ weight: 1, arbitrary: fc.record(app) })
    }
    // routers at one path are gone past together, also those that start with a middleware such as a login check
    const check = fc.record({ kind: fc.constant('use'), at: fc.constant('/'), steps: fc.tuple(step) })
    const routes = fc.array(fc.record({ kind: fc.constant('get'), at, steps }), { minLength: 1, maxLength: 2 })
    const guarded = fc.tuple(check, routes).map(([first, rest]) => [first, ...rest])
    const group = fc.array(fc.oneof({ weight: 1, arbitrary: routes }, { weight: 3, arbitrary: guarded }), {
      minLength: 4,
      maxLength: 8
    })
    kinds.push({ weight: 2, arbitrary: fc.record({ kind: fc.constant('group'), at: fc.constant('/a'), group }) })
  }
  // an index needs eight layers
  return fc.oneof(
    fc.array(fc.oneof(...kinds), { minLength: 1, maxLength: 6 }),
    fc.array(fc.oneof(...kinds), { minLength: 8, maxLength: 12 })
  )
}

const ACCEPTS = ['*/*', 'text/html', 'application/json', 'text/plain;q=0.5, application/json;q=0.4', 'image/png']
const request = fc.record({
  method: fc.constantFrom('GET', 'GET', 'GET', 'POST', 'HEAD'),
  // "#" is the request's own number
  path: fc.constantFrom('/', '/a', '/b', '/a/#', '/#', '/#/b', '/a/b', '/a/b/#', '/A/#/', '/b/a/#', '/a/#/c%20#'),
  accept: fc.constantFrom(...ACCEPTS),
  json: fc.boolean()
})
type Request = { method: string; path: string; accept: string; json: boolean }

/** All a handler can see of its request and response. */
function seen(req, res): string {
  const { url, baseUrl, originalUrl, path, params, query, body, hostname, ip, secure, xhr, fresh } = req
  return JSON.stringify([
    ...[req.method, url, baseUrl, originalUrl, path, params, query, body, hostname, ip, secure, xhr, fresh],
    ...[req.get('x-id'), req.accepts(['html', 'json', 'text']), req.acceptsLanguages(['en', 'de']), req.is('json')],
    ...[req.route?.path, req.app.get('number'), res.app === req.app, res.req === req, req.res === res, res.locals],
    ...[res.statusCode, res.getHeaders()]
  ])
}

const numberOf = (req): string => req.headers['x-id']
// every response of its own, of a few types, lengths and codes
const answers: Record<string, (req, res, id: string) => void> = {
  json: (_req, res, id) => res.json({ id, list: [id] }),
  jsonp: (_req, res, id) => res.jsonp({ id }),
  text: (_req, res, id) => res.send(`text of ${id}`),
  object: (_req, res, id) => res.type(Number(id) % 2 ? 'json' : 'application/vnd.api+json').send({ id }),
  buffer: (_req, res, id) => res.send(Buffer.from(`bytes of ${id}`)),
  file: (_req, res, id) => res.sendFile(NAME, { headers: { 'X-File': id } }),
  download: (_req, res, id) => res.download(NAME, `${id}.txt`),
  redirect: (_req, res, id) => res.redirect(`/to/${id}`),
  format: (_req, res, id) =>
    res.format({
      text: () => res.send(`plain ${id}`),
      json: () => res.send({ id }),
      html: () => res.send(`<i>${id}</i>`)
    }),
  view: (_req, res, id) => res.render('name', { id }),
  status: (_req, res, id) => res.sendStatus(400 + Number(id)),
  cookie: (_req, res, id) => res.cookie('id', id, { maxAge: 1000, encode: String }).status(201).end(),
  parts: (_req, res, id) => {
    res.type('txt').write(`first ${id} `)
    setImmediate(() => res.end(`last ${id}`))
  },
  'nothing new': (_req, res, id) => res.set('ETag', `"${id}"`).status(304).end()
}

const failure = (status: number, id: string): Error =>
  Object.assign(new Error(`failed ${id}`), { status, headers: { 'X-Failed': id } })

interface Run {
  /** What each request's handlers saw. */
  logs: Record<string, string[]>
  /** Resolves when it is this request's turn. */
  pause: (id: string) => Promise<void>
  parse: (req, res, next) => void
}

function perform({ waits, act }, tag: string, run: Run, req, res, next): unknown {
  const id = numberOf(req)
  const log = (when: string) => addLine(run.logs[id], `${tag} ${when} ${seen(req, res)}`)
  log('start')
  const go = (): unknown => {
    switch (act) {
      case 'next':
        return next()
      case 'locals':
        res.locals[tag] = id
        return next()
      case 'type':
        res.type(Number(id) % 2 ? 'html' : 'json').vary(`X-${id}`)
        return next()
      case 'header':
        res.set('X-Own', id).append('X-All', `${tag} ${id}`)
        return next()
      case 'url':
        // the rest of the path stays, so the mount path of a router does too
        req.url = `${req.url.split('?')[0]}?rewritten=${id}`
        return next()
      case 'parse':
        return run.parse(req, res, next)
      case 'route':
      case 'router':
        return next(act)
      case 'fail':
        throw failure(400 + Number(id), id)
      case 'reject':
        return Promise.reject(failure(500 + Number(id), id))
    }
    answers[act](req, res, id)
  }
  if (waits === 0) return go()
  return (async () => {
    for (let i = 0; i < waits; i++) {
      await run.pause(id)
      log('after a wait')
    }
    return go()
  })()
}

function add(express, target, entries, run: Run, prefix: string): void {
  for (const [i, e] of entries.entries()) {
    const tag = prefix + i
    const handlers = e.steps?.map((s, n: number) => (req, res, next) => perform(s, `${tag}.${n}`, run, req, res, next))
    if (e.kind === 'error') {
      target.use(e.at, (err, req, res, next) => {
        addLine(run.logs[numberOf(req)], `${tag} error ${err}`)
        return perform(e.steps[0], tag, run, req, res, next)
      })
    } else if (e.kind === 'param') {
      target.param('p', (req, res, next, value) => perform(e.steps[0], `${tag} ${value}`, run, req, res, next))
    } else if (e.kind === 'group') {
      for (const [n, routes] of e.group.entries()) {
        const router = express.Router()
        add(express, router, routes, run, `${tag}/${n}/`)
        target.use(e.at, router)
      }
    } else if (e.stack) {
      const inner = e.kind === 'app' ? express().set('number', tag) : express.Router({ mergeParams: e.mergeParams })
      add(express, inner, e.stack, run, `${tag}/`)
      target.use(e.at, inner)
    } else if (e.kind === 'use') target.use(e.at, ...handlers)
    else target[e.kind](e.at, ...handlers)
  }
}

// Without ports: thousands of short connections use up those of a Windows runner
let served = 0
const FOLDER = fs.mkdtempSync(path.join(os.tmpdir(), 'express-interleaved-'))
const socketPath = (): string =>
  process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(FOLDER)}-${served++}` : path.join(FOLDER, `${served++}`)

function send(socketPath: string, r: Request, id: string): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const body = r.method === 'POST' ? (r.json ? JSON.stringify({ id, list: [id] }) : `broken ${id}`) : undefined
    const headers: Record<string, string> = {
      ...{ 'X-Id': id, Host: `host-${id}.example`, Accept: r.accept, 'Accept-Language': Number(id) % 2 ? 'de' : 'en' },
      'X-Forwarded-For': `192.0.2.${id}`
    }
    if (body !== undefined)
      Object.assign(headers, { 'Content-Type': 'application/json', 'Content-Length': `${body.length}` })
    const target = `${r.path.replaceAll('#', `n${id}`)}?id=${id}&callback=c${id}`
    const req = http.request({ socketPath, method: r.method, path: target, agent: false, headers }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => (text += chunk))
      res.on('error', reject)
      res.on('end', () => {
        const { date, ...rest } = res.headers
        // an error page, with the files and lines of each copy
        if (rest['content-security-policy']) {
          text = text.replace(/<br>.*(?=<\/pre>)/s, '')
          delete rest['content-length']
        }
        // the moment it is set
        if (rest['set-cookie']) rest['set-cookie'] = rest['set-cookie'].map((c) => c.replace(/Expires=[^;]*/, ''))
        resolve([res.statusCode, rest, text])
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

/** The answers and logs of `requests` in one app: all at once, in the order of `turns`, or one after another. */
async function serve(express, entries, requests: Request[], turns?: number[]) {
  const logs: Record<string, string[]> = {}
  for (const i of requests.keys()) logs[i] = []
  const waiting = new Map<string, () => void>()
  const pause = (id: string) => (turns ? new Promise<void>((go) => void waiting.set(id, go)) : Promise.resolve())
  const app = express().set('env', 'test').set('trust proxy', true).set('views', FIXTURES).set('view engine', 'txt')
  app.engine('txt', (_file, options, callback) => setImmediate(callback, null, `a view of ${options.id}`))
  add(express, app, entries, { logs, pause, parse: express.json() }, '')

  let arrived = 0
  const server = http.createServer((req, res) => {
    arrived++
    if (turns) waiting.set(numberOf(req), () => app(req, res))
    else app(req, res)
  })
  const address = socketPath()
  await new Promise<void>((resolve) => void server.listen(address, resolve))
  const answers: unknown[] = []
  if (turns) {
    let left = requests.length
    const all = requests.map((r, i) => send(address, r, `${i}`).finally(() => left--))
    for (let i = 0; left > 0; ) {
      await turn()
      if (arrived < requests.length || waiting.size === 0) continue
      const ids = [...waiting.keys()].sort()
      const id = ids[turns[i++ % turns.length] % ids.length]
      const go = waiting.get(id)
      waiting.delete(id)
      go()
    }
    answers.push(...(await Promise.all(all)))
  } else for (const [i, r] of requests.entries()) answers.push(await send(address, r, `${i}`))
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  return { answers, logs }
}

describe('several requests at once in random apps', function () {
  this.timeout(timeout(FUZZ.numRuns, 80))

  after(function () {
    fs.rmSync(FOLDER, { recursive: true })
  })

  it(`do, see and answer what each does alone on Express 5.3.0, in ${FUZZ.numRuns} apps`, async function () {
    await fc.assert(
      fc.asyncProperty(
        stack(2, true),
        fc.array(request, { minLength: 2, maxLength: 6 }),
        fc.array(fc.nat(1000), { minLength: 1, maxLength: 40 }),
        async function (entries, requests, turns) {
          const alone = await serve(baseline, entries, requests)
          const together = await serve(ours, entries, requests, turns)
          assert.deepStrictEqual(together, alone)
        }
      ),
      FUZZ
    )
  })
})
