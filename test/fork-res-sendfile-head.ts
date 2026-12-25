// res.sendFile() calls back with no error after a HEAD request for a file
// found through the `extensions` option or an index file. A HEAD response
// ends with no body stream, so res.sendFile() knows the transfer was not
// aborted only from send's `file` event, which send emits from three places;
// mutation testing found that nothing checked the last two.

import assert from 'node:assert'
import path from 'node:path'
import express from '../'
import request from 'supertest'

const FIXTURES = path.join(__dirname, 'fixtures')

// An app that sends `file` with `options`, and the error its callback got.
function app(file: string, options: Record<string, unknown>) {
  let called: (err: unknown) => void = function () {}
  const result = new Promise(function (resolve) {
    called = resolve
  })
  const app = express()
  app.get('/', function (req, res) {
    res.sendFile(file, options, function (err) {
      called(err)
    })
  })
  return { app, result }
}

describe('res.sendFile() after HEAD', function () {
  it('calls back with no error for a file found through extensions', async function () {
    const { app: server, result } = app(path.join(FIXTURES, 'name'), { extensions: ['txt'] })
    await request(server).head('/').expect(200)
    assert.strictEqual(await result, undefined)
  })

  it('calls back with no error for an index file', async function () {
    const { app: server, result } = app(path.join(FIXTURES, 'blog') + path.sep, {})
    await request(server).head('/').expect(200)
    assert.strictEqual(await result, undefined)
  })
})
