'use strict'

// Prepares a release: checks, bumps the version, dates History.md, commits
// and tags. Pushing the tag starts .github/workflows/release.yml, which runs
// CI and publishes. Nothing is pushed by this script. See RELEASING.md.
//
//   npm run release -- <version|patch|minor|major|prerelease|prepatch|preminor|premajor> [--dry-run]
//
// Adapted from the objection fork (abedmurrar/objection.js, scripts/release.js).

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const changelog = require('./changelog')

const root = path.join(__dirname, '..')
// Each release line's branch and the major version it publishes: 5.x from
// master, the breaking 6.x line from its own branch
const RELEASE_LINES = { master: 5, '6.x': 6 }
const INCREMENTS = ['patch', 'minor', 'major', 'prerelease', 'prepatch', 'preminor', 'premajor']

function run(cmd, args, opts) {
  const out = execFileSync(cmd, args, Object.assign({ cwd: root, encoding: 'utf8' }, opts))
  return out === null ? '' : out.trim()
}

function fail(message) {
  console.error('release: ' + message)
  process.exit(1)
}

function currentVersion() {
  return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
}

function preid(version) {
  const match = /-([a-z]+)\./.exec(version)
  return match ? match[1] : 'fork'
}

function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const target = args.find(function (a) {
    return !a.startsWith('--')
  })

  if (!target || !(INCREMENTS.includes(target) || /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(target))) {
    fail('usage: npm run release -- <version|' + INCREMENTS.join('|') + '> [--dry-run]')
  }

  const branch = run('git', ['branch', '--show-current'])
  const major = RELEASE_LINES[branch]
  if (major === undefined && !dryRun)
    fail('releases are made from ' + Object.keys(RELEASE_LINES).join(' or ') + ', not "' + branch + '"')
  if (run('git', ['status', '--porcelain']) !== '' && !dryRun) fail('the working tree has uncommitted changes')

  const notes = changelog.unreleasedNotes(changelog.read())
  if (!notes) fail('the "Unreleased (fork)" section of History.md is empty')

  // No lint or tests here: the release workflow runs all of CI on the tag
  // before it publishes, and publishes nothing if a check fails.

  const from = currentVersion()

  // the major the release will have: an exact version's own, else the
  // current one, one higher for major and premajor
  const toMajor = INCREMENTS.includes(target)
    ? Number(from.split('.')[0]) + (target === 'major' || target === 'premajor' ? 1 : 0)
    : Number(target.split('.')[0])
  if (major !== undefined && toMajor !== major) {
    const hint = toMajor < major ? ' (give the version, as in "npm run release -- ' + major + '.0.0-rc.0")' : ''
    fail('a ' + toMajor + '.x version is not released from "' + branch + '", which publishes ' + major + '.x' + hint)
  }
  const versionArgs = ['version', target, '--no-git-tag-version', '--preid', preid(from)]

  if (dryRun) {
    console.log('\nDry run: would run "npm ' + versionArgs.join(' ') + '" (now ' + from + '),')
    console.log('date History.md, commit "Release v<version>" and tag it. Notes:\n')
    console.log(notes)
    return
  }

  run('npm', versionArgs)
  const version = currentVersion()
  const date = new Date().toISOString().slice(0, 10)
  changelog.write(changelog.release(changelog.read(), version, date))

  run('git', ['add', 'package.json', changelog.historyPath])
  run('git', ['commit', '-m', 'Release v' + version])
  run('git', ['tag', '-a', 'v' + version, '-m', 'v' + version])

  const distTag = version.includes('-') ? 'next' : 'latest, or latest-' + major + " if npm's latest is a newer major"
  console.log(
    '\nCommitted and tagged v' + version + ' (' + from + ' -> ' + version + ', npm dist-tag "' + distTag + '").'
  )
  console.log('Nothing was pushed. To publish:\n\n  git push origin ' + branch + ' --follow-tags\n')
  console.log('To undo instead:\n\n  git tag -d v' + version + ' && git reset --hard HEAD~1')
}

main()
