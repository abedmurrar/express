// Ours, not upstream's: urlencoded() parses a flat UTF-8 body without qs
// (src/flat-query.ts). Each body must give what qs gives with the options
// body-parser 2.4.0 passes it, and everything else must still go to qs.
// test/property/query.ts fuzzes the parser itself.

import assert from 'node:assert'
import http from 'node:http'
import npmQs from 'qs'
import request from 'supertest'

import bodyParser from '../../lib/body-parser'
import { parseFlatQuery } from '../../lib/flat-query'
import qs from '../../lib/qs'

const TYPE = 'application/x-www-form-urlencoded'

// POST `body`, and give the response and how many times qs.parse ran.
async function post(options, body: string, type = TYPE) {
  const parser = bodyParser.urlencoded(options)
  const server = http.createServer(function (req: http.IncomingMessage & { body?: unknown }, res) {
    parser(req, res, function (err) {
      res.statusCode = err ? err.status : 200
      res.end(err ? err.type : JSON.stringify(req.body))
    })
  })
  const parse = qs.parse
  let calls = 0
  qs.parse = function () {
    calls++
    return parse.apply(this, arguments)
  }
  try {
    const res = await request(server).post('/').set('Content-Type', type).send(body)
    return { status: res.status, text: res.text, calls }
  } finally {
    qs.parse = parse
  }
}

describe('urlencoded() with a flat body (fork)', function () {
  const bodies = {
    'a login form': 'user=tobi&email=tobi%40example.com&remember=on',
    'spaces, "+" and a malformed escape': 'q=a+b%20c%2Bd&bad=%zz+x&half=%E2%82',
    'empty values, a key alone and empty parts': 'a=&b&&c=1&',
    'repeated keys': 'tag=a&tag=b&%74ag=c',
    'a key repeated 150 times': Array(150).fill('a=1').join('&'),
    'an empty key and the names of Object.prototype': '=x&__proto__=1&%5F_proto__=2&constructor=3&toString=4',
    'the UTF-8 sentinel, without charsetSentinel': 'utf8=%E2%9C%93&a=1'
  }

  for (const [name, body] of Object.entries(bodies)) {
    for (const extended of [true, false]) {
      it('parses ' + name + ' as qs does, without it (extended: ' + extended + ')', async function () {
        const count = body.split('&').length
        const expected = npmQs.parse(body, {
          allowPrototypes: true,
          arrayLimit: extended ? Math.max(100, count) : count,
          depth: extended ? 32 : 0
        })
        assert.deepStrictEqual(await post({ extended }, body), {
          status: 200,
          text: JSON.stringify(expected),
          calls: 0
        })
      })
    }
  }

  it('still refuses more parameters than parameterLimit', async function () {
    assert.deepStrictEqual(await post({ parameterLimit: 2 }, 'a=1&b=2'), {
      status: 200,
      text: '{"a":"1","b":"2"}',
      calls: 0
    })
    assert.deepStrictEqual(await post({ parameterLimit: 2 }, 'a=1&b=2&c=3'), {
      status: 413,
      text: 'parameters.too.many',
      calls: 0
    })
  })
})

describe('parseFlatQuery() (fork)', function () {
  // No request reaches this on 6.x: both callers' arrayLimit is at least the
  // number of parts. qs would give an object with numeric keys.
  it('leaves a key with more values than arrayLimit to qs', function () {
    assert.deepStrictEqual(parseFlatQuery('a=1&a=2', 1000, 2), { a: ['1', '2'] })
    assert.strictEqual(parseFlatQuery('a=1&a=2&a=3', 1000, 2), undefined)
  })
})

describe('urlencoded() with a body for qs (fork)', function () {
  const cases: [string, object, string, string, string][] = [
    ['brackets', { extended: true }, 'a[b]=1&c=2', TYPE, '{"a":{"b":"1"},"c":"2"}'],
    ['escaped brackets', { extended: true }, 'a%5Bb%5d=1', TYPE, '{"a":{"b":"1"}}'],
    ['brackets, not extended', { extended: false }, 'a[b]=1', TYPE, '{"a[b]":"1"}'],
    ['the sentinel, with charsetSentinel', { charsetSentinel: true }, 'utf8=%E2%9C%93&a=1', TYPE, '{"a":"1"}'],
    ['an iso-8859-1 body', {}, 'a=%E9', TYPE + '; charset=iso-8859-1', '{"a":"é"}']
  ]

  for (const [name, options, body, type, text] of cases) {
    it('parses ' + name, async function () {
      assert.deepStrictEqual(await post(options, body, type), { status: 200, text, calls: 1 })
    })
  }
})
