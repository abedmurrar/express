// Not from upstream. An app, express.static() and the methods of res called without a
// server, with a response made by hand, as unit tests do. Express 5.3.0 needs only the
// functions that it calls: setHeader(), getHeader(), removeHeader() and end(). The fork
// asks Node's response more, such as hasHeader(), and must not ask a mock for it.

import assert from 'node:assert'
import path from 'node:path'
import { Readable } from 'node:stream'
import baseline from 'express-baseline'
import npmSend from 'send'
import { onSixX } from './differential/support'
import express from '..'
import ourSend from '../lib/send'

const FILES = path.join(__dirname, 'fixtures')

const kinds = {
  'with functions of its own': () => ({}),
  'that inherits from express.response': (express) => Object.create(express.response)
}

function mock(express, kind: string, done: () => void) {
  const headers: Record<string, unknown> = {}
  const own = {
    statusCode: 200,
    headers,
    body: '',
    setHeader(name: string, value) {
      headers[name.toLowerCase()] = value
    },
    getHeader: (name: string) => headers[name.toLowerCase()],
    removeHeader(name: string) {
      delete headers[name.toLowerCase()]
    },
    end(text = '') {
      own.body += text
      done()
    }
  }
  const res = kinds[kind](express)
  for (const [name, value] of Object.entries(own)) {
    Object.defineProperty(res, name, { value, writable: true, enumerable: true, configurable: true })
  }
  return { res, answer: () => ({ status: res.statusCode, headers, body: own.body }) }
}

const calls = {
  'an app without a route': (express, req, res) => {
    const app = express()
    app(req, res)
  },
  'an app whose handler fails': (express, req, res) => {
    const app = express()
    app.set('env', 'test')
    app.use((_req, res, next) => {
      res.set('Content-Encoding', 'gzip')
      next(Object.assign(new Error('failed'), { status: 503, stack: 'Error: failed' }))
    })
    app(req, res)
  },
  'an app that answers': (express, req, res) => {
    const app = express()
    app.get('/:name', (req, res) => res.status(201).json(req.params))
    app(req, res)
  },
  'express.static() for a file that the client has': (express, req, res) => {
    req.headers['if-none-match'] = '*'
    express.static(FILES, { lastModified: false, etag: false })(req, res, assert.fail)
  }
}

describe('a response made by hand', function () {
  for (const kind of Object.keys(kinds)) {
    for (const [name, call] of Object.entries(calls)) {
      it(`${kind}: ${name}`, async function () {
        const answers = []
        for (const copy of [onSixX(baseline), express]) {
          answers.push(
            await new Promise((resolve) => {
              const { res, answer } = mock(copy, kind, () => setImmediate(() => resolve(answer())))
              // the 404 page needs a request that is a stream, on Express 5.3.0 too
              const req = Object.assign(Readable.from([]), { method: 'GET', url: '/name.txt', headers: {} })
              call(copy, req, res)
            })
          )
        }
        assert.deepStrictEqual(answers[1], answers[0])
      })
    }
  }
})

// Express 5.3.0 never calls getHeader() for these; the fork asks for a Transfer-Encoding
const withoutGetHeader = {
  'OPTIONS for a route': (express, req, res) => {
    const router = express.Router()
    router.get('/tobi', assert.fail)
    router({ ...req, method: 'OPTIONS' }, res, assert.fail)
  },
  'express.static() for another method': (express, req, res) => {
    express.static(FILES, { fallthrough: false })({ ...req, method: 'POST' }, res, assert.fail)
  },
  'express.static() for a folder': (express, req, res) => {
    express.static(FILES)({ ...req, url: '/blog' }, res, assert.fail)
  },
  'send for a folder': (express, req, res) => {
    const send = express === baseline ? npmSend : ourSend
    send(req, '/blog', { root: FILES }).pipe(res)
  }
}

describe('a response made by hand without getHeader()', function () {
  for (const [name, call] of Object.entries(withoutGetHeader)) {
    it(name, async function () {
      const answers = []
      for (const copy of [baseline, express]) {
        answers.push(
          await new Promise((resolve) => {
            const made = mock(copy, 'with functions of its own', () => resolve(made.answer()))
            made.res.getHeader = undefined
            call(copy, { url: '/tobi', method: 'GET', headers: {} }, made.res)
          })
        )
      }
      assert.strictEqual(typeof answers[0].headers['content-length'], name.includes('method') ? 'string' : 'number')
      assert.deepStrictEqual(answers[1], answers[0])
    })
  }
})
