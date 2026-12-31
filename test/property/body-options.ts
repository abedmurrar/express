// Differential fuzzing against Express 5.3.0 of the options of the body parsers: one
// to three of express.json(), express.urlencoded(), express.text() and express.raw()
// in a row, with usual and odd options, for the same request. differential-requests.ts
// has more bodies, for seven parsers with fixed options. The parsers must be made or
// refused alike, leave the same `req.body`, and pass on the same errors.
//
// They read a stream with headers, so no server is needed. Left out are charsets that
// the fork decodes differently on purpose (docs/fork/differences.md): UTF-16 with an
// odd number of bytes, bytes 0x80 to 0x9F in ISO-8859-1 (no text here has one), and
// names that aren't in the standard. So is a `verify` that throws null, which ends the
// process on both. Behind a parser that has read a compressed body, the others aren't
// compared: ours skip the request (test/body-parser/fork-one-body.ts).

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import { Readable } from 'node:stream'
import { inspect } from 'node:util'
import zlib from 'node:zlib'
import fc from 'fast-check'
import baseline from 'express-baseline'
import { onSixX } from '../differential/support'
import ours from '../..'
import { FUZZ, timeout } from './support'

const of = <T>(...options: T[]) => fc.constantFrom<T[]>(...options)
// most parsers are made with options that they take, or few would read anything
const mostly = <T>(usual: T[], odd: T[]) =>
  fc.oneof({ weight: 8, arbitrary: of(...usual) }, { weight: 1, arbitrary: of(...odd) })
const fail = (error) => () => {
  throw error()
}

// functions by name, for a counterexample that can be read
const functions = {
  'takes all': () => true,
  'takes none': () => false,
  'type by header': (req) => req.headers['x-type'],
  'throws for the type': fail(() => new Error('type')),
  'changes the length'(req) {
    req.headers['content-length'] = '3'
    return true
  },
  note(req, res, body, encoding) {
    req.verified = [body.toString('latin1'), encoding, res === req.res]
  },
  denies: fail(() => new Error('denied')),
  'denies with 401': fail(() => Object.assign(new Error('denied'), { status: 401, type: 'own' })),
  'denies with 200': fail(() => Object.assign(new Error('denied'), { status: 200 })),
  'denies with text': fail(() => 'denied'),
  doubles: (_key, value) => (typeof value === 'number' ? value * 2 : value),
  'drops a': (key, value) => (key === 'a' ? undefined : value),
  'throws in the reviver': fail(() => new Error('reviver')),
  'throws a SyntaxError': fail(() => Object.assign(new SyntaxError('reviver'), { code: 'OWN', detail: 1 }))
}
type Name = keyof typeof functions
const called = (...names: Name[]) => of(...names).map((name) => ({ function: name }))
const given = (options) =>
  options &&
  Object.fromEntries(
    Object.entries<any>(options).map(([name, value]) => [name, value?.function ? functions[value.function] : value])
  )

