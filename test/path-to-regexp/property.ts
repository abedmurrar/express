// The fork must behave exactly as path-to-regexp 9.0.1 does. `reference` is
// the npm package itself, installed as path-to-regexp-9.0.1.
//
// Each case calls both modules the same way and compares the result, or the
// error thrown (its class, message and `originalPath`), every property read
// from the options object (a Proxy that logs each get, in order), and every
// call to the functions given as options (encodePath, encode, decode), with
// their arguments.
//
// Paths are built from what the syntax has (`:name`, `:"quoted"`, `*name`,
// `{` and `}` groups, `\` escapes), the characters it reserves (`()[]+?!`),
// text, delimiters, Unicode identifier characters and broken pieces; the
// inputs to match() from the same text and from compile()'s own output; the
// parameters given to compile() from strings, arrays, numbers and nothing.
//
// fast-check picks the cases with a fixed seed (PROPERTY_SEED to change it;
// PROPERTY_RUNS for the number of runs), so every run checks the same cases.
//
// This is abedmurrar/path-to-regexp's test/property.js, run with Vitest on
// lib/path-to-regexp.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import fc from 'fast-check'
import fork from '../../lib/path-to-regexp'
// ES modules only: its exports are the namespace's names, as require() gave them
import * as reference from 'path-to-regexp-9.0.1'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY } from '../property/support'

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

// a value as plain data: errors by their class and own
// properties, objects without a prototype marked as such. Of an error's
// `stack`, only the first line (name and message): the rest names each
// module's file
function describeValue(v) {
  if (typeof v === 'function') return ['function', v.name, v.length]
  if (v instanceof RegExp) return ['RegExp', v.source, v.flags]
  if (Array.isArray(v)) return v.map(describeValue)
  if (v && typeof v === 'object') {
    const proto = Object.getPrototypeOf(v)
    return {
      class: proto === null ? null : proto.constructor.name,
      own: Reflect.ownKeys(v).map((k) => [
        String(k),
        k === 'stack' && v instanceof Error ? String(v[k]).split('\n')[0] : describeValue(v[k])
      ])
    }
  }
  return v
}

function outcome(fn, log) {
  try {
    return { value: describeValue(fn()), log }
  } catch (err) {
    return {
      error: [err.constructor.name, err.message, err.originalPath, Object.keys(err)],
      log
    }
  }
}

// fn(module, log) for each module, with a fresh log for each
function same(fn) {
  const ourLog = []
  const theirLog = []
  const ours = outcome(() => fn(fork, ourLog), ourLog)
  const theirs = outcome(() => fn(reference, theirLog), theirLog)
  assert.deepStrictEqual(ours, theirs)
  return ours
}

// --- generators ----------------------------------------------------------------

const piece = fc.constantFrom(
  '/',
  '/',
  '.',
  '-',
  ':id',
  ':a',
  ':b1',
  ':$x',
  ':_',
  ':é',
  ':ℵ',
  ':a\u200c',
  ':"quoted name"',
  ':"0"',
  ':"',
  '*path',
  '*rest',
  '*"q"',
  '*',
  ':',
  '{',
  '}',
  '{/:opt}',
  '{.:ext}',
  '{-*w}',
  '\\',
  '\\:',
  '\\{',
  '\\\\',
  '(',
  ')',
  '[',
  ']',
  '+',
  '?',
  '!',
  'text',
  'user',
  'a',
  '1',
  '%20',
  'é',
  '😀',
  ' ',
  '|'
)
const pathString = fc.oneof(
  { weight: 4, arbitrary: fc.array(piece, { maxLength: 10 }).map((p) => p.join('')) },
  { weight: 1, arbitrary: fc.string({ maxLength: 12 }) }
)

const textPiece = fc.constantFrom(
  '/',
  '/',
  '.',
  '-',
  'a',
  'b',
  'user',
  '123',
  '%20',
  '%E2%82%AC',
  '%zz',
  'é',
  '😀',
  ' ',
  '|'
)
const input = fc.oneof(
  fc.array(textPiece, { maxLength: 10 }).map((p) => p.join('')),
  fc.string({ maxLength: 12 })
)

