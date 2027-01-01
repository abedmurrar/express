// Random apps whose client leaves at a random moment: before a handler, in the middle of a
// body or of a file, or once the answer is there. What handlers, callbacks and error
// handlers get must be what they get on Express 5.3.0, every file must be closed, and
// nothing may end the process, also over HTTP/2 (6.x). The clients of the other random tests wait for their answer;
// test/robustness/aborts.ts has the usual cases one by one.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import http from 'node:http'
import http2 from 'node:http2'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Readable, pipeline } from 'node:stream'
import { setTimeout as delay, setImmediate as turn } from 'node:timers/promises'
import zlib from 'node:zlib'
import compression from 'compression'
import session from 'express-session'
import fc from 'fast-check'
import morgan from 'morgan'
import multer from 'multer'
import ours from '../..'
import baseline from 'express-baseline'
import { addLine, FUZZ, timeout } from './support'

const FOLDER = fs.mkdtempSync(path.join(os.tmpdir(), 'express-leaving-'))
// more than the connection takes at once, so the client leaves in the middle of it
const SIZES = { 'small.txt': 10, 'big.txt': 1_000_000 }

/** What a handler does. These go on. */
const GOES_ON = ['next', 'next', 'next', 'next later', 'type', 'flush', 'write', 'static missing']
const READS = ['json', 'text', 'raw', 'urlencoded']
/** These answer, or try to. */
const ANSWERS = [
  ...['send', 'buffer', 'object', 'status', 'redirect', 'format', 'end', 'write, end', 'pipeline', 'pipe', 'nothing'],
  ...['small.txt', 'big.txt', 'missing.txt', 'small.txt, callback', 'big.txt, callback', 'missing.txt, callback'],
  ...['download', 'static small.txt', 'static big.txt']
]
const FAILS = ['fail', 'throw', 'reject', 'reject later', 'send, next', 'send, fail', 'write, fail']
/** 5.3.0 doesn't survive a view that is ready after the answer (docs/fork/differences.md). */
const OWN = ['view', 'compression', 'session', 'morgan', 'multer']

const act = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...GOES_ON) },
  { weight: 2, arbitrary: fc.constantFrom(...READS) },
  { weight: 4, arbitrary: fc.constantFrom(...ANSWERS) },
  { weight: 2, arbitrary: fc.constantFrom(...FAILS) }
)

const stackOf = (any: fc.Arbitrary<string>) =>
  fc.array(
    fc.record({ kind: fc.constantFrom('use', 'use', 'use', 'get', 'error', 'router', 'param'), act: any, in: any }),
    {
      minLength: 1,
      maxLength: 5
    }
  )
type Entry = { kind: string; act: string; in: string }

// 'half' has a Content-Length and 'half chunked' has none
const BODIES = ['none', 'none', 'whole', 'half', 'half chunked', 'only its length']
const requestOf = (bodies: string[], types: string[]) =>
  fc.record({
    method: fc.constantFrom('GET', 'GET', 'POST', 'HEAD'),
    body: fc.constantFrom(...bodies),
    type: fc.constantFrom(...types),
    /** The handler, by its place in the order of calls, that sends the client away. */
    at: fc.nat(4),
    /** Whether that handler goes on before the server knows. */
    waits: fc.boolean()
  })
type Request = { method: string; body: string; type: string; at: number; waits: boolean }

const TYPES = ['application/json', 'text/plain', 'application/octet-stream', 'application/x-www-form-urlencoded']
const TEXT: Record<string, string> = {
  'application/json': `{"a":"${'x'.repeat(200)}"}`,
  'multipart/form-data; boundary=b': `--b\r\nContent-Disposition: form-data; name="f"; filename="f"\r\n\r\n${'x'.repeat(200)}\r\n--b--\r\n`
}

const show = (err): string =>
  // the fork's code for headers sent already is its own
  err instanceof Error
    ? `${err.name} ${err.message.split(': ')[0].replaceAll(FOLDER, '')} ${(err as any).status}`
    : `${err}`

interface Run extends Request {
  log: string[]
  express
  /** Sends the client away, and resolves once the server knows. */
  leave: () => Promise<unknown>
  calls: number
}

