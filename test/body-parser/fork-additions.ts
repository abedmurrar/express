// Ours, not upstream's: cases upstream's suite doesn't reach, which the
// coverage gate needs. Each one checks upstream's behaviour, and passes on the
// npm body-parser 2.4.0 too (with its own qs in place of ours).

import assert from 'node:assert'
import http from 'node:http'
import { PassThrough } from 'node:stream'
import zlib from 'node:zlib'
import request from 'supertest'

import bodyParser from '../../lib/body-parser'
import qs from '../../lib/qs'

describe('body-parser fork additions', function () {
  describe('json({ strict: false })', function () {
    it('should parse an empty body as {}', function (done) {
      request(createServer(bodyParser.json({ strict: false })))
        .post('/')
        .set('Content-Type', 'application/json')
        .send('')
        .expect(200, '{}', done)
    })

    it('should 400 on malformed JSON with the native message', function (done) {
      request(createServer(bodyParser.json({ strict: false })))
        .post('/')
        .set('Content-Type', 'application/json')
        .send('{"a":')
        .expect(400, /^\[entity\.parse\.failed\] /, done)
    })
  })

  describe('json({ reviver }) throwing', function () {
    it('should keep only the message and stack of the thrown error', function (done) {
      const server = createServer(
        bodyParser.json({
          reviver: function () {
            throw Object.assign(new SyntaxError('reviver failed'), { code: 'E_REVIVER', detail: 1 })
          }
        })
      )

      request(server)
        .post('/')
        .set('Content-Type', 'application/json')
        .send('{"a":1}')
        .expect(400, '[entity.parse.failed] reviver failed|code:undefined|detail:undefined', done)
    })
  })

  describe('a compressed body in a stream that is not a request of Node.js', function () {
    // as in tests that call a parser without a server
    it('should be read, though it has no `complete`', function (done) {
      const headers = { 'content-type': 'application/json', 'content-encoding': 'gzip', 'transfer-encoding': 'chunked' }
      const req: any = Object.assign(new PassThrough(), { headers, method: 'POST', url: '/' })

      bodyParser.json()(req, {} as any, function (err) {
        if (err) return done(err)
        assert.deepStrictEqual(req.body, { a: 1 })
        done()
      })
      req.end(zlib.gzipSync('{"a":1}'))
    })
  })

  describe('urlencoded() when qs throws something other than a RangeError', function () {
    let parse

    beforeEach(function () {
      parse = qs.parse
      qs.parse = function () {
        throw new TypeError('qs failed')
      }
    })

    afterEach(function () {
      qs.parse = parse
    })

    it('should pass the error on as a 400', function (done) {
      request(createServer(bodyParser.urlencoded({ extended: true })))
        .post('/')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send('a[b]=1')
        .expect(400, '[entity.parse.failed] qs failed|code:undefined|detail:undefined', done)
    })
  })
})

function createServer(parser) {
  return http.createServer(function (req: http.IncomingMessage & { body?: unknown }, res) {
    parser(req, res, function (err) {
      if (err) {
        res.statusCode = err.status
        res.end('[' + err.type + '] ' + err.message + '|code:' + err.code + '|detail:' + err.detail)
        return
      }

      res.statusCode = 200
      res.end(JSON.stringify(req.body))
    })
  })
}
