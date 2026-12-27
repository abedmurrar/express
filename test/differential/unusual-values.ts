// Differential test: every request, response and app method, body parser and
// static option is called with 58 unusual values (test/support/unusual-values.mjs)
// on Express 5.3.0 from npm and on this repository. Each answer, with the errors
// logged or not caught, must be the same, except for the differences in `allowed`,
// which must still be there (so the list never goes stale). The codes this fork
// adds to Express's errors aren't compared.
//
// Scenarios say what an app should do; this finds what nobody thought to write
// down, such as `res.set('Content-Type', undefined)`, which sent "undefined"
// from 5.4.0 to 5.5.2.

import assert from 'node:assert'
import { fork } from 'node:child_process'
import path from 'node:path'

type Results = Record<string, string>

interface Difference {
  why: string
  /** The cases it is about: `<call> | <value>` */
  cases: RegExp
  /** This repository's answer, from Express 5.3.0's... */
  change?: (theirs: string, ours: string) => string
  /** ...or what it matches */
  ours?: RegExp
}

const allowed: Difference[] = [
  {
    why: 'no ETag from a body that a 204 or 304 drops',
    cases: /^res\.(sendStatus|status\(v\)\.(json|send)) \| (204|304)$/,
    change: (theirs) => theirs.replace(/\["etag","(?:[^"\\]|\\.)*"\],?/, '')
  },
  {
    why: 'res.download with an empty path throws, as res.sendFile does',
    cases: /^res\.download \| empty$/,
    ours: /^500 .* \|\| logged TypeError: path argument is required to res\.sendFile \[ \]$/s
  },
  {
    why: 'res.links with nothing to add sends no header',
    cases: /^res\.links(\(\) \| .+| \{next\} \| (undefined|null|\[\]|\[null\]))$/,
    change: (theirs) => theirs.replace(/,\["link","(<(undefined|null)>; rel=\\"\w+\\")?"\]/, '')
  },
  {
    why: 'an unknown Content-Type is kept as given, but not one with no value',
    cases: /^res\.set\('Content-Type', v\)\.send \| (?!(undefined|null|empty|false|0|NaN)$)/,
    change: (theirs, ours) =>
      theirs.replace('"content-type","text/html; charset=utf-8"', String(/"content-type","(?:[^"\\]|\\.)*"/.exec(ours)))
  },
  {
    why: 'an unknown Content-Type that no header can hold throws',
    cases: /^res\.set\('Content-Type', v\)\.send \| (☃|a\\nb)$/,
    ours: /^500 .* \|\| logged TypeError: Invalid character in header content \["Content-Type"\] \[ERR_INVALID_CHAR \]$/s
  },
  {
    why: 'the body of a redirect with an unnamed status says the status',
    cases: /^res\.redirect\(v, url\) \| 999$/,
    change: (theirs) => theirs.replaceAll('undefined', '999').replace('"101"', '"89"')
  },
  {
    why: 'res.redirect sets no headers before it throws for a bad status',
    cases: /^res\.redirect\(v, url\) \| /,
    change: (theirs) => theirs.replace(/^(500 .*)\["location","\/to"\],\["vary","Accept"\],/, '$1')
  },
  {
    why: 'an invalid status with no string form gets the usual error',
    cases: /^res\.redirect\(v, url\) \| nullproto$/,
    ours: /^500 .* \|\| logged TypeError: Invalid status code: \{"k":"v"\}\. Status code must be an integer\. \[ \]$/s
  },
  {
    why: 'an invalid header for res.sendFile goes to the error handler, where it ended the process',
    cases: /^res\.sendFile \{headers\} \| (☃|a\\nb|\{a:undefined\})$/,
    ours: /^500 .* \|\| logged TypeError: Invalid (character|value) [^|]* 500\]$/s
  },
  {
    why: 'res.sendFile has its own etag option',
    cases: /^res\.sendFile \{etag\} \| (0|empty|NaN|false)$/,
    change: (theirs) => theirs.replace(/,\["etag","(?:[^"\\]|\\.)*"\]/, '')
  },
  {
    why: 'the error page leaves out a header Node refuses, where it ended the process',
    cases:
      /^next\(\{headers: (v\}\) \| \{a:undefined\}|\{'X-A': v\}\}\) \| (undefined|☃|a\\nb|Symbol|function|nullproto))$/,
    ours: /^400 .* \|\| logged Error: m \[ 400\]$/s
  },
  {
    why: 'the error for a setting names a Symbol',
    cases: /^app\.set\('(etag|query parser)', v\) \| Symbol$/,
    ours: /^throws TypeError: unknown value for (etag|query parser) function: Symbol\(s\) \[ \]$/
  }
]

const HELPER = path.join(__dirname, '..', 'support', 'unusual-values.mjs')

function run(express: string): Promise<Results> {
  return new Promise(function (resolve, reject) {
    const child = fork(HELPER, [express], { env: { ...process.env, NODE_ENV: 'production' } })
    let results: Results | undefined
    child.on('message', (message) => (results = message as Results))
    child.on('error', reject)
    child.on('close', (code) => (results ? resolve(results) : reject(new Error('the helper ended with ' + code))))
  })
}

describe('differential: unusual values give what Express 5.3.0 gives', function () {
  let theirs: Results
  let ours: Results

  this.timeout(240000)
  before(async function () {
    ;[theirs, ours] = await Promise.all([
      run(require.resolve('express-baseline')),
      run(path.join(__dirname, '..', '..', 'index.js'))
    ])
    for (const name in ours) ours[name] = ours[name].replace(/EXPRESS_ERR_\w+/g, '')
  })

  it('but for the differences in `allowed`', function () {
    assert.ok(Object.keys(theirs).length > 7000)
    assert.deepStrictEqual(Object.keys(ours), Object.keys(theirs))

    const seen = new Set<Difference>()
    const unexpected: string[] = []
    for (const name in theirs) {
      if (ours[name] === theirs[name]) continue
      const difference = allowed.find(function ({ cases, change, ours: pattern }) {
        if (!cases.test(name)) return false
        return pattern ? pattern.test(ours[name]) : change!(theirs[name], ours[name]) === ours[name]
      })
      if (difference) seen.add(difference)
      else unexpected.push(`${name}\n  5.3.0: ${theirs[name]}\n  ours:  ${ours[name]}`)
    }

    assert.strictEqual(unexpected.slice(0, 20).join('\n'), '', unexpected.length + ' answers differ')
    assert.deepStrictEqual(
      allowed.filter((difference) => !seen.has(difference)).map((difference) => difference.why),
      [],
      'no longer different: remove them from `allowed`'
    )
  })
})
