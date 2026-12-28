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
const ready = () => process.send?.('ready'); const app = express()
if (step === 'plain') http.createServer(powered).listen(Number(port), '127.0.0.1', ready)
else if (step === 'classes') http.createServer(app.serverOptions(), powered).listen(Number(port), '127.0.0.1', ready)
else {
  if (scenario === 'mw10') for (let i = 0; i < 10; i++) app.use((req: any, res: any, next: any) => { res.locals.hits = (res.locals.hits ?? 0) + 1; next() })
  if (scenario === 'routes100') for (let i = 0; i < 100; i++) app.get(`/r${i}/:id`, (req: any, res: any) => text(res, req.params.id))
  else if (scenario === 'post-json') { if (step === 'parser') app.post('/echo', express.json(), (req: any, res: any) => json(res, req.body)); else app.post('/echo', read) }
  else app.get('/', (req: any, res: any) => text(res, 'Hello World!'))
  app.listen(Number(port), '127.0.0.1', ready)
}
