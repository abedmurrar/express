'use strict'

// The fork must behave exactly as mime-types 3.0.2 does. `reference` is the
// npm package itself, installed as mime-types-3.0.2; both read the same
// mime-db (the one this package installs), so any difference is the code's.
//
// Each case calls both modules the same way and compares the result, or the
// error thrown (its class and message):
//
//   * the maps built at load (`types`, `extensions`, `_extensionConflicts`),
//     whole, with their prototypes, from mime-db and from generated
//     databases;
//   * lookup, extension, charset, charsets.lookup and contentType on every
//     type and extension in mime-db, written several ways, on generated
//     strings built from the pieces those functions look at, and on values
//     that aren't strings;
//   * contentType after lookup or charset is replaced on the module, which
//     3.0.2 reads at call time;
//   * mimeScore (`mime-types/mimeScore`) on every type and source;
//   * the module's shape and the names `import` sees.
//
// fast-check picks the strings with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.
//
// This is abedmurrar/mime-types's test/property.js, run with Vitest on
// lib/mime-types.

const assert = require('node:assert')
const { execFileSync } = require('node:child_process')
const fc = require('fast-check')
const Module = require('node:module')
const path = require('node:path')
const db = require('mime-db')
const fork = require('../../lib/mime-types')
const reference = require('mime-types-3.0.2')
const forkScore = require('../../lib/mime-types/mimeScore')
const referenceScore = require('mime-types-3.0.2/mimeScore')

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
const { PROPERTY } = require('../property/support')

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns

function check(property) {
  return fc.assert(property, { numRuns: RUNS, seed: SEED })
}

function outcome(fn) {
  try {
    return { value: fn() }
  } catch (err) {
    return { error: [err.constructor.name, err.message] }
  }
}

function same(fn, ours = fork, theirs = reference) {
  assert.deepStrictEqual(
    outcome(() => fn(ours)),
    outcome(() => fn(theirs))
  )
}

// --- inputs ------------------------------------------------------------------

const TYPES = Object.keys(db)
const EXTENSIONS = [...new Set(TYPES.flatMap((t) => db[t].extensions || []))]

const NOT_STRINGS = [undefined, null, 0, 1, NaN, true, false, {}, [], ['text/html'], () => 'html', Symbol('x')]

const ODD_KEYS = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'default']

// pieces of what charset(), extension() and contentType() parse: a type, its
// case, the whitespace and `;` that end it, parameters, and `charset`
const typePiece = fc.constantFrom(
  'text',
  'TEXT',
  'application',
  'image',
  '/',
  'html',
  'HTML',
  'json',
  'javascript',
  'x-',
  'vnd.',
  'prs.',
  '+xml',
  ';',
  ' ',
  '\t',
  '\n',
  'charset',
  '=',
  'utf-8',
  'UTF-8',
  '*',
  'é',
  '',
  ...ODD_KEYS,
  ...TYPES.slice(0, 40)
)
const typeString = fc.oneof(
  fc.array(typePiece, { maxLength: 8 }).map((p) => p.join('')),
  fc.string()
)

// pieces of a path for lookup() and contentType()
const pathPiece = fc.constantFrom(
  '/',
  '\\',
  '.',
  '..',
  'C:',
  'path',
  'to',
  'file',
  'html',
  'HTML',
  'json',
  'tar',
  'gz',
  'Mp4',
  '.config',
  ' ',
  '',
  ...ODD_KEYS,
  ...EXTENSIONS.slice(0, 60)
)
const pathString = fc.oneof(
  fc.array(pathPiece, { maxLength: 8 }).map((p) => p.join('')),
  fc.string()
)

const FUNCTIONS = [
  ['lookup', (m, v) => m.lookup(v)],
  ['extension', (m, v) => m.extension(v)],
  ['charset', (m, v) => m.charset(v)],
  ['charsets.lookup', (m, v) => m.charsets.lookup(v)],
  ['contentType', (m, v) => m.contentType(v)]
]

// --- tests -------------------------------------------------------------------