const delimiter = fc.constantFrom(undefined, '/', '.', '', '//', '-')

// an options object to build fresh for each module: `functions` names which
// functions to give, which log their calls
const optionsSpec = fc.record(
  {
    delimiter,
    end: fc.constantFrom(undefined, true, false, 0, 1),
    trailing: fc.constantFrom(undefined, true, false),
    sensitive: fc.constantFrom(undefined, true, false),
    decode: fc.constantFrom(undefined, false, 'log', 'throw'),
    encode: fc.constantFrom(undefined, false, 'log', 'throw'),
    encodePath: fc.constantFrom(undefined, 'log', 'upper')
  },
  { requiredKeys: [] }
)

function makeOptions(spec, log) {
  const target = {}
  for (const [key, value] of Object.entries(spec)) {
    if (value === 'log') {
      target[key] = (v) => {
        log.push([key, v])
        return Array.isArray(v) ? v.join('+') : '<' + v + '>'
      }
    } else if (value === 'throw') {
      target[key] = (v) => {
        log.push([key, v])
        throw new URIError('bad ' + key)
      }
    } else if (value === 'upper') {
      target[key] = (v) => {
        log.push([key, v])
        return String(v).toUpperCase()
      }
    } else {
      target[key] = value
    }
  }
  return new Proxy(target, {
    get(t, key, receiver) {
      log.push(['get', String(key)])
      return Reflect.get(t, key, receiver)
    }
  })
}

const paramValue = fc.oneof(
  fc.constantFrom('a', 'b c', 'é', '/', '%', '', '😀', 'x/y'),
  fc.string({ maxLength: 6 }),
  fc.array(fc.constantFrom('a', 'b', '', '/', 'é'), { maxLength: 3 }),
  fc.constantFrom(1, null, undefined, true, ['a', 1])
)
const paramNames = ['id', 'a', 'b1', '$x', '_', 'é', 'ℵ', 'quoted name', '0', 'path', 'rest', 'q', 'opt', 'ext', 'w']
const params = fc.oneof(
  { weight: 5, arbitrary: fc.dictionary(fc.constantFrom(...paramNames), paramValue, { maxKeys: 6 }) },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, {}) }
)

// a token list given to the functions as token data, as tokens never parse()
// gives: unknown types, empty groups, params side by side
const token = fc.letrec((tie) => ({
  token: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.record({ type: fc.constant('text'), value: fc.constantFrom('/', 'a', '.', '-', '', 'é/') }),
    fc.record({ type: fc.constant('param'), name: fc.constantFrom('a', 'b', '1x', 'with space', '') }),
    fc.record({ type: fc.constant('wildcard'), name: fc.constantFrom('w', 'a', '') }),
    fc.record({ type: fc.constant('group'), tokens: fc.array(tie('token'), { maxLength: 3 }) }),
    fc.record({ type: fc.constant('unknown'), value: fc.constant('x') })
  )
})).token
const tokenList = fc.array(token, { maxLength: 6 })

function copyTokens(tokens) {
  return tokens.map((t) => (t.type === 'group' ? { type: 'group', tokens: copyTokens(t.tokens) } : { ...t }))
}

// --- tests ------------------------------------------------------------------------

describe('parse(path, options)', () => {
  it('gives 9.0.1 tokens and errors for generated paths', () => {
    check(
      fc.property(pathString, optionsSpec, (path, spec) => {
        same((m, log) => m.parse(path, makeOptions(spec, log)))
        same((m) => m.parse(path))
      })
    )
  })

  it('throws 9.0.1 errors for values that aren’t strings', () => {
    for (const value of [undefined, null, 1, {}, [], ['/a'], Symbol('x')]) {
      same((m) => m.parse(value))
    }
  })
})

