'use strict'

// Fails when npm knows a security advisory for a package this repository has a
// copy of, at the version the copy has the results of (VENDORED.md's table),
// for Express 5.3.0, or for one of our dependencies.
//
// `npm audit` looks installed packages up by name, so in an app it can't match
// our copies: this is how we hear of them. After taking a fix, the table names
// the fixed version, and the check passes again.

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..')
const { dependencies } = require('../package.json')

/** The npm version each copy follows: "2.3.0 (upstream's tag; …" or "6.17.3-fork.0 (…, with 6.17.2's results)". */
function copies(markdown) {
  const versions = {}
  for (const line of markdown.split('\n')) {
    const [, name, , version] = line.split('|')
    if (!/^ `[^`]+` $/.test(name ?? '')) continue
    const found = /(\d+\.\d+\.\d+)'s/.exec(version) || /^ (\d+\.\d+\.\d+) /.exec(version)
    if (!found) throw new Error('VENDORED.md: no npm version for' + name)
    versions[name.slice(2, -2)] = found[1]
  }
  return versions
}

function npm(args, cwd) {
  return execFileSync('npm', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
}

/** npm's audit report: it exits 1 when there is an advisory, with the report in its output. */
function audit(cwd) {
  let output
  try {
    output = npm(['audit', '--json'], cwd)
  } catch (err) {
    output = err.stdout
  }
  const report = JSON.parse(output)
  if (!report.vulnerabilities) throw new Error('npm audit failed: ' + output)
  return report.vulnerabilities
}

const vendored = copies(fs.readFileSync(path.join(root, 'VENDORED.md'), 'utf8'))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advisories-'))
try {
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ private: true, dependencies: { ...dependencies, ...vendored, express: '5.3.0' } })
  )
  npm(['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], dir)

  const found = Object.values(audit(dir))
  for (const { name, via } of found) {
    for (const advisory of via) {
      // a string names the dependency the advisory is for
      if (typeof advisory === 'object') {
        console.error(`${name} ${advisory.range}: ${advisory.title} (${advisory.severity}) ${advisory.url}`)
      }
    }
  }
  console.log(
    `${Object.keys(vendored).length} copies, Express 5.3.0 and our dependencies: ${found.length} with an advisory`
  )
  if (found.length) process.exitCode = 1
} finally {
  fs.rmSync(dir, { recursive: true })
}
