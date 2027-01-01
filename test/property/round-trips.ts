// Properties that must hold without another Express to compare with: what goes in
// comes back. The comparisons with Express 5.3.0 in this folder can't find a bug that
// both have. Route parameters, queries, cookies, ETags and ranges have such properties
// in routing.ts, query.ts, cookies.ts, etag.ts and range.ts.

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import zlib from 'node:zlib'
import contentDisposition from 'content-disposition-2.0.1'
import fc from 'fast-check'
import express from '../../'
import { check, listen, PROPERTY, timeout } from './support'

// any text that can be encoded in a URL, and often the characters that have a meaning
// in a URL, a header or a path
const text = fc
  .oneof(
    fc.string({ unit: 'grapheme' }),
    fc.string({ unit: 'binary' }),
    fc.string({ unit: fc.constantFrom(...'%+;,="\\/ .?#&[]\'()é☃\u{1F600}\t') })
  )
  .filter((str) => str.isWellFormed())
// a name that every file system takes, Windows' too
const fileName = text
  .map((str) => str.replace(/[\0-\x1f\x7f-\x9f/\\:*?"<>|]/g, '').replace(/[. ]+$/, ''))
  .filter((name) => name !== '' && Buffer.byteLength(name) < 200)

const compress = {
  identity: (body: Buffer) => body,
  gzip: zlib.gzipSync,
  deflate: zlib.deflateSync,
  br: zlib.brotliCompressSync
}

const without = (headers, name: string) => Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name))
const json = (value) => JSON.parse(JSON.stringify(value))

describe('property: what goes in comes back', function () {
  this.timeout(timeout(PROPERTY.numRuns, 20))

  let client
  let dir: string
  let handler

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'express-round-trips-'))
    const app = express()
    app.use('/files', express.static(dir))
    app.use((req, res, next) => handler(req, res, next))
    client = await listen(app)
  })

  after(async () => {
    await client.close()
    fs.rmSync(dir, { recursive: true })
  })

  it('a file with any name, from express.static() and res.sendFile()', () =>
    check(
      fc.asyncProperty(fileName, async (name) => {
        fs.writeFileSync(path.join(dir, name), 'in ' + name)
        handler = (req, res) => (req.path === '/' ? res.sendFile(name, { root: dir }) : res.sendStatus(404))
        for (const url of ['/files/' + encodeURIComponent(name), '/']) {
          const res = await client.request({ path: url })
          // dotfiles are ignored
          if (name.startsWith('.')) assert.strictEqual(res.status, 404)
          else assert.deepStrictEqual([res.status, res.body.toString()], [200, 'in ' + name])
        }
      })
    ))

  it('a form, with the simple and the extended parser', () =>
    check(
      fc.asyncProperty(
        fc.boolean(),
        // brackets nest, and the extended parser drops the names of Object.prototype
        fc.dictionary(
          text.filter((key) => key !== '' && !/[[\]]/.test(key) && !(key in {})),
          text,
          { maxKeys: 5 }
        ),
        async (extended, form) => {
          const parse = express.urlencoded({ extended })
          handler = (req, res, next) => parse(req, res, (err) => (err ? next(err) : res.json(req.body ?? {})))
          const res = await client.request({
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(form).toString()
          })
          assert.deepStrictEqual(JSON.parse(res.body), json(form))
        }
      )
    ))

  // express.json() refuses this key (MIGRATING-6.md), and a browser that runs the answer of
  // res.jsonp() as JavaScript sets an object's prototype with it
  const withoutProto = fc.jsonValue().filter((value) => !JSON.stringify(value).includes('"__proto__"'))

  it('a JSON body, compressed or not', () =>
    check(
      fc.asyncProperty(
        withoutProto,
        fc.constantFrom<(keyof typeof compress)[]>('identity', 'gzip', 'deflate', 'br'),
        async (value, encoding) => {
          const parse = express.json({ strict: false })
          handler = (req, res, next) => parse(req, res, (err) => (err ? next(err) : res.json(req.body)))
          const body = compress[encoding](Buffer.from(JSON.stringify(value)))
          const res = await client.request({
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': body.length,
              'Content-Encoding': encoding
            },
            body
          })
          assert.strictEqual(res.body.toString(), JSON.stringify(value))
        }
      )
    ))

  it('the name of a download, from Content-Disposition', () =>
    check(
      fc.asyncProperty(
        text.filter((name) => name !== ''),
        async (name) => {
          handler = (_req, res) => res.attachment(name).end()
          const res = await client.request({})
          const { type, parameters } = contentDisposition.parse(res.headers['content-disposition'])
          assert.deepStrictEqual([type, parameters.filename], ['attachment', path.basename(name)])
        }
      )
    ))

  it('HEAD has the status and the headers of GET, and no body', () =>
    check(
      fc.asyncProperty(
        fc.constantFrom('send', 'json', 'sendFile', 'sendStatus', 'redirect', 'format'),
        text,
        fc.constantFrom(200, 201, 204, 205, 304, 404),
        async (method, value, status) => {
          fs.writeFileSync(path.join(dir, 'head.txt'), value)
          handler = (_req, res) => {
            if (method === 'sendFile') res.sendFile('head.txt', { root: dir })
            else if (method === 'sendStatus') res.sendStatus(status)
            else if (method === 'redirect') res.redirect('/' + encodeURIComponent(value))
            else if (method === 'format') res.format({ text: () => res.send(value), json: () => res.json(value) })
            else res.status(status)[method](value)
          }
          const get = await client.request({})
          const head = await client.request({ method: 'HEAD' })
          assert.deepStrictEqual(
            [head.status, without(head.headers, 'date'), head.body.length],
            [get.status, without(get.headers, 'date'), 0]
          )
          const length = get.headers['content-length']
          if (length !== undefined && get.status !== 304) assert.strictEqual(Number(length), get.body.length)
        }
      )
    ))

  it('the target of a redirect to an encoded path', () =>
    check(
      fc.asyncProperty(text, async (value) => {
        const url = '/go/' + encodeURIComponent(value) + '?q=' + encodeURIComponent(value)
        handler = (_req, res) => res.redirect(url)
        const res = await client.request({})
        assert.strictEqual(
          new URL(res.headers.location, 'http://a.example').href,
          new URL(url, 'http://a.example').href
        )
      })
    ))

  it('the URLs of res.links()', () =>
    check(
      fc.asyncProperty(
        fc.dictionary(fc.constantFrom('next', 'last', 'prev'), fc.webUrl({ withQueryParameters: true }), {
          minKeys: 1
        }),
        async (links) => {
          handler = (_req, res) => res.links(links).end()
          const res = await client.request({})
          const found = [...res.headers.link.matchAll(/<([^>]*)>; rel="([^"]*)"/g)]
          assert.deepStrictEqual(Object.fromEntries(found.map(([, url, rel]) => [rel, url])), { ...links })
        }
      )
    ))

  it('the value of res.jsonp(), for the callback', () =>
    check(
      fc.asyncProperty(withoutProto, async (value) => {
        handler = (_req, res) => res.jsonp(value)
        const res = await client.request({ path: '/?callback=cb' })
        const found = []
        vm.runInNewContext(res.body.toString(), { cb: (got) => found.push(JSON.stringify(got)) })
        assert.deepStrictEqual(found, [JSON.stringify(value)])
      })
    ))
})
