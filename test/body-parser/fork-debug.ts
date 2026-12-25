// Our body-parser fork's test/fork-debug.js: the debug lines every request
// makes are body-parser 2.4.0's with a section enabled, and there are none
// with it off. On master the calls are behind `debug.enabled`; on the 6.x
// line they're plain calls, since util.debuglog's `enabled` getter costs
// more than a disabled call (VENDORED.md).
//
// On the 6.x line body-parser logs through Node's util.debuglog, which reads
// NODE_DEBUG once, when the process starts, so each case runs in a child
// process (as test/fork-router-warnings.ts does).

import assert from 'node:assert'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = path.join(__dirname, '..', '..')

// Posts the body through the parser made by `make` (source text, given
// `bodyParser`) in a child process with NODE_DEBUG=body-parser:* or without
// NODE_DEBUG, and returns body-parser's lines ("BODY-PARSER:JSON <pid>:
// message" comes back as "body-parser:json message"). The child keeps the
// rest of this process's environment, so its coverage is still collected.
function logged(make, type, body, enabled) {
  const env = Object.assign({}, process.env)
  if (enabled) env.NODE_DEBUG = 'body-parser:*'
  else delete env.NODE_DEBUG
  const script = [
    'const http = require("node:http")',
    'const bodyParser = require(' + JSON.stringify(path.join(ROOT, 'lib', 'body-parser')) + ')',
    'const parser = ' + make,
    'const server = http.createServer(function (req, res) {',
    '  parser(req, res, function (err) { res.statusCode = err ? 500 : 200; res.end(err ? err.message : "ok") })',
    '})',
    'server.listen(0, "127.0.0.1", function () {',
    '  const req = http.request({ host: "127.0.0.1", port: server.address().port, method: "POST",',
    '    headers: { "Content-Type": ' + JSON.stringify(type) + ' } }, function (res) {',
    '    let text = ""',
    '    res.on("data", function (chunk) { text += chunk })',
    '    res.on("end", function () { process.stdout.write(text); server.close() })',
    '  })',
    '  req.end(' + JSON.stringify(body) + ')',
    '})'
  ].join('\n')
  const child = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8', env: env })
  assert.strictEqual(child.status, 0, child.stdout + child.stderr)
  assert.strictEqual(child.stdout, 'ok')
  const lines = []
  const re = /^(BODY-PARSER:[A-Z]+) \d+: (.*)$/gm
  let m = re.exec(child.stderr)
  while (m) {
    lines.push(m[1].toLowerCase() + ' ' + m[2])
    m = re.exec(child.stderr)
  }
  return lines
}

describe('body-parser debug lines (fork)', function () {
  it('logs each step of json()', function () {
    assert.deepStrictEqual(logged('bodyParser.json()', 'application/json', '{"a":1}', true), [
      'body-parser:json content-type "application/json"',
      'body-parser:json content-encoding "identity"',
      'body-parser:json read body',
      'body-parser:json parse body',
      'body-parser:json parse json'
    ])
  })

  it('logs the same for json({ strict: false })', function () {
    assert.deepStrictEqual(logged('bodyParser.json({ strict: false })', 'application/json', '1', true), [
      'body-parser:json content-type "application/json"',
      'body-parser:json content-encoding "identity"',
      'body-parser:json read body',
      'body-parser:json parse body',
      'body-parser:json parse json'
    ])
  })

  it('names the urlencoded parser it used', function () {
    const type = 'application/x-www-form-urlencoded'
    assert.deepStrictEqual(logged('bodyParser.urlencoded()', type, 'a=1', true).slice(-1), [
      'body-parser:urlencoded parse urlencoding'
    ])
    assert.deepStrictEqual(logged('bodyParser.urlencoded({ extended: true })', type, 'a=1', true).slice(-1), [
      'body-parser:urlencoded parse extended urlencoding'
    ])
  })

  it('logs nothing when no section is enabled', function () {
    assert.deepStrictEqual(logged('bodyParser.json()', 'application/json', '{"a":1}', false), [])
    assert.deepStrictEqual(logged('bodyParser.json({ strict: false })', 'application/json', '1', false), [])
    assert.deepStrictEqual(
      logged('bodyParser.urlencoded({ extended: true })', 'application/x-www-form-urlencoded', 'a=1', false),
      []
    )
  })
})