describe('maps built at load', () => {
  it('are 3.0.2’s, with the same prototypes', () => {
    for (const name of ['types', 'extensions']) {
      assert.deepStrictEqual(fork[name], reference[name])
      assert.deepStrictEqual(Object.keys(fork[name]), Object.keys(reference[name]))
      assert.strictEqual(Object.getPrototypeOf(fork[name]), null)
      assert.strictEqual(Object.getPrototypeOf(reference[name]), null)
    }
    assert.deepStrictEqual(fork._extensionConflicts, reference._extensionConflicts)
    assert.ok(fork._extensionConflicts.length > 0)
  })

  // 3.0.2 keeps mime-db's own arrays; the fork must too
  it('keep mime-db’s extension arrays', () => {
    for (const type of Object.keys(fork.extensions)) {
      assert.strictEqual(fork.extensions[type], db[type].extensions)
      assert.strictEqual(reference.extensions[type], db[type].extensions)
    }
  })
})

// Both modules are loaded again on a generated database, put in the module
// cache as mime-db for that load only, so the map building is checked on data
// mime-db doesn't have yet: empty extension lists, more conflicts, types
// scored alike, and application/octet-stream winning or losing.
function loadWith(fakeDb) {
  const dbPath = require.resolve('mime-db')
  const ourDir = path.dirname(require.resolve('../../lib/mime-types'))
  const theirDir = path.dirname(require.resolve('mime-types-3.0.2'))
  assert.strictEqual(require.resolve('mime-db', { paths: [ourDir] }), dbPath)
  assert.strictEqual(require.resolve('mime-db', { paths: [theirDir] }), dbPath)
  const ids = [dbPath, require.resolve('../../lib/mime-types'), require.resolve('mime-types-3.0.2')]
  const saved = ids.map((id) => require.cache[id])
  const fake = new Module(dbPath)
  fake.filename = dbPath
  fake.loaded = true
  fake.exports = fakeDb
  require.cache[dbPath] = fake
  delete require.cache[ids[1]]
  delete require.cache[ids[2]]
  try {
    return [require('../../lib/mime-types'), require('mime-types-3.0.2')]
  } finally {
    ids.forEach((id, i) => {
      require.cache[id] = saved[i]
    })
  }
}

const GENERATED_TYPES = [
  // an empty type scores 0 and is falsy, so 3.0.2's `type ? … : 0` tests
  // take both ways
  '',
  'application/octet-stream',
  'application/x-thing',
  'application/vnd.thing',
  'application/prs.thing',
  'application/thing',
  'application/thing+xml',
  'text/thing',
  'text/x-thing',
  'font/thing',
  'audio/thing',
  'video/thing',
  'image/x.thing',
  'image/thing',
  'model/thing'
]

const generatedDb = fc
  .uniqueArray(
    fc.record(
      {
        type: fc.constantFrom(...GENERATED_TYPES),
        source: fc.constantFrom(undefined, 'iana', 'apache', 'nginx'),
        charset: fc.constantFrom(undefined, 'UTF-8', 'US-ASCII'),
        extensions: fc.option(fc.array(fc.constantFrom('a', 'b', 'c', 'bin', 'thing', 'xml'), { maxLength: 3 }), {
          nil: undefined
        })
      },
      { requiredKeys: ['type'] }
    ),
    { selector: (e) => e.type, maxLength: GENERATED_TYPES.length }
  )
  .map((entries) => {
    const fakeDb = {}
    for (const { type, ...entry } of entries) {
      for (const key of Object.keys(entry)) if (entry[key] === undefined) delete entry[key]
      fakeDb[type] = entry
    }
    return fakeDb
  })

describe('maps built from other databases', () => {
  it('are the ones 3.0.2 builds', () => {
    check(
      fc.property(generatedDb, (fakeDb) => {
        const [ours, theirs] = loadWith(fakeDb)
        assert.notStrictEqual(ours, fork)
        assert.deepStrictEqual(ours.types, theirs.types)
        assert.deepStrictEqual(ours.extensions, theirs.extensions)
        assert.deepStrictEqual(Object.keys(ours.extensions), Object.keys(theirs.extensions))
        assert.deepStrictEqual(ours._extensionConflicts, theirs._extensionConflicts)
        for (const ext of ['a', 'b', 'c', 'bin', 'thing', 'xml']) {
          same((m) => [m.lookup(ext), m.contentType(ext)], ours, theirs)
        }
        for (const type of GENERATED_TYPES) {
          same((m) => [m.extension(type), m.charset(type), m.contentType(type)], ours, theirs)
        }
      })
    )
  })
})

