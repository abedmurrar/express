// Differential fuzzing against Express 5.3.0 of express.static(), res.sendFile()
// and res.download(). The scenarios of test/differential have one option or one
// header each; what they do together is where a file's answer goes wrong, such as
// `index` with a directory's redirect, or a range of a file the client has. Every
// case is one way of sending with random options, asked for random names and paths
// with random conditional headers, on both copies. The answers must be the same,
// and what the callback and the error handler get.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import fc from 'fast-check'
import baseline from 'express-baseline'
import ours from '../..'
import { close, request, serve } from '../differential/support'
import { FUZZ, timeout } from './support'

const MODIFIED = 1700000000.25
const files: Record<string, string | Buffer> = {
  'outside.txt': 'outside',
  'root/index.html': '<p>root</p>',
  'root/a.txt': 'hello world',
  'root/ü.txt': 'uml',
  'root/sp ace.txt': 'space',
  'root/.hidden': 'hidden',
  'root/.well-known/x.txt': 'well-known',
  'root/dir/index.html': '<p>dir</p>',
  'root/dir/b.json': '{"b":1}',
  'root/dir/.dot/in.txt': 'dot',
  'root/empty': '',
  'root/noext': 'noext',
  'root/a.txt.gz': 'gz',
  'root/p%20q.txt': 'percent',
  'root/noindex/c.html': '<p>c</p>',
  'root/d.html/e.txt': 'e',
  'root/page': 'plain page',
  'root/page.html': '<p>page</p>',
  'root/big.bin': Buffer.alloc(100_000, 'ab'),
  'root/un.unknownext': 'unknown'
}

const encoded = (names: string[]) => names.map((name) => encodeURIComponent(name).replaceAll('%2F', '/'))
const usual = encoded([
  ...['a.txt', 'a.txt', 'a.txt', 'ü.txt', 'sp ace.txt', 'dir/b.json', 'noext', 'a.txt.gz', 'page.html'],
  // an index, and names that the `extensions` option completes
  ...['', 'dir/', 'page', 'd']
])
const names = encoded([
  ...['', 'index.html', '.hidden', '.well-known/x.txt', 'dir', 'dir/', 'dir/index.html', 'dir/.dot/in.txt', 'empty'],
  ...['p%20q.txt', 'noindex', 'noindex/', 'd', 'd.html', 'd.html/e.txt', 'page', 'big.bin', 'un.unknownext', 'link'],
  ...['link/b.json', 'broken', 'none', 'none/', 'a.txt/', 'a.txt/x', 'dir//b.json', 'x'.repeat(300)]
])

// as a client could write them, to get out of the root or to another host
const raw = [
  ...[
    '..',
    '../outside.txt',
    'dir/../a.txt',
    'dir/../../outside.txt',
    '%2e%2e/outside.txt',
    '..%2foutside.txt',
    '%',
    '%zz'
  ],
  ...[
    'dir%2fb.json',
    'a.txt%00',
    '\\..\\outside.txt',
    '..%5coutside.txt',
    './a.txt',
    '.',
    './',
    '/',
    '/a.txt',
    'dir/..'
  ],
  ...[
    'dir/.',
    'dir?x=1',
    'dir?',
    'dir/?q',
    '%64ir',
    'a%2etxt',
    '%c3',
    'a.txt;v=1',
    '/evil.com/%2e%2e',
    '//evil.com/dir/..'
  ],
  ...['%20', '+', 'dir%5c', '%2ehidden', '%5c%5cevil.com/..']
]

/** A record with up to `max` of these keys, each with one of its values. */
function some(max: number, values: Record<string, readonly unknown[]>) {
  const pairs = Object.entries(values).map(([key, of]) => fc.tuple(fc.constant(key), fc.constantFrom(...of)))
  return fc
    .uniqueArray(fc.oneof(...pairs), { maxLength: max, selector: ([key]) => key })
    .map((chosen) => Object.fromEntries(chosen) as Record<string, any>)
}

const common = {
  dotfiles: ['allow', 'deny', 'ignore', undefined],
  lastModified: [true, false],
  acceptRanges: [true, false],
  cacheControl: [true, false],
  maxAge: [0, 1500, '1d', Infinity, -5, 'x'],
  immutable: [true, false],
  end: [0, 3, 8, 100]
}

