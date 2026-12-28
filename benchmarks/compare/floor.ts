// Throwaway: node floor.ts <scenario> <port>. node:http alone, doing only the work Express's exact bytes need:
// the same headers through setHeader, the same ETag, the same body, and each scenario's own handler work.
import http from 'node:http'
import querystring from 'node:querystring'
import { hash } from 'node:crypto'
import { CHECKS } from './servers.ts'
import type { Scenario } from './servers.ts'
const [scenario, port] = process.argv.slice(2) as [Scenario, string]
const PAYLOAD = CHECKS.json.json
type Res = http.ServerResponse & { hits?: number }
function send(res: Res, type: string, body: string): void {
  res.setHeader('X-Powered-By', 'Express')
  res.setHeader('Content-Type', type)
  const len = Buffer.byteLength(body)
  res.setHeader('Content-Length', len)
  res.setHeader('ETag', `W/"${len.toString(16)}-${hash('sha1', body, 'base64').substring(0, 27)}"`)
  res.end(body)
}
const text = (res: Res, body: string) => send(res, 'text/html; charset=utf-8', body)
const json = (res: Res, body: unknown) => send(res, 'application/json; charset=utf-8', JSON.stringify(body))
const steps = Array.from({ length: 10 }, () => (req: http.IncomingMessage, res: Res, next: () => void) => { res.hits = (res.hits ?? 0) + 1; next() })
const HANDLERS: Record<Scenario, (req: http.IncomingMessage, res: Res) => void> = {
  hello: (req, res) => { if (req.method === 'GET' && req.url === '/') text(res, 'Hello World!') },
  json: (req, res) => { if (req.method === 'GET' && req.url === '/') json(res, PAYLOAD) },
  params: (req, res) => { const m = /^\/user\/([^/]+)$/.exec(req.url as string); if (m) text(res, decodeURIComponent(m[1] as string)) },
  mw10: (req, res) => { let i = 0; const next = (): void => { const s = steps[i++]; if (s) s(req, res, next); else text(res, 'Hello World!') }; next() },
  routes100: (req, res) => { const m = /^\/r99\/([^/]+)$/.exec(req.url as string); if (m) text(res, decodeURIComponent(m[1] as string)) },
  'post-json': (req, res) => { let s = ''; req.setEncoding('utf8'); req.on('data', (c: string) => { s += c }); req.on('end', () => json(res, JSON.parse(s))) },
  'not-found': (req, res) => {
    res.setHeader('X-Powered-By', 'Express'); res.statusCode = 404
    const body = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Cannot GET ${req.url}</pre>\n</body>\n</html>\n`
    res.setHeader('Content-Security-Policy', "default-src 'none'"); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Content-Length', Buffer.byteLength(body)); res.end(body)
  },
  query: (req, res) => { const u = req.url as string; const i = u.indexOf('?'); json(res, { ...querystring.parse(u.slice(i + 1)) }) }
}
http.createServer(HANDLERS[scenario]).listen(Number(port), '127.0.0.1', () => process.send?.('ready'))
