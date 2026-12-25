// Not from upstream. Edge cases for the fork's fix to res.format dropping
// the parameters of the type it picked: they are sent as the key has them,
// without `q`. The bug test itself is in test/regressions/response.js; a
// quoted value with a ";" is in test/fork-response-headers.js.

import express from '..'
import request from 'supertest'

function appWith(key, send = 'hey') {
  const app = express()
  app.get('/', function (req, res) {
    res.format({
      [key]: function () {
        res.send(send)
      }
    })
  })
  return app
}

describe('res.format with parameters in a key (fork)', function () {
  it('leaves out q, wherever it is', function (done) {
    request(appWith('text/html; q=0.5; foo=bar'))
      .get('/')
      .expect('Content-Type', 'text/html; foo=bar; charset=utf-8')
      .expect(200, done)
  })

  it('keeps a key that ends in ";" working', function (done) {
    request(appWith('text/plain;')).get('/').expect('Content-Type', 'text/plain; charset=utf-8').expect(200, done)
  })

  it('sends an extension key as before', function (done) {
    request(appWith('html')).get('/').expect('Content-Type', 'text/html; charset=utf-8').expect(200, done)
  })

  it('sends a key without parameters as before', function (done) {
    request(appWith('application/json', '{}'))
      .get('/')
      .expect('Content-Type', 'application/json; charset=utf-8')
      .expect(200, done)
  })
})