function perform(act: string, tag: string, run: Run, req, res, next): unknown {
  const callback = (err) => addLine(run.log, `${tag} callback ${show(err)} ${res.destroyed}`)
  const file = act.match(/^(static )?(\w+\.txt)(, callback)?$/)
  if (file?.[1]) {
    const { url } = req
    req.url = `/${file[2]}`
    return run.express.static(FOLDER)(req, res, (err) => next(err, (req.url = url)))
  }
  if (file) return res.sendFile(file[2], { root: FOLDER }, file[3] && callback)
  switch (act) {
    case 'next later':
      return void setImmediate(next)
    case 'type':
      // the headers of an answer to a client that has left count as sent on 6.x only
      return next(void (res.headersSent || res.type('txt')))
    case 'flush':
      return next(void res.flushHeaders())
    case 'write':
      return next(void res.write('a part '))
    case 'static missing':
      return run.express.static(path.join(FOLDER, 'none'))(req, res, next)
    case 'json':
    case 'text':
    case 'raw':
    case 'urlencoded':
      return run.express[act]({ type: () => true })(req, res, (err) => {
        addLine(run.log, `${tag} read ${show(err)} ${JSON.stringify(req.body)}`)
        next(err)
      })
    case 'send':
      return res.send('text')
    case 'buffer':
      return res.send(Buffer.from('bytes'))
    case 'object':
      return res.json({ a: 1 })
    case 'status':
      return res.sendStatus(404)
    case 'redirect':
      return res.redirect('/to')
    case 'format':
      return res.format({ text: () => res.send('text'), json: () => res.send({}) })
    case 'end':
      return res.end('the end', callback)
    case 'write, end':
      res.write('a part ')
      return void setImmediate(() => res.end('the end'))
    case 'pipeline':
      return pipeline(Readable.from(['a', 'b']), res, callback)
    case 'pipe':
      return Readable.from(['a', 'b']).pipe(res)
    case 'nothing':
      return
    case 'download':
      return res.download(path.join(FOLDER, 'small.txt'), callback)
    case 'view':
      return res.render('small')
    case 'fail':
      return next(new Error('failed'))
    case 'throw':
      throw new Error('thrown')
    case 'reject':
      return Promise.reject(new Error('rejected'))
    case 'reject later':
      return turn().then(() => Promise.reject(new Error('rejected later')))
    case 'send, next':
      return next(void res.send('text'))
    case 'send, fail':
      res.send('text')
      return next(new Error('after the answer'))
    case 'write, fail':
      res.write('a part ')
      return next(new Error('half way'))
    case 'compression':
      return compression({ threshold: 0 })(req, res, next)
    case 'session':
      return session({ secret: 's', resave: true, saveUninitialized: true })(req, res, next)
    case 'morgan':
      return morgan(':method :status', { stream: { write: (line) => addLine(run.log, line) } })(req, res, next)
    case 'multer':
      return multer().any()(req, res, next)
  }
  return next()
}

function add(target, { kind, act, in: inner }: Entry, tag: string, run: Run): void {
  const handler = (act: string, tag: string) =>
    function (req, res, next, err?) {
      // not `headersSent`, which 6.x sets for an answer to a client that has left too
      const seen = () => [res.statusCode, res.writableEnded, res.destroyed, req.destroyed, req.complete]
      addLine(run.log, `${tag} ${act} ${show(err)} ${seen()}`)
      if (run.calls++ !== run.at) return perform(act, tag, run, req, res, next)
      const left = run.leave()
      if (!run.waits) return perform(act, tag, run, req, res, next)
      return left.then(function () {
        addLine(run.log, `${tag} left ${seen()}`)
        return perform(act, tag, run, req, res, next)
      })
    }
  const own = handler(act, tag)
  if (kind === 'use') target.use((req, res, next) => own(req, res, next))
  else if (kind === 'get') target.all('/a', (req, res, next) => own(req, res, next))
  else if (kind === 'error') target.use((err, req, res, next) => own(req, res, next, err))
  else if (kind === 'param') {
    target.param(`p${tag}`, (req, res, next) => own(req, res, next))
    target.all(`/:p${tag}`, (_req, _res, next) => next())
  } else {
    const router = run.express.Router()
    const innerHandler = handler(inner, `${tag} inside`)
    router.use((req, res, next) => own(req, res, next))
    router.all('/a', (req, res, next) => innerHandler(req, res, next))
    target.use(router)
  }
}

