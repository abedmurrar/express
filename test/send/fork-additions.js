'use strict'

// Tests this fork adds for the vendored send (kept apart from send's own
// test file so that file can be re-synced from upstream unchanged).

const assert = require('node:assert')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const request = require('supertest')
const send = require('../../lib/send')

const FIXTURES = path.join(__dirname, 'fixtures')

describe('send (fork additions)', function () {
  it('answers 404 when a path ending in a separator stats as a file', function (done) {
    // With index files off, a trailing separator goes straight to sendFile.
    // Linux and macOS reject "file/" with ENOTDIR before this point; Windows
    // can stat it as the file. Simulate that answer, and count that the stub
    // really ran.
    let stubbed = 0
    const realStat = fs.stat
    const file = path.join(FIXTURES, 'name.txt')
    fs.stat = function (p, cb) {
      if (p === file + path.sep) {
        stubbed++
        return realStat.call(fs, file, cb)
      }
      return realStat.apply(fs, arguments)
    }
    const server = http.createServer(function (req, res) {
      send(req, '/name.txt/', { root: FIXTURES, index: false }).pipe(res)
    })
    request(server)
      .get('/')
      .expect(404, function (err) {
        fs.stat = realStat
        if (!err) assert.strictEqual(stubbed, 1, 'the fs.stat stub was not used')
        done(err)
      })
  })

  // Windows reports these failures as ENOENT, so without a stub the other
  // cases of onStatError only run on Linux and macOS.
  ;['ENAMETOOLONG', 'ENOTDIR'].forEach(function (code) {
    it('answers 404 when stat fails with ' + code, function (done) {
      const realStat = fs.stat
      const file = path.join(FIXTURES, 'name.txt')
      let stubbed = 0
      fs.stat = function (p, cb) {
        if (p === file) {
          stubbed++
          const err = new Error(code)
          err.code = code
          return process.nextTick(cb, err)
        }
        return realStat.apply(fs, arguments)
      }
      const server = http.createServer(function (req, res) {
        send(req, '/name.txt', { root: FIXTURES }).pipe(res)
      })
      request(server)
        .get('/')
        .expect(404, function (err) {
          fs.stat = realStat
          if (!err) assert.strictEqual(stubbed, 1, 'the fs.stat stub was not used')
          done(err)
        })
    })
  })

  it('restores fs.stat after the test above', function () {
    assert.strictEqual(typeof fs.stat, 'function')
    assert.notStrictEqual(fs.stat.name, '')
  })
})
