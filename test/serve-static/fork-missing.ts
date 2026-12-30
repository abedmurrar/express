// Not from upstream. `express.static()` asks Node for no error when there
// is no file, and calls next() itself (`_onMissing` in src/send/index.ts). What a
// client and the handlers after it see is compared with Express 5.3.0.

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import express from '../..'
import baseline from 'express-baseline'

const send = require('../../lib/send') as (req: unknown, path: string) => { error: (...args: unknown[]) => void }

type Create = typeof express

const ROOT = path.join(__dirname, '..', 'fixtures')

// a file is name.txt, a folder is blog, with index.html in it
const URLS = [
  '/none',
  '/none.txt',
  '/none/',
  '/none/none.html',
  '/name.txt',
  '/name.txt/',
  '/name.txt/none',
  '/name',
  '/blog',
  '/blog/',
  '/blog/none.html',
  '/',
  '/%00',
  '/%2e%2e/none',
  `/${'x'.repeat(300)}`
]

const OPTIONS = [
  undefined,
  { fallthrough: false },
  { extensions: ['txt'] },
  { extensions: ['none'] },
  { index: false },
  { redirect: false },
  { dotfiles: 'deny' }
] as const

/** Send each request to an app with express.static(), and list what comes back. */
async function answers(create: Create, root = ROOT, urls: readonly string[] = URLS): Promise<string[]> {
  const all: string[] = []
  for (const options of OPTIONS) {
    const app = create()
    app.use('/files', create.static(root, options as any))
    app.use((req, res) => void res.status(299).send(`next: ${req.url} ${req.baseUrl}`))
    // an error of ours has a code where one of 5.3.0 has none (docs/api/errors.md)
    app.use((err: any, _req: any, res: any, _next: unknown) => {
      const code = String(err.code).startsWith('EXPRESS_ERR') ? undefined : err.code
      res.status(298).send([err.status, code, err.syscall, err.message, err.expose].join())
    })
    const server = http.createServer(app)
    await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    try {
      for (const method of ['GET', 'HEAD']) {
        for (const url of urls) {
          const text = await new Promise<string>((resolve, reject) => {
            http
              .request({ port, host: '127.0.0.1', path: `/files${url}`, method, agent: false }, (res) => {
                let body = ''
                res.setEncoding('utf8').on('data', (part) => (body += part))
                res.on('end', () => resolve(`${res.statusCode} ${res.headers.location} ${body}`))
              })
              .on('error', reject)
              .end()
          })
          all.push(`${JSON.stringify(options)} ${method} ${url}: ${text}`)
        }
      }
    } finally {
      server.close()
    }
  }
  return all
}

describe('express.static() and a missing file (fork)', function () {
  it('answers as Express 5.3.0 does', async function () {
    const all = await answers(express)
    assert.deepStrictEqual(all, await answers(baseline as unknown as Create))
    for (const status of [200, 298, 299, 301])
      assert.ok(
        all.some((line) => line.includes(`: ${status} `)),
        `${status}`
      )
  })

  // a link to itself: a file that Node can't look for isn't a missing one
  it('passes on any other error, as Express 5.3.0 does', async function () {
    if (process.platform === 'win32') return this.skip()
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'express-static-'))
    try {
      fs.symlinkSync('loop', path.join(root, 'loop'))
      const all = await answers(express, root, ['/loop', '/loop/none'])
      assert.deepStrictEqual(all, await answers(baseline as unknown as Create, root, ['/loop', '/loop/none']))
      assert.ok(all[0]?.includes(': 298 undefined 500,ELOOP,stat,'), all[0])
    } finally {
      fs.rmSync(root, { recursive: true })
    }
  })

  it('gives a function that replaced fs.stat two arguments, as before', async function () {
    const expected = await answers(express)
    const { stat } = fs
    let calls = 0
    fs.stat = function (this: unknown, file: string, callback: () => void) {
      assert.strictEqual(arguments.length, 2)
      calls++
      stat(file, callback)
    } as unknown as typeof fs.stat
    try {
      assert.deepStrictEqual(await answers(express), expected)
    } finally {
      fs.stat = stat
    }
    assert.ok(calls > 0)
  })

  /** What an Express answers that was loaded while `stat` was in the place of `fs.stat`. */
  async function answersLoadedWith(stat: unknown): Promise<string[]> {
    const own = fs.stat
    const lib = path.join(__dirname, '..', '..', 'lib') + path.sep
    const loaded = Object.keys(require.cache).filter((file) => file.startsWith(lib))
    const modules = loaded.map((file) => require.cache[file])
    for (const file of loaded) delete require.cache[file]
    fs.stat = stat as typeof fs.stat
    try {
      return await answers(require('../../lib/express') as Create)
    } finally {
      fs.stat = own
      loaded.forEach((file, i) => (require.cache[file] = modules[i]))
    }
  }

  it('gives one that was there before Express two arguments too', async function () {
    const expected = await answers(express)
    const { stat } = fs
    let calls = 0
    const all = await answersLoadedWith(function (file: string, callback: () => void) {
      calls++
      stat(file, callback)
    })
    assert.deepStrictEqual(all, expected)
    assert.ok(calls > 0)
  })

  // Node.js 22 doesn't have the option: this does there what Node.js 24.15 and later do
  it('answers the same when Node gives no error', async function () {
    const expected = await answers(baseline as unknown as Create)
    const { stat } = fs
    let missing = 0
    const all = await answersLoadedWith(function (file: string, ...rest: unknown[]) {
      const callback = rest.pop() as (err: unknown, stats?: unknown) => void
      const [options] = rest as [{ throwIfNoEntry?: boolean } | undefined]
      stat(file, (err, stats) => {
        if (err?.code !== 'ENOENT' || options?.throwIfNoEntry !== false) return callback(err, stats)
        missing++
        callback(null, undefined)
      })
    })
    assert.deepStrictEqual(all, expected)
    assert.ok(missing > 0)
  })

  it('makes no error, unless something could read it', async function () {
    const proto = Object.getPrototypeOf(send({}, '/'))
    const { error } = proto
    let errors = 0
    proto.error = function (...args: unknown[]) {
      errors++
      return error.apply(this, args)
    }
    // Node.js before 24.15 always gives the error
    const none = await new Promise<number>((resolve) => {
      fs.stat(path.join(ROOT, 'none'), { throwIfNoEntry: false } as { bigint?: false }, (err) => resolve(err ? 1 : 0))
    })
    try {
      for (const [options, expected] of [
        [undefined, none],
        [{ fallthrough: false }, 1],
        [{ extensions: ['none'] }, 1]
      ] as const) {
        const app = express()
        app.use(express.static(ROOT, options as any))
        app.use((_req, res) => void res.send('next'))
        app.use((_err: unknown, _req: any, res: any, _next: unknown) => res.send('error'))
        const server = http.createServer(app)
        await new Promise<void>((resolve) => void server.listen(0, '127.0.0.1', resolve))
        errors = 0
        try {
          const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/none`)
          assert.strictEqual(await res.text(), options && 'fallthrough' in options ? 'error' : 'next')
        } finally {
          server.closeAllConnections()
          server.close()
        }
        assert.strictEqual(errors, expected, JSON.stringify(options))
      }
    } finally {
      proto.error = error
    }
  })
})
