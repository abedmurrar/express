// Not from upstream. Most requests to an app that has express.static() before
// its routes are for no file, and the middleware then makes no error any more:
// it calls next() (SendStream#_miss in src/send/index.ts). What next() gets and
// what is answered is compared with Express 5.3.0, for requests with and
// without a file, and for errors after the file was found.

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import express from '../..'
import baseline from 'express-baseline'

type Static = typeof express.static
type Options = Parameters<Static>[1]

const OPTIONS: Record<string, Options> = {
  'no options': undefined,
  'fallthrough: false': { fallthrough: false },
  'redirect: false': { redirect: false },
  'redirect: false, fallthrough: false': { redirect: false, fallthrough: false },
  'index: false': { index: false },
  'index: two names': { index: ['none.html', 'page.html'] },
  extensions: { extensions: ['none', 'html'] },
  'extensions, fallthrough: false': { extensions: ['none', 'html'], fallthrough: false },
  'dotfiles: deny': { dotfiles: 'deny' },
  'dotfiles: allow': { dotfiles: 'allow' },
  setHeaders: { setHeaders: (res) => void res.setHeader('X-Set', 'yes') }
}

const REQUESTS: Array<[path: string, headers?: Record<string, string>]> = [
  ['/a.txt'],
  ['/a.txt', { Range: 'bytes=100-200' }],
  ['/a.txt', { 'If-Match': '"other"' }],
  ['/a.txt/'],
  ['/a.txt/b'],
  ['/none'],
  ['/none.txt'],
  ['/none/'],
  ['/none/none'],
  ['/page'],
  ['/loop'],
  ['/'],
  ['/folder'],
  ['/folder/'],
  ['/folder/page'],
  ['/.hidden'],
  ['/.none'],
  ['/.folder/a.txt'],
  ['/../a.txt'],
  ['/folder/%2e%2e/%2e%2e/a.txt'],
  ['/%'],
  ['/a%00.txt'],
  ['/' + 'long'.repeat(1000)]
]

describe('express.static() without a file (fork)', function () {
  let root: string

  before(function () {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'express-miss-'))
    fs.mkdirSync(path.join(root, 'folder'))
    fs.mkdirSync(path.join(root, '.folder'))
    for (const name of ['a.txt', 'page.html', '.hidden', 'folder/page.html', '.folder/a.txt']) {
      fs.writeFileSync(path.join(root, name), 'text of ' + name)
    }
    // an error that doesn't mean "no file"; Windows lets only some users make links
    if (process.platform !== 'win32') fs.symlinkSync('loop', path.join(root, 'loop'))
  })

  after(function () {
    fs.rmSync(root, { recursive: true })
  })

  for (const [name, options] of Object.entries(OPTIONS)) {
    it('does what Express 5.3.0 does, with ' + name, async function () {
      const [ours, theirs] = await Promise.all([answers(express.static, options), answers(baseline.static, options)])
      assert.deepStrictEqual(ours, theirs)
    })
  }

  it('calls next() with nothing, and with the error once there is a file', async function () {
    const found = Object.fromEntries((await answers(express.static, undefined)).map(([key, , body]) => [key, body]))
    assert.strictEqual(found['/none'], 'next()')
    assert.strictEqual(found['/%'], 'next()')
    assert.strictEqual(found['/.hidden'], 'next()')
    assert.match(found['/a.txt If-Match'] as string, /^next\(412 /)
    assert.match(found['/a.txt Range'] as string, /^next\(416 /)
    if (process.platform !== 'win32') assert.match(found['/loop'] as string, /^next\(500 false Error: ELOOP/)
  })

  // [request, status and headers, body], in the order of REQUESTS
  async function answers(serve: Static, options: Options): Promise<Array<[string, unknown, string]>> {
    const handle = serve(root, options)
    const server = http.createServer(function (req, res) {
      handle(req as express.Request, res as express.Response, function (...args: unknown[]) {
        const [err] = args as Array<Error & { status: number; expose: boolean }>
        res.end(`next(${err === undefined ? '' : `${err.status} ${err.expose} ${err.name}: ${err.message}`})`)
        assert.strictEqual(args.length, err === undefined ? 0 : 1)
      })
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    const { port } = server.address() as AddressInfo
    try {
      return await Promise.all(
        REQUESTS.map(
          ([url, headers = {}]) =>
            new Promise<[string, unknown, string]>(function (resolve, reject) {
              http
                .get({ port, path: url, headers, agent: false }, function (res) {
                  const { date, ...rest } = res.headers
                  let body = ''
                  res.setEncoding('utf8')
                  res.on('data', (chunk) => (body += chunk))
                  res.on('end', () => resolve([[url, ...Object.keys(headers)].join(' '), [res.statusCode, rest], body]))
                })
                .on('error', reject)
            })
        )
      )
    } finally {
      server.close()
    }
  }
})