describe('stringify(data)', () => {
  it('gives 9.0.1 strings for what parse() gives', () => {
    check(
      fc.property(pathString, (path) => {
        let data
        try {
          data = reference.parse(path)
        } catch {
          return
        }
        same((m) => m.stringify({ tokens: copyTokens(data.tokens), originalPath: data.originalPath }))
        same((m) => m.stringify(m.parse(path)))
      })
    )
  })

  it('gives 9.0.1 results and errors for generated tokens', () => {
    check(
      fc.property(tokenList, (tokens) => {
        same((m) => m.stringify({ tokens: copyTokens(tokens) }))
        same((m) => m.stringify({ tokens: copyTokens(tokens), originalPath: '/orig' }))
      })
    )
  })
})

describe('pathToRegexp(path, options)', () => {
  it('gives 9.0.1 regular expressions, keys and errors for generated paths', () => {
    check(
      fc.property(fc.oneof(pathString, fc.array(pathString, { maxLength: 3 })), optionsSpec, (path, spec) => {
        same((m, log) => m.pathToRegexp(path, makeOptions(spec, log)))
      })
    )
  })

  it('gives 9.0.1 results and errors for generated tokens', () => {
    check(
      fc.property(tokenList, optionsSpec, (tokens, spec) => {
        same((m, log) => m.pathToRegexp({ tokens: copyTokens(tokens), originalPath: '/orig' }, makeOptions(spec, log)))
      })
    )
  })

  // The generated paths rarely reach these two edges.
  it('allows 256 path combinations and no more, as 9.0.1 does', () => {
    check(
      fc.property(fc.integer({ min: 6, max: 9 }), fc.array(pathString, { maxLength: 2 }), (groups, more) => {
        const path = '{/x}'.repeat(groups)
        same((m) => m.pathToRegexp(path))
        same((m) => m.pathToRegexp([path, ...more]))
        same((m) => m.pathToRegexp([...more, path]))
      })
    )
  })

  it('gives 9.0.1 regular expressions for a delimiter split across groups', () => {
    const half = fc.constantFrom('/', '.', '-')
    check(
      fc.property(half, half, fc.constantFrom(':b', '*b', ':b*c'), optionsSpec, (x, y, last, spec) => {
        // the text before `last` is `x` + `y`, the delimiter, from two tokens
        for (const path of [`/:a{${x}}${y}${last}`, `/*a{${x}}${y}${last}`, `/:a{${x}}{${y}}${last}`]) {
          same((m, log) => m.pathToRegexp(path, makeOptions({ ...spec, delimiter: x + y }, log)))
        }
      })
    )
  })

  // 9.0's lookahead for a parameter reads the text after it up to the next
  // parameter, and stops at text holding the delimiter. parse() joins
  // adjacent text, so only token data split by hand reaches the stop with
  // more text after it, which the generated token lists rarely do.
  it('gives 9.0.1 regular expressions and matches for the text after a parameter split across tokens', () => {
    const text = fc.constantFrom('/', 'b', '.', '/b', 'b/', '')
    check(
      fc.property(fc.array(text, { minLength: 1, maxLength: 3 }), optionsSpec, (pieces, spec) => {
        const data = () => ({
          tokens: [
            { type: 'text', value: '/' },
            { type: 'param', name: 'a' },
            ...pieces.map((value) => ({ type: 'text', value })),
            { type: 'param', name: 'c' }
          ]
        })
        same((m, log) => m.pathToRegexp(data(), makeOptions(spec, log)))
        for (const input of ['/x/byz', '/xbyz', '/x.byz', '/x/b/yz']) {
          same((m) => m.match(data())(input))
        }
      })
    )
  })
})

describe('match(path, options)', () => {
  it('gives 9.0.1 matches, decoder calls and errors for generated paths and inputs', () => {
    check(
      fc.property(
        fc.oneof(pathString, fc.array(pathString, { maxLength: 3 })),
        optionsSpec,
        fc.array(input, { minLength: 1, maxLength: 4 }),
        (path, spec, inputs) => {
          same((m, log) => {
            const fn = m.match(path, makeOptions(spec, log))
            return inputs.map((s) => outcome(() => fn(s), log))
          })
        }
      )
    )
  })

  it('matches what compile() builds as 9.0.1 does', () => {
    check(
      fc.property(pathString, params, optionsSpec, (path, data, spec) => {
        same((m, log) => {
          const toPath = m.compile(path, makeOptions(spec, log))
          const built = toPath(data)
          return [built, m.match(path, makeOptions(spec, log))(built)]
        })
      })
    )
  })
})

