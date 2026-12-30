// Express 5.3.0 parses the query string at every read of `req.query`. The fork
// parses it once per request and makes a new object at each read, so a handler
// sees what it sees on 5.3.0. `express-baseline` is Express 5.3.0.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import querystring from 'node:querystring'
import fc from 'fast-check'
import qs from 'qs'
import express from '../'
import baseline from 'express-baseline'
import { check, timeout, listen, PROPERTY } from './property/support'
import { objectOfPairs, readPairs } from '../lib/flat-query'

const URLS = [
  '/',
  '/?',
  '/?a=1',
  '/?a=1&b=2&a=3',
  '/?a=1&a=2&a=3',
  '/?a+b=c+d&%61=%e2%82%ac',
  '/?=x&&y&z=&=',
  '/?__proto__=1&constructor=2&hasOwnProperty=3',
  '/?2=b&1=a&x=c&0=d',
  '/?a=%e2&b=%zz&a=1',
  '/?a[b]=1&a[b]=2',
  '/?a==b&c=d=e',
  '/?a[b]=1&a[c]=2&d[e][f]=3&d[e][g]=4',
  '/?a[]=1&a[]=2&d[0][e]=3&d[1][e]=4&d[x]=5',
  '/?a[b][c][d][e][f][g][h]=1&a[__proto__][x]=2&a[constructor]=3',
  '/?' + 'a=1&'.repeat(25) + 'b%5Bc%5D=2'
]

// each handler reads `req.query` more than once, and answers with what it saw
const HANDLERS: Record<string, (req: any) => unknown> = {
  'reads it twice': (req) => [req.query, req.query],
  'gets a new object at each read': (req) => [req.query === req.query, Object.getPrototypeOf(req.query)],
  'sets a parameter': (req) => {
    req.query.a = 'changed'
    req.query.extra = 'new'
    return [req.query, Object.keys(req.query)]
  },
  'deletes a parameter': (req) => {
    const query = req.query
    delete query.a
    return [query, req.query]
  },
  'adds to a repeated parameter': (req) => {
    const query = req.query
    if (Array.isArray(query.a)) query.a.push('added')
    return [query, req.query, req.query]
  },
  'changes what is inside a parameter': (req) => {
    const query = req.query
    for (const value of Object.values<any>(query)) {
      if (typeof value !== 'object') continue
      for (const key of Object.keys(value)) {
        if (typeof value[key] === 'object') value[key].added = 'inside'
        else value[key] = 'changed'
      }
      value.extra = 'new'
    }
    return [query, req.query, req.query]
  },
  'changes the URL between two reads': (req) => {
    const seen = [req.query]
    for (const url of ['/?a=9', '/other', '/?', '/?a=9&a=8', '/?a[b]=9']) {
      req.url = url
      seen.push(req.query, req.query)
    }
    return seen
  },
  'reads it through an object made from the request': (req) => {
    const other = Object.create(req)
    const seen = [req.query, other.query]
    other.url = '/?a=other'
    return [...seen, other.query, req.query, other.query]
  },
  'changes the setting between two reads': (req) => {
    const seen = [req.query]
    for (const parser of ['simple', 'extended', (text: string) => ({ text }), false, 'extended', 'simple']) {
      req.app.set('query parser', parser)
      seen.push(req.query, req.query)
    }
    return seen
  }
}

describe('fork: reading req.query more than once', function () {
  for (const parser of ['simple', 'extended']) {
    for (const [name, handler] of Object.entries(HANDLERS)) {
      it(`answers as Express 5.3.0 with the ${parser} parser for a handler that ${name}`, async function () {
        for (const url of URLS) {
          const answers = await Promise.all(
            [express, baseline].map(async (create: any) => {
              const app = create()
              app.set('query parser', parser)
              app.get('/', (req, res) => void res.json(handler(req)))
              const client = await listen(app)
              return (await client.request({ path: url })).body.toString()
            })
          )
          assert.strictEqual(answers[0], answers[1], url)
        }
      })
    }
  }

  it('answers as Express 5.3.0 in a mounted app with another parser', async function () {
    const answers = await Promise.all(
      [express, baseline].map(async (create: any) => {
        const app = create()
        const sub = create()
        const seen: unknown[] = []
        const see = (req, res, next) => {
          seen.push(req.query)
          next()
        }
        sub.set('query parser', 'extended')
        sub.use(see)
        app.use(see, sub, see, (req, res) => void res.json(seen))
        const client = await listen(app)
        return (await client.request({ path: '/?a[b]=1&c=2' })).body.toString()
      })
    )
    assert.strictEqual(answers[0], answers[1])
    assert.match(answers[0] as string, /"a":\{"b":"1"\}/)
  })

  it('decodes the query string once per request', async function () {
    const decoder = globalThis.decodeURIComponent
    const decoded: string[] = []
    const app = express()
    app.get('/', function (req, res) {
      globalThis.decodeURIComponent = (text) => {
        decoded.push(text)
        return decoder(text)
      }
      try {
        res.json([req.query, req.query, req.query])
      } finally {
        globalThis.decodeURIComponent = decoder
      }
    })
    const client = await listen(app)
    const res = await client.request({ path: '/?a=%41&b=2&c=x+y%20z' })
    const query = { a: 'A', b: '2', c: 'x y z' }
    assert.deepStrictEqual(JSON.parse(res.body.toString()), [query, query, query])
    assert.deepStrictEqual(decoded, ['%41', 'x y%20z'])
  })

  it('calls a parser of the app at every read', async function () {
    let calls = 0
    const app = express()
    app.set('query parser', (text: string) => ({ text, calls: ++calls }))
    app.get('/', (req, res) => void res.json([req.query, req.query]))
    const client = await listen(app)
    const res = await client.request({ path: '/?a=1' })
    assert.strictEqual(res.body.toString(), '[{"text":"a=1","calls":1},{"text":"a=1","calls":2}]')
  })

  for (const name of ['parse', 'unescape']) {
    for (const when of ['before', 'after']) {
      it(`calls a wrapper put around querystring.${name} ${when} Express is loaded, at every read`, function () {
        const fixture = path.join(__dirname, 'fixtures', 'query-parser-wrapped.js')
        const [fork, original] = [path.join(__dirname, '..'), require.resolve('express-baseline')].map((dir) =>
          JSON.parse(execFileSync(process.execPath, [fixture, dir, name, when], { encoding: 'utf8' }))
        )
        assert.deepStrictEqual(fork, original)
        assert.deepStrictEqual(fork.body, Array(2).fill({ a: 'A', b: '2' }))
        assert.ok(fork.calls >= 2, 'the wrapper ran ' + fork.calls + ' times')
      })
    }
  }

  it('uses a decoder that the app gave Node.js', async function () {
    const decoder = querystring.unescape
    const answers: string[] = []
    for (const create of [express, baseline] as any[]) {
      const app = create()
      app.get('/', function (req, res) {
        const before = req.query
        querystring.unescape = (text) => '<' + text + '>'
        try {
          res.json([before, req.query, req.query])
        } finally {
          querystring.unescape = decoder
        }
      })
      const client = await listen(app)
      answers.push((await client.request({ path: '/?a=x+%41' })).body.toString())
    }
    assert.strictEqual(answers[0], answers[1])
    assert.strictEqual(answers[0], '[{"a":"x A"},{"<a>":"<x%20%41>"},{"<a>":"<x%20%41>"}]')
  })
})

