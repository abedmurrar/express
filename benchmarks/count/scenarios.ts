// The Express apps that the instruction counter drives, one per scenario.
// They match the Express servers in benchmarks/compare/servers.ts, so both
// benchmarks measure the same work: the throughput one over real sockets,
// this one in-process (see worker.ts). Four are only counted here: `format`,
// content negotiation (`res.format` on a browser's Accept header), which the
// other frameworks there don't have built in, `post-form`, a flat form body
// read with `express.urlencoded()`, `static`, a 12-byte file sent by
// `express.static()`, `listen`, `hello` with its request and response made as
// `app.listen()` makes them, and `json-304` and `static-304`, `json` and
// `static` for a client that has the answer already.

import { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'

export type Scenario =
  | 'hello'
  | 'json'
  | 'params'
  | 'mw10'
  | 'routes100'
  | 'post-json'
  | 'not-found'
  | 'query'
  | 'format'
  | 'post-form'
  | 'static'
  | 'listen'
  | 'json-304'
  | 'static-304'

export const SCENARIOS: readonly Scenario[] = [
  'hello',
  'json',
  'params',
  'mw10',
  'routes100',
  'post-json',
  'not-found',
  'query',
  'format',
  'post-form',
  'static',
  'listen',
  'json-304',
  'static-304'
]

export interface Request {
  method: 'GET' | 'POST'
  path: string
  body?: string
  // the body's Content-Type, application/json when not given
  type?: string
  // more request headers, besides Host
  headers?: Record<string, string>
  // what the first response must look like, so a scenario that answers
  // differently fails instead of measuring something else
  status: number
  text?: string
}

export const PAYLOAD = { hello: 'world', n: 42, list: [1, 2, 3], nested: { a: true, b: 'x' } }
const POST_BODY = JSON.stringify({ user: 'tobi', tags: ['a', 'b'], n: 7 })
// a flat query string, read with the extended ("qs") query parser
export const QUERY = 'q=express+router&page=2&sort=desc&limit=20&tag=a&tag=b'
export const QUERY_RESULT = { q: 'express router', page: '2', sort: 'desc', limit: '20', tag: ['a', 'b'] }
// a contact form, as a browser sends it
const FORM = 'name=Tobi+Ferret&email=tobi%40example.com&message=hello+there&subscribe=on&tag=a&tag=b'
const FORM_RESULT = {
  name: 'Tobi Ferret',
  email: 'tobi@example.com',
  message: 'hello there',
  subscribe: 'on',
  tag: ['a', 'b']
}
// What Chrome sends for a page
const BROWSER_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7'

export const REQUESTS: Record<Scenario, Request> = {
  hello: { method: 'GET', path: '/', status: 200, text: 'Hello World!' },
  json: { method: 'GET', path: '/', status: 200, text: JSON.stringify(PAYLOAD) },
  params: { method: 'GET', path: '/user/abc', status: 200, text: 'abc' },
  mw10: { method: 'GET', path: '/', status: 200, text: 'Hello World!' },
  routes100: { method: 'GET', path: '/r99/abc', status: 200, text: 'abc' },
  'post-json': { method: 'POST', path: '/echo', body: POST_BODY, status: 200, text: POST_BODY },
  'not-found': { method: 'GET', path: '/nope', status: 404 },
  query: { method: 'GET', path: `/search?${QUERY}`, status: 200, text: JSON.stringify(QUERY_RESULT) },
  format: { method: 'GET', path: '/', headers: { accept: BROWSER_ACCEPT }, status: 200, text: '<p>Hello World!</p>' },
  'post-form': {
    method: 'POST',
    path: '/form',
    body: FORM,
    type: 'application/x-www-form-urlencoded',
    status: 200,
    text: JSON.stringify(FORM_RESULT)
  },
  static: { method: 'GET', path: '/hello.txt', status: 200, text: 'Hello World!' },
  listen: { method: 'GET', path: '/', status: 200, text: 'Hello World!' },
  'json-304': { method: 'GET', path: '/', headers: { 'if-none-match': '*' }, status: 304, text: '' },
  'static-304': { method: 'GET', path: '/hello.txt', headers: { 'if-none-match': '*' }, status: 304, text: '' }
}

// The parts of Express these apps use. The harness loads Express from a
// directory at run time, so it has no type package to import.
export interface ExpressRequest extends IncomingMessage {
  params: Record<string, string>
  body: unknown
  query: unknown
}

export interface ExpressResponse extends ServerResponse {
  locals: Record<string, unknown>
  send(body: string): void
  json(body: unknown): void
  format(handlers: Record<string, () => void>): void
}

export interface ServerClasses {
  IncomingMessage: typeof IncomingMessage
  ServerResponse: typeof ServerResponse
}

type Handler = (req: ExpressRequest, res: ExpressResponse, next: () => void) => void

export interface App {
  (req: IncomingMessage, res: ServerResponse): void
  // missing in Express 5.3.0
  serverOptions?(): ServerClasses
  set(setting: string, value: unknown): void
  use(handler: Handler): void
  get(path: string, ...handlers: Handler[]): void
  post(path: string, ...handlers: Handler[]): void
}

export interface ExpressModule {
  (): App
  json(): Handler
  urlencoded(options: { extended: boolean }): Handler
  static(root: string): Handler
}

/**
 * The classes a server makes the scenario's requests and responses with. Node's
 * own for `http.createServer(app)`, so Express changes the prototypes of each
 * pair. For `listen`, the ones `app.listen()` passes to its server, which need
 * no change (Express 5.3.0 has none: its `app.listen()` uses Node's too).
 */
export function serverClasses(app: App, scenario: Scenario): ServerClasses {
  return (scenario === 'listen' && app.serverOptions?.()) || { IncomingMessage, ServerResponse }
}

const MIDDLEWARE = 10
const ROUTES = 100

export function createApp(express: ExpressModule, scenario: Scenario): App {
  const app = express()
  if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req, res, next) => {
        res.locals.hits = ((res.locals.hits as number | undefined) ?? 0) + 1
        next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) {
      app.get(`/r${i}/:id`, (req, res) => {
        res.send(req.params.id as string)
      })
    }
  }
  if (scenario === 'params') {
    app.get('/user/:id', (req, res) => {
      res.send(req.params.id as string)
    })
  }
  if (scenario === 'json' || scenario === 'json-304') {
    app.get('/', (req, res) => {
      res.json(PAYLOAD)
    })
  }
  if (scenario === 'post-json') {
    app.post('/echo', express.json(), (req, res) => {
      res.json(req.body)
    })
  }
  if (scenario === 'post-form') {
    app.post('/form', express.urlencoded({ extended: true }), (req, res) => {
      res.json(req.body)
    })
  }
  if (scenario === 'static' || scenario === 'static-304') {
    app.use(express.static(path.join(import.meta.dirname, 'public')))
  }
  if (scenario === 'query') {
    app.set('query parser', 'extended')
    app.get('/search', (req, res) => {
      res.json(req.query)
    })
  }
  if (scenario === 'format') {
    app.get('/', (req, res) => {
      res.format({
        json: () => res.json(PAYLOAD),
        html: () => res.send('<p>Hello World!</p>')
      })
    })
  }
  if (scenario === 'hello' || scenario === 'mw10' || scenario === 'listen') {
    app.get('/', (req, res) => {
      res.send('Hello World!')
    })
  }
  return app
}