describe('compile(path, options)', () => {
  it('gives 9.0.1 paths, encoder calls and errors for generated paths and parameters', () => {
    check(
      fc.property(pathString, params, optionsSpec, (path, data, spec) => {
        same((m, log) => m.compile(path, makeOptions(spec, log))(data))
        same((m) => m.compile(path)(data))
      })
    )
  })

  it('gives 9.0.1 results and errors for generated tokens', () => {
    check(
      fc.property(tokenList, params, optionsSpec, (tokens, data, spec) => {
        same((m, log) => m.compile({ tokens: copyTokens(tokens) }, makeOptions(spec, log))(data))
      })
    )
  })

  // The generated parameters rarely give a wildcard several segments.
  it("joins a wildcard's segments as 9.0.1 does", () => {
    check(
      fc.property(
        fc.constantFrom('/*path', '*path', '{/*path}', '/a/*path.:ext', '/*path/:ext'),
        fc.array(fc.constantFrom('a', 'b c', '', '/', '.', '-', 'é'), { minLength: 1, maxLength: 4 }),
        optionsSpec,
        (path, segments, spec) => {
          same((m, log) => m.compile(path, makeOptions(spec, log))({ path: segments, ext: 'x' }))
        }
      )
    )
  })
})

// 9.0 removed the TokenData class: token data is a plain { tokens, originalPath }
describe('PathError', () => {
  it('is built as in 9.0.1', () => {
    check(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (a, b, c) => {
        same((m) => new m.PathError(String(a), b))
        same((m) => new m.PathError(String(a), c === undefined ? undefined : String(c)))
      })
    )
  })

  it('is a class as in 9.0.1, and TokenData is gone', () => {
    assert.strictEqual(fork.TokenData, undefined)
    for (const name of ['PathError']) {
      const ours = fork[name]
      const theirs = reference[name]
      assert.deepStrictEqual(
        [ours.name, ours.length, Object.getOwnPropertyNames(ours), Object.getOwnPropertyNames(ours.prototype)],
        [theirs.name, theirs.length, Object.getOwnPropertyNames(theirs), Object.getOwnPropertyNames(theirs.prototype)]
      )
      assert.strictEqual(Object.getPrototypeOf(ours).name, Object.getPrototypeOf(theirs).name)
      same((m) => m[name]())
    }
    assert.ok(new fork.PathError('x', undefined) instanceof TypeError)
  })
})

describe('the module', () => {
  // 9.0.1 is ESM only, so `reference` is a module namespace; the copy is
  // CommonJS, which only the router loads: the same names, each the same
  // kind of value, with the same name and length.
  it('has 9.0.1 exports', () => {
    const names = (m) => Object.keys(m).filter((k) => k !== '__esModule')
    assert.deepStrictEqual(names(fork).sort(), names(reference).sort())
    assert.deepStrictEqual(
      names(fork)
        .sort()
        .map((k) => [k, typeof fork[k]]),
      names(reference)
        .sort()
        .map((k) => [k, typeof reference[k]])
    )
    for (const k of names(fork)) {
      if (typeof fork[k] === 'function') {
        assert.deepStrictEqual([fork[k].name, fork[k].length], [reference[k].name, reference[k].length], k)
      }
    }
  })

  it('import sees every name 9.0.1 exports', () => {
    const script = [
      "import { pathToFileURL } from 'node:url'",
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          script,
          require.resolve('../../lib/path-to-regexp'),
          require.resolve('path-to-regexp-9.0.1')
        ],
        { encoding: 'utf8' }
      )
    )
    // and CommonJS's own: __esModule, default and module.exports
    assert.deepStrictEqual(
      out.ours.filter((k) => !['__esModule', 'default', 'module.exports'].includes(k)).sort(),
      out.theirs.slice().sort()
    )
  })
})