describe('fork: the pairs of a query string', function () {
  this.timeout(timeout(PROPERTY.numRuns, 2))

  const part = fc.constantFrom(
    'a',
    'b',
    '1',
    '0',
    '=',
    '&',
    '+',
    '%',
    '%41',
    '%e2%82%ac',
    '%e2',
    '__proto__',
    'é',
    ' ',
    '['
  )

  function same(text: string): void {
    const pairs = readPairs(text)
    const expected = querystring.parse(text)
    if (pairs === undefined) {
      assert.throws(() => text.split(/[&=]/).forEach(decodeURIComponent), URIError)
      return
    }
    const actual = objectOfPairs(pairs)
    assert.deepStrictEqual(actual, expected)
    assert.deepStrictEqual(Object.keys(actual), Object.keys(expected))
  }

  it('give what querystring.parse() gives', function () {
    check(fc.property(fc.array(part, { maxLength: 24 }), (parts) => same(parts.join(''))))
  })

  it('end at the 1,000th part, as in querystring.parse()', function () {
    for (const text of ['a=1&', 'a&', '&', '=&']) {
      for (const count of [998, 999, 1000, 1001]) same(text.repeat(count) + 'last=1')
    }
  })
})

describe('fork: a nested query that is read more than once', function () {
  this.timeout(timeout(PROPERTY.numRuns, 2))

  /** Everything about a value: its prototypes, its keys in order, and what is in it. */
  function shape(value: any): unknown {
    if (typeof value !== 'object' || value === null) return value
    return [
      Object.getPrototypeOf(value) === Object.prototype,
      Array.isArray(value),
      Object.keys(value).map((key) => [key, shape(value[key])])
    ]
  }

  // The qs that 5.3.0 has here is older than the one the fork's is made from (and
  // than the one a new install gets), and reads "a[b]=1&a" in another way.
  const sameQs = (text: string) => qs.parse(text, { allowPrototypes: true })

  function request(create: any, url: string): any {
    const app = create().set('query parser', create === express ? 'extended' : sameQs)
    return Object.defineProperty(Object.create(app.request), 'url', { value: url })
  }

  /** The objects inside a value, itself included. */
  function objects(value: any): object[] {
    return typeof value === 'object' && value !== null ? [value, ...Object.values(value).flatMap(objects)] : []
  }

  it('is as Express 5.3.0 gives it, in new objects at each read', function () {
    const key = fc.constantFrom('a', 'b', '1', '0', '', 'toString', '__proto__', 'constructor', '%5B', 'é')
    const name = fc
      .tuple(key, fc.array(key, { maxLength: 7 }))
      .map(([first, rest]) => first + rest.map((part) => `[${part}]`).join(''))
    const pair = fc.tuple(name, fc.constantFrom('', '=', '=1', '=x%20y', '=a=b', '=%zz')).map((parts) => parts.join(''))
    check(
      fc.property(fc.array(pair, { minLength: 1, maxLength: 8 }), (pairs) => {
        const url = '/?' + pairs.join('&')
        const req = request(express, url)
        const expected = shape(request(baseline, url).query)
        const reads = [req.query, req.query, req.query]
        for (const query of reads) assert.deepStrictEqual(shape(query), expected)
        const every = reads.flatMap(objects)
        assert.strictEqual(new Set(every).size, every.length)
      })
    )
  })
})
