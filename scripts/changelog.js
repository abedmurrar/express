'use strict'

// Reads and updates History.md, which uses Express's setext headings:
//
//   Unreleased (fork)
//   =================
//
//   5.3.0 / 2026-10-09
//   ==================
//
// The notes of the next release are collected under "Unreleased (fork)".
// scripts/release.js moves them under "<version> / <date>".
//
//   node scripts/changelog.js link <version> <owner/repo> <tag>
//
// prints the body of the version's GitHub release: a link to its section of
// History.md at the tag. The notes aren't copied there, because GitHub links
// the upstream issue references they credit (owner/repo#N) on a release page.
//
// Adapted from the objection fork (abedmurrar/objection.js, scripts/changelog.js).

const fs = require('node:fs')
const path = require('node:path')

const historyPath = path.join(__dirname, '..', 'History.md')
const UNRELEASED = 'Unreleased (fork)'

// With \n line ends: a Windows checkout has \r\n (the repository sets no
// eol), and "=====\r" wouldn't read as a heading's underline.
function read() {
  return fs.readFileSync(historyPath, 'utf8').replace(/\r\n/g, '\n')
}

// Indexes of setext headings: a non-empty line followed by a line of `=`.
function headings(lines) {
  const out = []
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i].trim() !== '' && /^=+$/.test(lines[i + 1])) out.push(i)
  }
  return out
}

// The line index of the heading whose title is `title` (exactly, or followed
// by " / <date>"), or undefined.
function find(lines, heads, title) {
  return heads.find(function (i) {
    return lines[i] === title || lines[i].startsWith(title + ' / ')
  })
}

// The text under that heading, up to the next heading.
function section(history, title) {
  const lines = history.split('\n')
  const heads = headings(lines)
  const start = find(lines, heads, title)
  if (start === undefined) return null
  const next = heads.find(function (i) {
    return i > start
  })
  return lines
    .slice(start + 2, next === undefined ? lines.length : next)
    .join('\n')
    .trim()
}

// The anchor GitHub gives a heading: lower case, punctuation dropped, each
// space a hyphen, so "5.4.0 / 2026-12-22" is #540--2026-12-22.
function anchor(title) {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

// A link to the section of `version` in History.md at `tag`, or null.
function link(history, version, repo, tag) {
  const lines = history.split('\n')
  const start = find(lines, headings(lines), version)
  if (start === undefined) return null
  const url = 'https://github.com/' + repo + '/blob/' + tag + '/History.md#' + anchor(lines[start])
  return 'What changed in ' + version + ': [History.md](' + url + ')'
}

function unreleasedNotes(history) {
  return section(history, UNRELEASED)
}

// Moves the unreleased notes under a heading for `version`, and leaves an
// empty "Unreleased (fork)" section above it.
function release(history, version, date) {
  const heading = UNRELEASED + '\n' + '='.repeat(UNRELEASED.length) + '\n'
  if (!history.startsWith(heading)) {
    throw new Error('History.md does not start with the "' + UNRELEASED + '" section')
  }
  if (section(history, version) !== null) {
    throw new Error('History.md already has a section for ' + version)
  }
  const title = version + ' / ' + date
  return heading + '\n' + title + '\n' + '='.repeat(title.length) + '\n' + history.slice(heading.length)
}

function write(history) {
  fs.writeFileSync(historyPath, history)
}

module.exports = { historyPath, read, section, link, unreleasedNotes, release, write }

if (require.main === module) {
  const [command, version, repo, tag] = process.argv.slice(2)
  if (command !== 'link' || !version || !repo || !tag) {
    console.error('usage: node scripts/changelog.js link <version> <owner/repo> <tag>')
    process.exit(1)
  }
  const body = link(read(), version, repo, tag)
  if (body === null) {
    console.error('No section for ' + version + ' in History.md')
    process.exit(1)
  }
  console.log(body)
}
