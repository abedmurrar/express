// Not from upstream. `send` finds a hidden file without splitting the path into
// its parts, and decodes a path only when something in it is encoded
// (containsDotFile and decode in src/send/index.ts). What a request for each of
// these paths gets is compared with Express 5.3.0. No such file exists: with
// `dotfiles: 'deny'`, a hidden one is a 403 and any other a 404.

import assert from 'node:assert'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import express from '../..'
import baseline from 'express-baseline'

const ROOT = path.join(__dirname, 'fixtures', 'no-such-folder')

const PATHS = [
  '/',
  '/a',
  '/a.b',
  '/a.b.c',
  '/a.',
  '/a./b',
  '/a..b',
  '/a/b.c/d.e',
  '/.a',
  '/.a/b',
  '/a/.b',
  '/a/.b/c',
  '/a.b/.c',
  '/..a',
  '/a/..b',
  '/...',
  '/a/.../b',
  '/.',
  '/./a',
  '/a/.',
  '/a/./b',
  '/..',
  '/a/..',
  '/a/../.b',
  '/a/../b',
  '//.a',
  '/.a/',
  '/a.b/',
  '/%2ea',
  '/a%2f.b',
  '/a%2F%2eb',
  '/a%5c.b',
  '/a%2e',
  '/%2e%2e/a',
  '/%C3%A9',
  '/%C3%A9/.a',
  '/%c3',
  '/%',
  '/a%',
  '/a%zz',
  '/a%00',
  '/.a%00',
  '/%25.a',
  '/%252ea'
]

/** Without the text of the error, which names files of each version. */
function shape(code: unknown, message: string): string {
  return `${code} ${message.split('\n')[0]?.replace(ROOT, '')}`
}

async function answers(create: typeof express): Promise<string[]> {
  const app = create()
  for (const dotfiles of ['deny', 'ignore', 'allow'] as const) {
    app.use(`/static-${dotfiles}`, create.static(ROOT, { dotfiles, fallthrough: false }))
    // the path of the request as it is, with a root and without
    app.use(`/root-${dotfiles}`, (req, res, next) => void res.sendFile(req.url, { root: ROOT, dotfiles }, next))
    app.use(`/whole-${dotfiles}`, (req, res, next) => void res.sendFile(ROOT + req.url, { dotfiles }, next))
  }
  app.use((err: any, _req: any, res: any, _next: unknown) => void res.status(200).send(shape(err.status, err.message)))
  const server = http.createServer(app)
  await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const all: string[] = []
  try {
    for (const way of ['static', 'root', 'whole']) {
      for (const dotfiles of ['deny', 'ignore', 'allow']) {
        for (const url of PATHS) {
          const text = await new Promise<string>((resolve, reject) => {
            http
              .get({ port, host: '127.0.0.1', path: `/${way}-${dotfiles}${url}`, agent: false }, (res) => {
                let body = ''
                res.setEncoding('utf8').on('data', (part) => (body += part))
                res.on('end', () => resolve(`${res.statusCode} ${body}`))
              })
              .on('error', reject)
          })
          all.push(`${way} ${dotfiles} ${url}: ${text}`)
        }
      }
    }
  } finally {
    server.close()
  }
  return all
}

describe('send: the checks of a path (fork)', function () {
  it('answer as Express 5.3.0 does', async function () {
    const all = await answers(express)
    assert.deepStrictEqual(all, await answers(baseline as unknown as typeof express))
    // so that the paths do tell the cases apart
    const status = (start: string) => all.find((line) => line.startsWith(`${start}: `))?.match(/: 200 (\d+)/)?.[1]
    for (const way of ['static', 'root', 'whole']) {
      assert.strictEqual(status(`${way} deny /a.b`), '404')
      assert.strictEqual(status(`${way} deny /a/.b`), '403')
      assert.strictEqual(status(`${way} allow /a/.b`), '404')
      // res.sendFile() encodes the path it is given
      assert.strictEqual(status(`${way} deny /a%`), way === 'static' ? '400' : '404')
    }
  })
})