const common = {
  limit: mostly<unknown>(
    [undefined, '100b', '1kb', '1KB', null, 5000, '1mb'],
    [20, 5, 0, '0', -1, 'bad', NaN, 1.5, Infinity, true, '']
  ),
  inflate: of<unknown>(undefined, true, false, null, 0, 'no'),
  type: fc.oneof(
    { weight: 3, arbitrary: of<unknown>(undefined, null, '', '*/*') },
    of<unknown>('json', 'text', 'urlencoded', 'application/*', '+json', 'text/*', 'APPLICATION/JSON', 'bogus'),
    of<unknown>(['json', 'urlencoded'], ['text/*', '*/*'], [], false, 'json; charset=utf-8'),
    called('takes all', 'takes none', 'type by header', 'throws for the type', 'changes the length')
  ),
  verify: fc.oneof(
    { weight: 3, arbitrary: mostly<unknown>([undefined, false, null, 0], ['no function', {}]) },
    { weight: 2, arbitrary: called('note') },
    called('denies', 'denies with 401', 'denies with 200', 'denies with text')
  )
}
const optional = (model) => fc.option(fc.record(model, { requiredKeys: [] }), { nil: undefined, freq: 8 })
const json = fc.tuple(
  of('json'),
  optional({
    ...common,
    strict: of<unknown>(true, false, undefined, 0, null, 'x'),
    reviver: fc.oneof(
      of<unknown>(undefined, null, 'x', {}),
      called('doubles', 'drops a', 'throws in the reviver', 'throws a SyntaxError')
    ),
    defaultCharset: of<unknown>('utf-8', 'iso-8859-1', '', undefined)
  })
)
const urlencoded = fc.tuple(
  of('urlencoded'),
  optional({
    ...common,
    extended: of<unknown>(true, true, false, undefined, null, 1, 0, 'x'),
    parameterLimit: mostly<unknown>([undefined, 1, 3, '2', 2.5, 2000, Infinity], [0, -1, NaN, 'x', null]),
    depth: mostly<unknown>([undefined, 0, 1, 2, '1', 40, Infinity], ['x', -1, NaN, null]),
    charsetSentinel: of<unknown>(true, false, undefined),
    interpretNumericEntities: of<unknown>(true, false, undefined),
    defaultCharset: mostly<unknown>(['utf-8', 'iso-8859-1', '', undefined], ['utf-16le', 'bogus'])
  })
)
const text = fc.tuple(
  of('text'),
  optional({ ...common, defaultCharset: of<unknown>('utf-8', 'iso-8859-1', 'bogus', '', null) })
)
const raw = fc.tuple(of('raw'), optional(common))
const parser = fc.oneof(json, urlencoded, text, raw)

const jsonBody = of(
  ...['{"a":1,"b":[2,{"c":null}]}', '{}', '[]', '[1,2]', '1', '"x"', 'null', '', ' ', '\n {"a":1}', '\ufeff{"a":1}'],
  ...['{"a":1', '{"a":1}}', '{a:1}', '{"__proto__":{"x":1},"a":2}', '{"a":"é⠢"}', '#', '{"a":1,"a":2}', '\0{}'],
  ...['"\\ud800"', `{"a":"${'x'.repeat(1100)}"}`]
)
const form = of(
  ...['a=1&b=two', 'a=1&a=2&a=3&a=4', 'a[b]=1&a[c]=2', 'a[b][c][d]=1', 'a[]=1&a[]=2', 'a[100]=x', '', '&&a=1&&', '=x'],
  ...['a', 'a=%C3%A9&b=%E2%98%83', 'a=%E9', 'a=%ZZ', 'a+b=c+d', '__proto__[x]=1&b=2', 'hasOwnProperty=2', 'é=ü'],
  ...['utf8=%E2%9C%93&a=%C3%B8', 'utf8=%26%2310003%3B&a=%F8', 'a=%26%239786%3B', 'a[=1', 'a]=1', 'a=1&a[b]=2'],
  ...['a[' + 'b]['.repeat(8) + 'c]=1', 'a[]=1&'.repeat(25), 'a[]=1&'.repeat(120), 'a[30]=x', 'a%5Bb%5D=1'],
  'k=1&'.repeat(1001)
)
const plain = of('hello', 'é⠢', '', 'a\0b', 'x'.repeat(1200))

// the first parser, a body that it can mostly read, and the body's type
const first = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(json, jsonBody, of('application/json')) },
  { weight: 4, arbitrary: fc.tuple(urlencoded, form, of('application/x-www-form-urlencoded')) },
  fc.tuple(text, plain, of('text/plain')),
  fc.tuple(raw, plain, of('application/octet-stream')),
  fc.tuple(parser, fc.oneof(jsonBody, form, plain), of('application/json', 'application/x-www-form-urlencoded'))
)
const otherType = of(undefined, '', 'application/octet-stream', 'application/vnd.api+json', 'APPLICATION/JSON', 'bogus')
const charset = mostly(
  ['', '; charset=utf-8', '; charset="UTF-8"', '; charset=iso-8859-1'],
  ['; charset=bogus', '; charset=', ';;']
)
const sent = fc.record({
  otherType: fc.option(otherType, { nil: null, freq: 6 }),
  charset,
  encoding: mostly(['', '', '', 'gzip', 'deflate', 'br', 'identity'], ['GZIP', 'bogus', 'gzip cut', 'gzip bad']),
  chunks: of(1, 1, 2, 3),
  length: of(true, true, false),
  xType: of(undefined, 'json', 'text/plain'),
  before: mostly([undefined], ['a body', 'a parsed body', 'an encoding'])
})

