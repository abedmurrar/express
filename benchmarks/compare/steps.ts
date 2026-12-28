// Throwaway: node steps.ts <step> <scenario> <port> <express dir>. The same bytes from the leanest server, adding one part of Express at a time.
import http from 'node:http'
import { createRequire } from 'node:module'
import { hash } from 'node:crypto'
const [step, scenario, port, dir] = process.argv.slice(2) as [string, string, string, string]
const express = createRequire(import.meta.url)(dir)
type Res = http.ServerResponse & { hits?: number }; type Req = http.IncomingMessage
function send(res: Res, type: string, body: string): void {
  res.setHeader('Content-Type', type)
  const len = Buffer.byteLength(body)
  res.setHeader('Content-Length', len)
  res.setHeader('ETag', `W/"${len.toString(16)}-${hash('sha1', body, 'base64').substring(0, 27)}"`)
  res.end(body)
}
const text = (res: Res, body: string) => send(res, 'text/html; charset=utf-8', body)
const json = (res: Res, body: unknown) => send(res, 'application/json; charset=utf-8', JSON.stringify(body))
const read = (req: Req, res: Res) => { let s = ''; req.setEncoding('utf8'); req.on('data', (c: string) => { s += c }); req.on('end', () => json(res, JSON.parse(s))) }
const hits = Array.from({ length: 10 }, () => (req: Req, res: Res, next: () => void) => { res.hits = (res.hits ?? 0) + 1; next() })
const LEAN: Record<string, (req: Req, res: Res) => void> = {
  hello: (req, res) => { if (req.method === 'GET' && req.url === '/') text(res, 'Hello World!') },
  mw10: (req, res) => { let i = 0; const next = (): void => { const s = hits[i++]; if (s) s(req, res, next); else text(res, 'Hello World!') }; next() },
  routes100: (req, res) => { const m = /^\/r99\/([^/]+)$/.exec(req.url as string); if (m) text(res, decodeURIComponent(m[1] as string)) },
  'post-json': read
}
const lean = LEAN[scenario]; const powered = (req: Req, res: Res) => { res.setHeader('X-Powered-By', 'Express'); lean(req, res) }
// The body parser, one part at a time
const load = createRequire(import.meta.url); const lib = (n: string) => load(`${dir}/lib/${n}`)
const byHand = (req: any, next: any) => { let s = ''; req.setEncoding('utf8'); req.on('data', (c: string) => { s += c }); req.on('end', () => { req.body = JSON.parse(s); next() }) }
const checks = () => { const typeis = lib('type-is'); const contentType = lib('content-type'); const finished = lib('on-finished'); return (req: any) => !finished.isFinished(req) && Number(req.headers['content-length']) > 0 && typeis(req, ['application/json']) && (contentType.parse(req.headers['content-type']).parameters.charset?.toLowerCase() ?? 'utf-8') === 'utf-8' }
const raw = () => { const getBody = lib('raw-body'); const charset = lib('charset'); const ok = checks(); return (req: any, res: any, next: any) => { if (!ok(req)) return next(); getBody(req, { length: req.headers['content-length'], encoding: null, limit: 102400 }, (err: any, buf: any) => { if (err) return next(err); req.body = JSON.parse(charset.decode(buf, 'utf-8')); next() }) } }
// One check at a time, after reading req.headers
const upTo = (n: number) => { const typeis = lib('type-is'); const contentType = lib('content-type'); return (req: any, res: any, next: any) => {
  const h = req.headers; if (n > 1 && !typeis.is(h['content-type'], ['application/json'])) return next()
  if (n > 2 && (contentType.parse(h['content-type']).parameters.charset?.toLowerCase() ?? 'utf-8') !== 'utf-8') return next()
  byHand(req, next) } }
const PARSERS: Record<string, () => (req: any, res: any, next: any) => void> = {
  hand: () => (req, res, next) => byHand(req, next),
  headers: () => upTo(1), typed: () => upTo(2), charset: () => upTo(3),
  checks: () => { const ok = checks(); return (req, res, next) => { if (ok(req)) byHand(req, next); else next() } },
  rawplain: () => { load('node:async_hooks').AsyncResource = class { runInAsyncScope(fn: any, self: any, ...a: any[]) { return fn.apply(self, a) } }; return raw() },
  raw
}
const ready = () => process.send?.('ready'); const app = express()
if (step === 'plainread') http.createServer((req, res) => { if (req.headers['if-none-match'] === undefined) powered(req, res) }).listen(Number(port), '127.0.0.1', ready)
else if (step === 'plain') http.createServer(powered).listen(Number(port), '127.0.0.1', ready)
else if (step === 'classes') http.createServer(app.serverOptions(), powered).listen(Number(port), '127.0.0.1', ready)
else {
  if (scenario === 'mw10') for (let i = 0; i < 10; i++) app.use((req: any, res: any, next: any) => { res.locals.hits = (res.locals.hits ?? 0) + 1; next() })
  if (scenario === 'routes100') for (let i = 0; i < 100; i++) app.get(`/r${i}/:id`, (req: any, res: any) => text(res, req.params.id))
  else if (scenario === 'post-json' && PARSERS[step]) app.post('/echo', PARSERS[step](), (req: any, res: any) => json(res, req.body))
  else if (scenario === 'post-json') { if (step === 'parser') app.post('/echo', express.json(), (req: any, res: any) => json(res, req.body)); else app.post('/echo', read) }
  else if (step === 'routerread') app.get('/', (req: any, res: any) => { if (req.headers['if-none-match'] === undefined) text(res, 'Hello World!') })
  else app.get('/', (req: any, res: any) => text(res, 'Hello World!'))
  app.listen(Number(port), '127.0.0.1', ready)
}
