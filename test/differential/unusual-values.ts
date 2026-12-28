// Differential test: every request, response and app method, body parser and
// static option is called with 58 unusual values (test/support/unusual-values.mjs)
// on Express 5.3.0 from npm and on this repository. Each answer, with the errors
// logged or not caught, must be the same, except for the differences in `allowed`,
// which must still be there (so the list never goes stale). The codes this fork
// adds to Express's errors aren't compared. The changes of 6.x are in `sixX`,
// each with its MIGRATING-6.md section, and in onSixX().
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

// the values that are strings, but the empty one
const TEXTS = String.raw`space|text|html|\.html|text/html|a/b;charset=x|utf-8|gzip|en|\*|/p|http://h/ü\?q=1|x@y,z|x y"%|é|☃|a\\nb|'200'`

const sixX: Difference[] = [
  {
    why: '"res.redirect throws on a bad url or status": the url',
    cases: new RegExp(String.raw`^res\.redirect(\(301, v\))? \| (?!(${TEXTS})$)`),
    ours: /^500 .* \|\| logged TypeError: (url argument is required to res\.redirect|res\.redirect: url must be a string) \[ \]$/s
  },
  {
    why: '"res.redirect throws on a bad url or status": the status',
    cases: /^res\.redirect\(v, url\) \| (?!(-?[\d.]+|NaN|Infinity)$)/,
    ours: /^500 .* \|\| logged TypeError: res\.redirect: status must be a number \[ \]$/s
  },
  {
    why: '"The default error log skips 4xx errors": one with a statusCode',
    cases: /^next\(\{statusCode: v\}\) \| 404$/,
    change: (theirs) => theirs.replace(/ \|\| logged Error: m \[ \]$/, '')
  },
  {
    why: '"res.links() takes an array of link objects"',
    cases: /^res\.links\(\) \| \[.+\]$/,
    change: (theirs) => theirs.replace(/,\["link","(?:[^"\\]|\\.)*"\]/, '')
  },
  {
    why: '"res.set(\'Content-Type\') sets the value as given"',
    cases: /^res\.set\('Content-Type', v\)\.send \| text$/,
    change: (theirs) => theirs.replace('"text/plain; charset=utf-8"', '"text"')
  },
  {
    why: '"trust proxy no longer takes a hop count"',
    cases: /^app\.set\('trust proxy', v\) \| (-?[\d.]+|NaN|Infinity)$/,
    ours: /^throws TypeError: app\.set\('trust proxy', \S+\): a hop count is not supported; [^|]* \[ \]$/
  },
  {
    why: '"Cookies are written as cookie 2.0.2 writes them": fewer characters of a value are encoded',
    cases: /^res\.cookie\('n', v\) \| /,
    change: (theirs) => theirs.replace(/(?<=\["n=)[^;]+/, decodeURIComponent)
  },
  {
    why: '"Cookies are written as cookie 2.0.2 writes them": more characters in a name',
    cases: /^res\.(cookie\(v, 'x'\)|clearCookie\(\)) \| /,
    ours: /^200 OK \[\["content-length","0"\],\["set-cookie",\["[^"=; ]+=x?; Path=\/(; Expires=Thu, 01 Jan 1970 00:00:00 GMT)?"\]\]\] $/
  },
  {
    why: '"Cookies are written as cookie 2.0.2 writes them": the errors say the value',
    cases: /^res\.(cookie|clearCookie)\b/,
    change: (theirs, ours) =>
      theirs.replace(
        /(?:option|argument) (\w+) is invalid \[ \]$/,
        (error, what) => new RegExp(String.raw`cookie ${what} is invalid: .* \[ \]$`, 's').exec(ours)?.[0] ?? error
      )
  },
  {
    why: '"Cookies are written as cookie 2.0.2 writes them": the errors say the value, which has no string form',
    cases: /^res\.cookie \{(sameSite|priority)\} \| (Symbol|nullproto)$/,
    ours: /^500 .* \|\| logged TypeError: Cannot convert (a Symbol value to a string|object to primitive value) \[ \]$/s
  },
  {
    why: '"Cookies are written as cookie 2.0.2 writes them": expires that is no Date, encode that is no function',
    cases: /^res\.cookie \{(expires|encode)\} \| /,
    ours: /^500 .* \|\| logged TypeError: (opt\.expires\.getUTCFullYear|enc) is not a function \[ \]$/s
  }
]

const allowed: Difference[] = [
  ...sixX,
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
    why: 'an invalid header for res.sendFile goes to the error handler, where it ended the process',
    cases: /^res\.sendFile \{headers\} \| (☃|a\\nb|\{a:undefined\})$/,
    ours: /^500 .* \|\| logged TypeError: Invalid (character|value) [^|]* 500\]$/s
  },
  {
    why: 'an answer that a 304 can not follow has no ETag',
    cases: /^res\.(sendStatus|status\(v\)\.(json|send)) \| (404|999)$/,
    change: (theirs) => theirs.replace(/,\["etag","(?:[^"\\]|\\.)*"\]/, '')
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
    ours: /^400 [^|]*$/
  },
  {
    why: 'the error for a setting names a Symbol',
    cases: /^app\.set\('(etag|query parser)', v\) \| Symbol$/,
    ours: /^throws TypeError: unknown value for (etag|query parser) function: Symbol\(s\) \[ \]$/
  }
]

// Express 5.3.0's answer with what 6.x changes in all of them: "X-Powered-By is
// no longer sent" and "The default error log skips 4xx errors"
function onSixX(theirs: string): string {
  return theirs.replace(/,?\["x-powered-by","Express"\]/, '').replace(/ \|\| logged [^|]* 4\d\d\]$/, '')
}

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
    for (const name in theirs) theirs[name] = onSixX(theirs[name])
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