// Without ports: thousands of short connections use up those of a Windows runner
let served = 0
const socketPath = (): string =>
  process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(FOLDER)}-${served++}` : path.join(FOLDER, `${served++}`)

/** The start of a request, and what it sends of its body. */
function textOf({ method, body, type }: Request): Buffer {
  const all = TEXT[type] ?? `a=${'x'.repeat(200)}`
  const sent = body === 'half gzip' ? zlib.gzipSync(all) : Buffer.from(all)
  const headers = [`${method} /a HTTP/1.1`, 'Host: h', `Content-Type: ${type}`]
  if (body === 'half chunked') headers.push('Transfer-Encoding: chunked')
  else if (body !== 'none') headers.push(`Content-Length: ${sent.length}`)
  if (body === 'half gzip') headers.push('Content-Encoding: gzip')
  const parts: Record<string, Buffer | string> = {
    whole: sent,
    half: sent.subarray(0, 50),
    'half gzip': sent.subarray(0, 15),
    'half chunked': `32\r\n${all.slice(0, 50)}\r\n`
  }
  return Buffer.concat([Buffer.from(`${headers.join('\r\n')}\r\n\r\n`), Buffer.from(parts[body] ?? '')])
}

const RST_STREAM = 3
function frame(type: number, flags: number, stream: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(9)
  head.writeUIntBE(payload.length, 0, 3)
  head.writeUInt16BE((type << 8) | flags, 3)
  head.writeUInt32BE(stream, 5)
  return Buffer.concat([head, payload])
}

/**
 * The same over HTTP/2, in frames (RFC 9113). Node's own client ends the body when it
 * cancels a request, so half a body would be a whole one.
 */
function framesOf({ method, body, type }: Request): Buffer {
  const all = Buffer.from(TEXT[type] ?? `a=${'x'.repeat(200)}`)
  const sent = body === 'half gzip' ? zlib.gzipSync(all) : all
  const headers = { ':method': method, ':scheme': 'http', ':authority': 'h', ':path': '/a', 'content-type': type }
  if (body !== 'none' && body !== 'half chunked') Object.assign(headers, { 'content-length': `${sent.length}` })
  if (body === 'half gzip') Object.assign(headers, { 'content-encoding': 'gzip' })
  // each as a literal, with the lengths of its name and value
  const block = Object.entries(headers).flatMap(([name, value]) => [
    Buffer.from([0, name.length]),
    Buffer.from(name),
    Buffer.from([value.length]),
    Buffer.from(value)
  ])
  const part = { whole: sent, 'half gzip': sent.subarray(0, 15), half: sent.subarray(0, 50) }[
    body.replace(' chunked', '')
  ]
  return Buffer.concat([
    Buffer.from('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'),
    // SETTINGS and WINDOW_UPDATE: as much of a file as the server likes
    frame(4, 0, 0, Buffer.from([0, 4, 0x7f, 0xff, 0xff, 0xff])),
    frame(8, 0, 0, Buffer.from([0x7f, 0xfe, 0xff, 0xff])),
    frame(1, body === 'none' ? 5 : 4, 1, Buffer.concat(block)),
    ...(part ? [frame(0, body === 'whole' ? 1 : 0, 1, part)] : [])
  ])
}

/** What one app does with one request whose client leaves. Over HTTP/2, it may cancel only the request. */
async function serve(express, entries: Entry[], request: Request, over?: 'cancel' | 'connection'): Promise<string[]> {
  const log: string[] = []
  const app = express().set('env', 'test').set('views', FOLDER).set('view engine', 'txt')
  app.engine('txt', (file, _options, callback) => fs.readFile(file, 'utf8', callback))
  const address = socketPath()
  let gone: Promise<unknown> | undefined
  const client = new net.Socket()
  const leave = () =>
    over === 'cancel' ? client.write(frame(RST_STREAM, 0, 1, Buffer.from([0, 0, 0, 8]))) : client.destroy()
  const run: Run = { ...request, log, express, calls: 0, leave: () => (leave(), gone!) }
  for (const [i, e] of entries.entries()) add(app, e, `${i}`, run)
  const handle = function (req, res) {
    gone = new Promise((resolve) => (over ? req.stream : req.socket).once('close', resolve))
    // a handler that writes after the end
    res.on('error', (err) => addLine(log, `response ${show(err)}`))
    app(req, res)
  }
  const server = over ? http2.createServer(handle) : http.createServer(handle)
  await new Promise<void>((resolve) => void server.listen(address, resolve))

  // a wait without an end would keep the whole test run from ending
  const end = Date.now() + 5000
  async function another(what: string): Promise<void> {
    if (Date.now() > end) {
      const active = process.getActiveResourcesInfo().join(' ')
      throw new Error(`${what} after 5 seconds: ${active}; ${JSON.stringify(log)}`)
    }
    await turn()
  }
  // all is done when nothing happens for some turns and no file is being read
  async function quiet(): Promise<void> {
    for (let same = 0, last = ''; same < 10; ) {
      await another('still busy')
      const now = `${log.length} ${client.bytesRead} ${process.getActiveResourcesInfo().filter((name) => /^FSReq|ZLIB/.test(name)).length}`
      same = now === last && now.endsWith(' 0') ? same + 1 : 0
      last = now
    }
  }
  client.on('error', () => {}).resume()
  client.connect(address, () => void client.write(over ? framesOf(request) : textOf(request)))
  while (!gone) await another('no request')
  await quiet()
  // a client that no handler sent away
  leave()
  let closed = false
  void gone.then(() => (closed = true))
  while (!closed) await another('the client is still there')
  await quiet()
  client.destroy()
  await new Promise((resolve) => server.close(resolve))
  return log
}

describe('clients that leave, in random apps', function () {
  this.timeout(timeout(FUZZ.numRuns, 80))

  before(function () {
    for (const [name, size] of Object.entries(SIZES)) fs.writeFileSync(path.join(FOLDER, name), 'x'.repeat(size))
  })

  after(function () {
    fs.rmSync(FOLDER, { recursive: true })
  })

  it(`give handlers, callbacks and error handlers what Express 5.3.0 does, in ${FUZZ.numRuns} apps`, async function () {
    await fc.assert(
      fc.asyncProperty(stackOf(act), requestOf(BODIES, TYPES), async function (entries, request) {
        // a file may be open before or after the server knows that the client has left
        const results = [new Set<string>(), new Set<string>()]
        for (let i = 0; i < 20; i++) {
          const both = [await serve(ours, entries, request), await serve(baseline, entries, request)]
          for (const [n, log] of both.entries()) results[n]!.add(log.join('\n'))
          if ([...results[0]!].some((log) => results[1]!.has(log))) return
          if (i === 19) assert.deepStrictEqual(both[0], both[1])
        }
      }),
      FUZZ
    )
  })

  // with what 5.3.0 doesn't survive too. The test run fails on an error that nothing catches
  it(`leave no file open and never end the process, in ${FUZZ.numRuns} more, with middleware`, async function () {
    const any = fc.oneof({ weight: 3, arbitrary: act }, { weight: 1, arbitrary: fc.constantFrom(...OWN) })
    const request = requestOf([...BODIES, 'half gzip'], [...TYPES, 'multipart/form-data; boundary=b'])
    const overs = fc.constantFrom(undefined, 'cancel' as const, 'connection' as const)
    const { createReadStream } = fs
    const opened = new Set<fs.ReadStream>()
    fs.createReadStream = function (...args: Parameters<typeof createReadStream>) {
      const stream = createReadStream(...args)
      opened.add(stream)
      return stream.once('close', () => opened.delete(stream))
    }
    try {
      await fc.assert(
        fc.asyncProperty(stackOf(any), request, overs, async function (entries, request, over) {
          await serve(ours, entries, request, over)
          for (let i = 0; i < 100 && opened.size > 0; i++) await delay(10)
          const open = [...opened].map((stream) => path.basename(`${stream.path}`))
          assert.deepStrictEqual(open, [], 'a file stays open')
        }),
        // each try with a file that stays open takes a second
        { ...FUZZ, seed: FUZZ.seed + 1, endOnFailure: true }
      )
    } finally {
      fs.createReadStream = createReadStream
    }
  })
})
