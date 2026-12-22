'use strict'

// 6.x: express.json refuses a body that secure-json-parse 4.1.1 refuses (a
// "__proto__" key, or a "constructor" key whose object has a "prototype"
// key, at any depth) with a 400, and gives what it gives for every other
// body. The bodies are JSON text built from those keys and ordinary ones,
// with any of a key's letters written as a \u escape, which JSON.parse reads
// as the same letter; values include strings that hold the key text, which
// the check's first test matches but its walk must let through.
// `secure-json-parse` is the npm package itself.

const assert = require('node:assert')
const { Buffer } = require('node:buffer')
const fc = require('fast-check')
const sjp = require('secure-json-parse')
const express = require('../../')
const { check, timeout, listen, PROPERTY } = require('./support')

const KEYS = ['__proto__', 'constructor', 'prototype', 'a', 'name', 'proto']

// a key as JSON text, with each letter escaped or not
const keyText = fc
  .tuple(fc.constantFrom(...KEYS), fc.array(fc.boolean(), { minLength: 11, maxLength: 11 }))
  .map(([key, escapes]) => {
    let out = ''
    for (let i = 0; i < key.length; i++) {
      out += escapes[i] ? '\\u' + key.charCodeAt(i).toString(16).padStart(4, '0') : key[i]
    }
    return '"' + out + '"'
  })

const scalarText = fc.oneof(
  fc.constantFrom('null', 'true', '1', '"x"', '"\\"__proto__\\":1"', '"\\"constructor\\": {}"'),
  keyText
)

const { value: valueText } = fc.letrec((tie) => ({
  value: fc.oneof({ depthSize: 'small', withCrossShrink: true }, scalarText, tie('object'), tie('array')),
  object: fc
    .array(fc.tuple(keyText, fc.constantFrom('', ' ', '\n'), tie('value')), { maxLength: 4 })
    .map((entries) => '{' + entries.map(([k, ws, v]) => k + ws + ':' + v).join(',') + '}'),
  array: fc.array(tie('value'), { maxLength: 3 }).map((items) => '[' + items.join(',') + ']')
}))

const bodyText = fc.oneof(
  valueText.filter((t) => t[0] === '{' || t[0] === '['),
  valueText.map((v) => '{"a":' + v + '}')
)

describe('property: express.json refuses what secure-json-parse refuses', function () {
  this.timeout(timeout(PROPERTY.numRuns, 8))

  let client
  let seen

  before(async function () {
    const app = express()
    app.use(express.json())
    app.post('/', function (req, res) {
      seen = req.body
      res.end()
    })
    app.use(function (err, req, res, next) {
      res.status(err.status).send(err.type + ': ' + err.message)
    })
    client = await listen(app)
  })

  after(function () {
    return client.close()
  })

  it('a 400 where secure-json-parse throws, and the same body otherwise', async function () {
    const statuses = { 200: 0, 400: 0 }
    await check(
      fc.asyncProperty(bodyText, async function (text) {
        let expected
        try {
          expected = { status: 200, body: JSON.stringify(sjp.parse(text)) }
        } catch (err) {
          expected = { status: 400, body: 'entity.parse.failed: ' + err.message }
        }
        seen = undefined
        const r = await client.request({
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) },
          body: text
        })
        const actual = { status: r.status, body: r.status === 200 ? JSON.stringify(seen) : r.body.toString() }
        assert.deepStrictEqual(actual, expected, text)
        statuses[actual.status]++
      })
    )
    // both kinds of body came up
    assert.ok(statuses[200] > 0 && statuses[400] > 0, JSON.stringify(statuses))
  })
})
