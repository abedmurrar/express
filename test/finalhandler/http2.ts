// Not in finalhandler 2.1.1: on HTTP/2, the error page leaves out the
// connection-specific headers RFC 9113 section 8.2.2 forbids. Node throws
// ERR_HTTP2_INVALID_CONNECTION_HEADERS when a response with one is sent, and
// finalhandler sends its page where no handler catches the throw, so 2.1.1
// ends the process. On HTTP/1 the headers stay as they are, but for
// Transfer-Encoding, which never goes with the page's Content-Length.

import assert from 'node:assert'
import http from 'node:http'
import http2 from 'node:http2'
import finalhandler from '../../lib/finalhandler'

// What an app can set, and Node refuses on HTTP/2. `TE` is allowed only as
// "trailers"; `Connection` is dropped by Node with a warning when it is set.
const HTTP1_HEADERS = {
  'Keep-Alive': 'timeout=5',
  'Proxy-Connection': 'keep-alive',
  'Transfer-Encoding': 'chunked',
  Upgrade: 'h2c',
  'HTTP2-Settings': 'AAMAAABkAARAAAAAAAIAAAAA',
  TE: 'gzip'
}

// What finalhandler threw while sending its page, if anything (2.1.1 throws
// ERR_HTTP2_INVALID_CONNECTION_HEADERS here).
let thrown = null

function handler(req, res) {
  // finalhandler sends its page a tick later, once the request has ended.
  // A throw there is caught so the stream is reset and the client's request
  // fails, instead of leaving it pending and the test process open.
  const end = res.end
  res.end = function () {
    try {
      return end.apply(this, arguments)
    } catch (err) {
      thrown = err
      res.stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR)
      return this
    }
  }
  send(req, res)
}

function send(req, res) {
  const done = finalhandler(req, res)
  if (req.url === '/set') {
    // headers the app set before the error
    for (const [name, value] of Object.entries(HTTP1_HEADERS)) res.setHeader(name, value)
    res.setHeader('X-Kept', 'yes')
    done(new Error('oops'))
  } else {
    // headers the error carries
    const headers = { ...HTTP1_HEADERS, 'Retry-After': '1' }
    done(Object.assign(new Error('busy'), { status: 503, headers: headers }))
  }
}

function listen(server) {
  return new Promise<any>(function (resolve) {
    server.listen(0, '127.0.0.1', function () {
      resolve(server.address().port)
    })
  })
}

function close(server) {
  return new Promise<any>(function (resolve) {
    server.close(resolve)
  })
}

function getHttp2(session, path) {
  return new Promise<any>(function (resolve, reject) {
    const stream = session.request({ ':path': path })
    let headers
    let body = ''
    stream.setEncoding('utf8')
    stream.on('response', function (h) {
      headers = h
    })
    stream.on('data', function (chunk) {
      body += chunk
    })
    stream.on('end', function () {
      resolve({ status: headers[':status'], headers: headers, body: body })
    })
    stream.on('error', reject)
  })
}

function getHttp1(port, path) {
  return new Promise<any>(function (resolve, reject) {
    http
      .get({ host: '127.0.0.1', port: port, path: path, agent: false }, function (res) {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', function (chunk) {
          body += chunk
        })
        res.on('end', function () {
          resolve({ status: res.statusCode, headers: res.headers, body: body })
        })
      })
      .on('error', reject)
  })
}

describe('HTTP/1 connection headers', function () {
  it('are left out of the error page on HTTP/2', { timeout: 5000 }, async function () {
    const warnings = []
    function onWarning(warning) {
      warnings.push(warning.message)
    }
    const server = http2.createServer(handler)
    const port = await listen(server)
    const session = http2.connect('http://127.0.0.1:' + port)
    process.on('warning', onWarning)
    thrown = null
    try {
      const set = await getHttp2(session, '/set')
      assert.strictEqual(set.status, 500)
      assert.strictEqual(set.headers['x-kept'], 'yes')
      assert.match(set.body, /Error: oops/)

      const error = await getHttp2(session, '/error')
      assert.strictEqual(error.status, 503)
      assert.strictEqual(error.headers['retry-after'], '1')
      assert.match(error.body, /Error: busy/)

      for (const res of [set, error]) {
        for (const name of Object.keys(HTTP1_HEADERS)) {
          assert.ok(!(name.toLowerCase() in res.headers), name)
        }
      }
    } catch (err) {
      throw thrown ?? err
    } finally {
      process.removeListener('warning', onWarning)
      session.close()
      await close(server)
    }
    assert.deepStrictEqual(warnings, [])
  })

  it("are taken from a response made by hand, which can't list its headers", async function () {
    const removed: string[] = []
    const page = await new Promise((resolve) => {
      const res = { setHeader() {}, removeHeader: (name: string) => removed.push(name), end: resolve }
      const req = { httpVersionMajor: 2, stream: {}, method: 'GET', complete: true, readableEnded: true, headers: {} }
      finalhandler(req as any, res as any)()
    })
    assert.match(String(page), /<pre>Cannot GET/)
    assert.deepStrictEqual(
      removed.sort(),
      ['Content-Encoding', 'Content-Language', 'Content-Range', 'Trailer', ...Object.keys(HTTP1_HEADERS)].sort()
    )
  })

  it('stay on HTTP/1', { timeout: 5000 }, async function () {
    const server = http.createServer(handler)
    const port = await listen(server)
    try {
      const error = await getHttp1(port, '/error')
      assert.strictEqual(error.status, 503)
      assert.strictEqual(error.headers['keep-alive'], 'timeout=5')
      assert.strictEqual(error.headers['proxy-connection'], 'keep-alive')
      assert.strictEqual(error.headers.upgrade, 'h2c')
      assert.strictEqual(error.headers['http2-settings'], 'AAMAAABkAARAAAAAAAIAAAAA')
      assert.strictEqual(error.headers.te, 'gzip')
      assert.strictEqual(error.headers['retry-after'], '1')
      assert.ok(!('transfer-encoding' in error.headers))
    } finally {
      await close(server)
    }
  })
})