const setHeaders = {
  type: (res) => res.setHeader('Content-Type', 'text/x-set'),
  cache: (res) => res.setHeader('Cache-Control', 'no-store'),
  etag: (res, file, stat) => res.setHeader('ETag', `"${stat.size}"`),
  status: (res) => (res.statusCode = 203)
}

const options = {
  static: some(4, {
    ...common,
    etag: [true, false],
    fallthrough: [true, false],
    redirect: [true, false],
    setHeaders: Object.keys(setHeaders)
  }),
  // `etag` for one file is only in the fork
  file: some(4, {
    ...common,
    headers: [
      { 'Content-Type': 'text/x-own' },
      { etag: '"own"' },
      { 'Cache-Control': 'private' },
      { 'Last-Modified': 'Tue, 14 Nov 2023 22:13:20 GMT' },
      { 'Content-Disposition': 'inline' },
      { 'X-B': ['1', '2'] }
    ]
  })
}

const settings = {
  type: (res) => res.type('text/x-before'),
  etag: (res) => res.set('ETag', '"before"'),
  status: (res) => res.status(202),
  range: (res) => res.set('Accept-Ranges', 'none')
}

const etagOf = (size: number) => `W/"${size.toString(16)}-${(MODIFIED * 1000).toString(16)}"`
const tags = [
  '*',
  '"x"',
  etagOf(11),
  etagOf(11).slice(2),
  `"x", ${etagOf(11)}`,
  etagOf(10),
  '""',
  'W/"',
  '"own"',
  '"11"'
]
const dates = [
  'Tue, 14 Nov 2023 22:13:20 GMT',
  'Tue, 14 Nov 2023 22:13:19 GMT',
  'Mon, 01 Jan 2035 00:00:00 GMT',
  'bad',
  '2023-11-14T22:13:20.250Z'
]

const app = fc
  .record({
    how: fc.constantFrom('static', 'static', 'sendFile', 'absolute', 'download'),
    static: options.static,
    file: options.file,
    // often, since each only does something for a few names or with a range
    often: fc.record(
      {
        index: fc.constantFrom(
          false,
          'b.json',
          ['none', 'c.html'],
          ['dir', 'b.json', 'index.html'],
          '',
          [],
          '../a.txt'
        ),
        extensions: fc.constantFrom(false, 'html', ['html', 'txt'], ['txt.gz'], ['.txt']),
        start: fc.constantFrom(0, 1, 4, 100)
      },
      { requiredKeys: [] }
    ),
    mount: fc.constantFrom('/', '/', '/m', '/m/'),
    root: fc.oneof(
      { weight: 4, arbitrary: fc.constant('') },
      fc.constantFrom('/', '/dir/..', '/.well-known', '/dir', '/none', '/a.txt')
    ),
    etag: fc.constantFrom(undefined, undefined, false, 'strong'),
    name: fc.constantFrom(undefined, 'n.pdf', 'ü".txt', '../x.html'),
    callback: fc.boolean(),
    before: fc.constantFrom(undefined, undefined, undefined, ...Object.keys(settings)),
    strict: fc.boolean()
  })
  .map(({ static: forStatic, file, often, ...rest }) => ({
    ...rest,
    options: { ...(rest.how === 'static' ? forStatic : file), ...often }
  }))
  // 5.3.0 sends one byte too many for these, or a negative Content-Length
  // (test/send/fork-changed-file.ts)
  .filter(({ options }) => !(options.end < options.start))

const sent = fc.record({
  method: fc.constantFrom('GET', 'GET', 'GET', 'HEAD', 'POST'),
  path: fc.oneof(
    { weight: 5, arbitrary: fc.constantFrom(...usual) },
    { weight: 3, arbitrary: fc.constantFrom(...names) },
    { weight: 2, arbitrary: fc.constantFrom(...raw) }
  ),
  headers: some(3, {
    'if-none-match': tags,
    'if-modified-since': dates,
    'if-match': tags.slice(1),
    'if-unmodified-since': dates,
    range: ['bytes=0-3', 'bytes=2-', 'bytes=-4', 'bytes=100-200', 'bytes=0-1,3-4', 'bytes=5-2', 'bytes=x', 'items=0-3'],
    'if-range': [...tags, ...dates],
    'cache-control': ['no-cache', 'max-age=0']
  })
})

