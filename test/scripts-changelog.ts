// The body of a GitHub release (scripts/changelog.js link): one link to the
// version's section of History.md at its tag. The anchors below are the ones
// GitHub gives those headings when it renders a file.

import assert from 'node:assert'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const SCRIPT = path.join(__dirname, '..', 'scripts', 'changelog.js')
const changelog = require(SCRIPT)

function history(...titles: string[]): string {
  return titles.map((t) => t + '\n' + '='.repeat(t.length) + '\n\n* a change\n').join('\n')
}

describe('scripts/changelog.js link', () => {
  it('links to the version heading with the anchor GitHub gives it', () => {
    const h = history('Unreleased (fork)', '5.4.1 / 2026-12-24', '5.4.0 / 2026-12-22')
    assert.strictEqual(
      changelog.link(h, '5.4.1', 'abedmurrar/express', 'v5.4.1'),
      'What changed in 5.4.1: [History.md](https://github.com/abedmurrar/express/blob/v5.4.1/History.md#541--2026-12-24)'
    )
    assert.strictEqual(
      changelog.link(h, '5.4.0', 'o/r', 'v5.4.0'),
      'What changed in 5.4.0: [History.md](https://github.com/o/r/blob/v5.4.0/History.md#540--2026-12-22)'
    )
  })

  it('keeps letters, digits and hyphens of a prerelease version', () => {
    const h = history('5.5.0-fork.0 / 2027-01-02', '10.12.3 / 2030-11-30')
    assert.match(changelog.link(h, '5.5.0-fork.0', 'o/r', 't'), /#550-fork0--2027-01-02\)$/)
    assert.match(changelog.link(h, '10.12.3', 'o/r', 't'), /#10123--2030-11-30\)$/)
  })

  it('gives null for a version History.md has no section for', () => {
    assert.strictEqual(changelog.link(history('5.4.0 / 2026-12-22'), '5.4', 'o/r', 't'), null)
  })

  it('prints the link for a released version of the real History.md', function () {
    // Windows runners can take more than 10 seconds to start Node.js
    this.timeout(60000)
    const out = execFileSync(process.execPath, [SCRIPT, 'link', '5.4.0', 'abedmurrar/express', 'v5.4.0'], {
      encoding: 'utf8'
    })
    assert.strictEqual(
      out,
      'What changed in 5.4.0: [History.md](https://github.com/abedmurrar/express/blob/v5.4.0/History.md#540--2026-12-22)\n'
    )
  })

  it('exits with an error for an unknown version or missing arguments', function () {
    // Windows runners can take more than 10 seconds to start Node.js
    this.timeout(60000)
    assert.throws(() => execFileSync(process.execPath, [SCRIPT, 'link', '9.9.9', 'o/r', 't'], { stdio: 'pipe' }))
    assert.throws(() => execFileSync(process.execPath, [SCRIPT, 'link', '5.4.0'], { stdio: 'pipe' }))
  })
})