function requestOf(body, usualType, { otherType, charset, encoding, chunks, length, xType, before }) {
  let bytes = Buffer.from(body)
  const name = encoding.split(' ')[0]
  if (/^gzip$/i.test(name)) bytes = zlib.gzipSync(bytes)
  if (name === 'deflate') bytes = zlib.deflateSync(bytes)
  if (name === 'br') bytes = zlib.brotliCompressSync(bytes)
  if (encoding.endsWith('cut')) bytes = bytes.subarray(0, -9)
  if (encoding.endsWith('bad')) bytes = Buffer.concat([Buffer.from('zz'), bytes])

  const parts: Buffer[] = []
  const size = Math.ceil(bytes.length / chunks) || 1
  for (let at = 0; at < bytes.length; at += size) parts.push(bytes.subarray(at, at + size))

  const headers: Record<string, string> = length
    ? { 'content-length': String(bytes.length) }
    : { 'transfer-encoding': 'chunked' }
  const type = otherType === null ? usualType : otherType
  if (type !== undefined) headers['content-type'] = type + charset
  if (name !== '') headers['content-encoding'] = name
  if (xType !== undefined) headers['x-type'] = xType

  const req: any = Object.assign(Readable.from(parts, { objectMode: false }), { method: 'POST', url: '/', headers })
  req.res = {}
  if (before === 'a body') req.body = { own: 1 }
  if (before === 'a parsed body') req._body = true
  if (before === 'an encoding') req.setEncoding('utf8')
  return req
}

function told(error) {
  if (!(error instanceof Error)) return inspect(error)
  const { name, message } = error
  // the fork gives errors a `code`
  const { code, ...fields } = error as Error & { code?: string }
  return inspect([name, message, (error as { status?: number }).status, fields], { depth: 5 })
}

async function run(express, parsers, body, type, options) {
  const log: string[] = []
  const made: any[] = []
  for (const [name, options] of parsers) {
    try {
      made.push(options === undefined ? express[name]() : express[name](given(options)))
    } catch (err) {
      log.push(`${name} ${told(err)}`)
    }
  }
  const req = requestOf(body, type, options)
  for (const parse of made) {
    // like the router: a throw is an error, and an error ends it
    const err = await new Promise((resolve) => {
      try {
        parse(req, req.res, (err?) => resolve(err === undefined ? log : err))
      } catch (err) {
        resolve(err)
      }
    })
    if (err !== log) {
      log.push(`error ${told(err)}`)
      break
    }
    if (req.readableDidRead && options.encoding !== '' && options.encoding !== 'identity') break
  }
  log.push(
    inspect([Object.hasOwn(req, 'body'), req.body, req._body, req.verified], { depth: 50, maxArrayLength: null })
  )
  req.destroy()
  return log
}

describe('differential fuzzing of the body parsers and their options against Express 5.3.0', function () {
  const runs = { seed: FUZZ.seed, numRuns: FUZZ.numRuns * 20 }
  this.timeout(timeout(runs.numRuns, 10))

  it(`read the same as on Express 5.3.0, for ${runs.numRuns} random requests`, async function () {
    await fc.assert(
      fc.asyncProperty(first, fc.array(parser, { maxLength: 2 }), sent, async function (first, others, options) {
        const [parser, body, type] = first
        const args = [[parser, ...others], body, type, options] as const
        assert.deepStrictEqual(await run(ours, ...args), await run(onSixX(baseline), ...args))
      }),
      runs
    )
  })
})