/** Whether another spelling of the path, with fewer signs, leads to the same file. */
function disguised(url: string): boolean {
  const [pathname] = url.split('?') as [string]
  const plain = pathname.replace(/%[0-9a-f]{2}/gi, (code) => {
    const char = String.fromCharCode(Number.parseInt(code.slice(1), 16))
    return /[\w.~/\\-]/.test(char) ? char : code
  })
  return plain !== pathname || plain.includes('\\') || path.posix.normalize(plain) !== plain
}

/** Whether a file was found: no redirect to a folder, no 405, and nothing about a missing file or a bad path. */
const hasFile = (answer) =>
  ![301, 405].includes(answer.status) &&
  !answer.log.some((line: string) => /^passed on|^error \w+,40[0345],/.test(line))

describe('differential fuzzing of files against Express 5.3.0', function () {
  const runs = { seed: FUZZ.seed, numRuns: FUZZ.numRuns }
  this.timeout(timeout(runs.numRuns, 25))
  let dir: string

  before(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'files-'))
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(dir, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, content)
      fs.utimesSync(file, MODIFIED, MODIFIED)
    }
    // Windows lets only some users make links
    if (process.platform !== 'win32') {
      fs.symlinkSync('dir', path.join(dir, 'root', 'link'))
      fs.symlinkSync('gone', path.join(dir, 'root', 'broken'))
    }
  })

  after(function () {
    fs.rmSync(dir, { recursive: true })
  })

  function setup(c, log: string[]) {
    return function (app, express) {
      const root = path.join(dir, 'root') + c.root
      app.set('env', 'test')
      app.disable('x-powered-by')
      if (c.etag !== undefined) app.set('etag', c.etag)
      if (c.strict) app.enable('strict routing')
      if (c.before) app.use((req, res, next) => (settings[c.before](res), next()))

      if (c.how === 'static') {
        app.use(c.mount, express.static(root, { ...c.options, setHeaders: setHeaders[c.options.setHeaders] }))
      } else {
        app.use(c.mount, function (req, res, next) {
          let file = req.path.slice(1)
          try {
            file = decodeURIComponent(file)
          } catch {}

          function sent(err) {
            log.push(`callback ${err && [err.status, err.message, res.headersSent]}`)
            if (err) res.headersSent ? res.destroy() : next(err)
          }
          const callback = c.callback ? sent : undefined

          if (c.how === 'sendFile') res.sendFile(file, { ...c.options, root }, callback)
          else if (c.how === 'absolute') res.sendFile(`${root}/${file}`, c.options, callback)
          else if (c.name === undefined) res.download(`${root}/${file}`, callback)
          else res.download(file, c.name, { ...c.options, root }, callback)
        })
      }

      app.use(function (req, res) {
        log.push(`passed on ${req.url} ${res.statusCode} ${JSON.stringify(res.getHeaders())}`)
        res.status(404).send('none')
      })
      app.use(function (err, req, res, _next) {
        log.push(`error ${[err.name, err.status, err.message, err.expose, JSON.stringify(err.headers)]}`)
        if (res.headersSent) return res.destroy()
        res
          .status(err.status || 500)
          .set(err.headers || {})
          .send(err.message)
      })
    }
  }

  async function run(express, c, requests) {
    const log: string[] = []
    const server = await serve(express, setup(c, log))
    const results = []
    for (const { method, path, headers } of requests) {
      const { rawHeaders, ...response } = await request(server, {
        method,
        path: `${c.mount.replace(/\/$/, '')}/${path}`,
        headers
      })
      results.push({ ...response, log: log.splice(0) })
    }
    await close(server)
    return results
  }

  it(`give the same answers as on Express 5.3.0, for ${runs.numRuns} random ways to send`, async function () {
    await fc.assert(
      fc.asyncProperty(app, fc.array(sent, { minLength: 6, maxLength: 6 }), async function (c, requests) {
        const [expected, actual] = await Promise.all([run(baseline, c, requests), run(ours, c, requests)])
        // 6.x: express.static() doesn't deliver a file for a path that disguises it
        if (c.how === 'static') {
          for (const [i, { path }] of requests.entries()) {
            if (!disguised(`/${path}`) || !hasFile(expected[i])) continue
            assert.ok(!hasFile(actual[i]), path)
            expected[i] = actual[i]
          }
        }
        assert.deepStrictEqual(actual, expected)
      }),
      runs
    )
  })
})
