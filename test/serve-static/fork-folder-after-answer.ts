// Not from upstream. express.static() finds a folder after the app has answered, for
// example with a timeout's 503 while the disk was still looking. The redirect to the
// folder's path with a slash threw then, out of the callback of fs.stat, and ended the
// process. Now the error handler gets the error that a file gives there.

import assert from 'node:assert'
import path from 'node:path'
import express from '../..'
import { serve } from '../security/support'

const ROOT = path.join(__dirname, '..', 'fixtures')

for (const [what, url] of [
  ['a folder', '/blog'],
  ['a file', '/name.txt']
] as const) {
  describe(`express.static() with ${what}, after the answer (fork)`, () => {
    for (const fallthrough of [true, false]) {
      it(`gives the error handler an error, with fallthrough: ${fallthrough}`, async () => {
        const app = express()
        app.use((_req, res, next) => {
          res.status(503).send('too late')
          next()
        })
        app.use(express.static(ROOT, { fallthrough }))
        const seen = new Promise((resolve) => {
          app.use(((err, req, res, _next) => {
            resolve([err.status, err.code, err.message, req.url, res.statusCode, res.getHeader('Location')])
          }) as express.ErrorRequestHandler)
        })
        const send = serve(app)
        const { status, body } = await send({ path: url })
        assert.deepStrictEqual([status, body], [503, 'too late'])
        const message = "Can't set headers after they are sent."
        assert.deepStrictEqual(await seen, [500, 'EXPRESS_ERR_SEND_HEADERS_SENT', message, url, 503, undefined])
        await send.close()
      })
    }
  })
}