describe('functions', () => {
  it('give 3.0.2 results for every type and extension in mime-db', () => {
    for (const type of TYPES) {
      for (const v of [type, type.toUpperCase(), ' ' + type + '; charset=x', type + ';q=1', type + ' extra']) {
        for (const [, fn] of FUNCTIONS) same((m) => fn(m, v))
      }
    }
    for (const ext of EXTENSIONS) {
      for (const v of [
        ext,
        '.' + ext,
        ext.toUpperCase(),
        'dir/file.' + ext,
        'C:\\dir\\file.' + ext,
        '.config.' + ext
      ]) {
        for (const [, fn] of FUNCTIONS) same((m) => fn(m, v))
      }
    }
  })

  it('give 3.0.2 results for generated types', () => {
    check(
      fc.property(typeString, (v) => {
        for (const [, fn] of FUNCTIONS) same((m) => fn(m, v))
      })
    )
  })

  it('give 3.0.2 results for generated paths', () => {
    check(
      fc.property(pathString, (v) => {
        for (const [, fn] of FUNCTIONS) same((m) => fn(m, v))
      })
    )
  })

  it('give 3.0.2 results for values that aren’t strings, and odd keys', () => {
    for (const v of [
      ...NOT_STRINGS,
      '',
      ...ODD_KEYS,
      ...ODD_KEYS.map((k) => 'text/' + k),
      ...ODD_KEYS.map((k) => k + '/x')
    ]) {
      for (const [, fn] of FUNCTIONS) same((m) => fn(m, v))
    }
  })
})

describe('contentType(str)', () => {
  // 3.0.2 calls exports.lookup and exports.charset, so replacing them on the
  // module changes contentType
  it('uses lookup and charset from the module when it is called', () => {
    const replacements = {
      lookup: [() => 'text/x-custom', () => false, () => 'image/png; charset=bin', () => ''],
      charset: [() => 'ISO-8859-1', () => false, () => '', () => 'X']
    }
    for (const [name, fns] of Object.entries(replacements)) {
      for (const replacement of fns) {
        for (const v of ['html', 'json', 'text/plain', 'image/png', 'unknown']) {
          same((m) => {
            const saved = m[name]
            const calls = []
            m[name] = (...args) => {
              calls.push(args)
              return replacement(...args)
            }
            try {
              return [m.contentType(v), calls]
            } finally {
              m[name] = saved
            }
          })
        }
      }
    }
  })
})

describe('mimeScore', () => {
  it('gives 3.0.2 scores for every type and source', () => {
    for (const type of TYPES) {
      for (const source of [db[type].source, undefined, 'iana', 'apache', 'nginx', 'other', ...ODD_KEYS]) {
        same((score) => score(type, source), forkScore, referenceScore)
      }
    }
  })

  it('gives 3.0.2 scores and errors for generated strings', () => {
    check(
      fc.property(typeString, fc.constantFrom(undefined, 'iana', 'nginx', 'x'), (v, source) => {
        same((score) => score(v, source), forkScore, referenceScore)
      })
    )
    for (const v of ['application/octet-stream', 'noslash', '', 'a/b/c', 'constructor/constructor', 'x/x-', 'x/.x']) {
      same((score) => score(v), forkScore, referenceScore)
    }
  })

  it('has 3.0.2’s name and length', () => {
    assert.strictEqual(forkScore.name, referenceScore.name)
    assert.strictEqual(forkScore.length, referenceScore.length)
  })
})

describe('module', () => {
  it('has 3.0.2 exports', () => {
    assert.deepStrictEqual(Object.keys(fork), Object.keys(reference))
    assert.deepStrictEqual(Object.getOwnPropertyNames(fork), Object.getOwnPropertyNames(reference))
    assert.strictEqual(fork.__esModule, reference.__esModule)
    assert.strictEqual(Object.getPrototypeOf(fork), Object.getPrototypeOf(reference))
    for (const name of ['lookup', 'extension', 'charset', 'contentType']) {
      assert.strictEqual(fork[name].name, reference[name].name)
      assert.strictEqual(fork[name].length, reference[name].length)
    }
    assert.deepStrictEqual(Object.keys(fork.charsets), Object.keys(reference.charsets))
    assert.strictEqual(fork.charsets.lookup, fork.charset)
    assert.strictEqual(reference.charsets.lookup, reference.charset)
  })

  // Node.js 22's import lists no `module.exports` name, so the two are
  // compared with each other only.
  it('import sees the names it sees in 3.0.2', () => {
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
          require.resolve('../../lib/mime-types'),
          require.resolve('mime-types-3.0.2')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
  })
})
