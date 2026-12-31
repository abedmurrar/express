// Not from upstream. 6.x: express.static() doesn't deliver a file for a path that
// disguises it, such as /%61dmin/a.txt or //admin/a.txt for /admin/a.txt. send decodes
// and normalizes a path, and app.use('/admin', checkLogin) compares it as it was
// written, so such a request got the file without the check.

import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import fc from 'fast-check'
import express from '../..'
import { serve } from '../security/support'
import { check, PROPERTY, timeout } from '../property/support'

describe('express.static(): disguised paths (fork)', function () {
  this.timeout(timeout(PROPERTY.numRuns, 20))

  let dir: string

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'express-disguised-'))
    fs.mkdirSync(path.join(dir, 'admin/deep'), { recursive: true })
    for (const name of ['admin/a-b_c.txt', 'admin/deep/~x1.txt', 'admin/index.html', 'page.html']) {
      fs.writeFileSync(path.join(dir, name), 'the file')
    }
  })

  after(() => fs.rmSync(dir, { recursive: true }))

  async function status(app, url: string): Promise<number> {
    const send = serve(app)
    const res = await send({ path: url })
    await send.close()
    assert.strictEqual(res.body.includes('the file'), res.status === 200)
    return res.status
  }

  const statics = (options?) => express().use(express.static(dir, options))

  it('delivers files for plain paths', async () => {
    const plain = ['/admin/a-b_c.txt', '/admin/deep/~x1.txt', '/admin/', '/page.html', '/page.html?a=//b/../%61#/./']
    for (const url of [...plain, 'http://localhost/page.html']) {
      assert.strictEqual(await status(statics(), url), 200, url)
    }
  })

  it('treats the file of a disguised path as missing', async () => {
    const disguised = [
      ...['/%61dmin/a-b_c.txt', '/admi%6E/a-b_c.txt', '/admin/a%2db_c.txt', '/admin/a-b%5Fc.txt', '/admin/a-b_c%2etxt'],
      ...['/admin/deep/%7ex1.txt', '/admin/deep/~x%31.txt', '/admin%2fa-b_c.txt', '/%2Fadmin/a-b_c.txt'],
      ...['//admin/a-b_c.txt', '/admin//a-b_c.txt', '/./admin/a-b_c.txt', '/admin/./a-b_c.txt'],
      ...['/admin/deep/../a-b_c.txt', '/%2e/admin/a-b_c.txt', '/admin/deep/%2e%2E/a-b_c.txt'],
      ...['//admin/', '/%61dmin/', 'http://localhost//page.html']
    ]
    for (const url of disguised) assert.strictEqual(await status(statics(), url), 404, url)
  })

  it('goes to the next handler, or to the error handler with fallthrough: false', async () => {
    const next = statics().use((_req, res) => void res.status(202).end())
    assert.strictEqual(await status(next, '//page.html'), 202)

    const errors: unknown[] = []
    const strict = statics({ fallthrough: false }).use(((err, _req, res, _next) => {
      errors.push(err.status, err.code)
      res.status(err.status).end()
    }) as express.ErrorRequestHandler)
    assert.strictEqual(await status(strict, '//page.html'), 404)
    assert.deepStrictEqual(errors, [404, 'EXPRESS_ERR_SEND_NOT_FOUND'])
  })

  it('looks for extensions too', async () => {
    assert.strictEqual(await status(statics({ extensions: ['html'] }), '/page'), 200)
    assert.strictEqual(await status(statics({ extensions: ['html'] }), '/%70age'), 404)
  })

  it('keeps the other answers: a redirect to a folder, a 403 and a 400', async () => {
    assert.strictEqual(await status(statics(), '//admin'), 301)
    assert.strictEqual(await status(statics(), '/admin/deep/..'), 301)
    assert.strictEqual(await status(statics({ fallthrough: false }), '/../page.html'), 403)
    assert.strictEqual(await status(statics({ fallthrough: false }), '/%2e%2e/page.html'), 403)
    assert.strictEqual(await status(statics({ fallthrough: false }), '/page.html%00'), 400)
  })

  it('takes every other encoded character, as clients differ in what they encode', async () => {
    const files = fs.mkdtempSync(path.join(os.tmpdir(), 'express-encoded-'))
    const send = serve(express().use(express.static(files)))
    // not in file names on Windows, or the end of the path in a URL
    const never = new Set('<>:"|?*/\\#%')
    for (let code = 0x21; code < 0x7f; code++) {
      const char = String.fromCharCode(code)
      if (never.has(char)) continue
      fs.writeFileSync(path.join(files, `a${char}b.txt`), 'the file')
      const encoded = `/a%${code.toString(16)}b.txt`
      assert.strictEqual((await send({ path: `/a${char}b.txt` })).status, 200, char)
      assert.strictEqual((await send({ path: encoded })).status, /[\w.~-]/.test(char) ? 404 : 200, encoded)
    }
    for (const name of ['a b.txt', '100%.txt', 'é.txt', '☃.txt', 'a#b.txt']) {
      fs.writeFileSync(path.join(files, name), 'the file')
      const encoded = '/' + encodeURIComponent(name)
      assert.strictEqual((await send({ path: encoded })).status, 200, encoded)
      assert.strictEqual((await send({ path: encoded.toLowerCase() })).status, 200, encoded.toLowerCase())
    }
    await send.close()
    fs.rmSync(files, { recursive: true })
  })

  // each piece can be put in without changing which file the decoded path leads to
  const spelledLetter = (char: string) =>
    fc.constantFrom(
      char,
      char,
      char,
      '%' + char.charCodeAt(0).toString(16),
      '%' + char.charCodeAt(0).toString(16).toUpperCase()
    )
  const slash = fc.constantFrom('/', '/', '/', '//', '/./', '/x/../', '/%2e/', '/%2E%2e/', '%2f', '/%2F', '\\', '%5c')
  const spelling = fc
    .tuple(...['/', ...'admin', '/', ...'a-b_c.txt'].map((char) => (char === '/' ? slash : spelledLetter(char))))
    .map((pieces) => pieces.join(''))
    .filter((url) => url.startsWith('/'))

  it('never delivers a file past a guard on its path, however the path is spelled', async () => {
    const app = express()
    app.use('/admin', (_req, res) => void res.sendStatus(401))
    app.use(express.static(dir))
    const send = serve(app)
    await check(
      fc.asyncProperty(spelling, async (url) => {
        const res = await send({ path: url })
        assert.ok(!res.body.includes('the file'), url)
      })
    )
    await send.close()
  })
})
