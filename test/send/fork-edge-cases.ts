// Cases of the vendored send that no test reached, found by mutation testing:
// headers the app set before send runs, the error a missing file gives, a
// path that ends in "..", how If-Match, If-Unmodified-Since and Range are read,
// a HEAD request's file, a directory's redirect when the path has no leading
// slash, and a stat error other than a missing file.
// Kept apart from send's own test file so that file can be re-synced from
// upstream unchanged.

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import request from 'supertest'
import send from '../../lib/send'

const FIXTURES = path.join(__dirname, 'fixtures')

// A server that sends `file` (the request path when not given) with `opts`.
function server(opts: Record<string, unknown>, file?: string, before?: (res: http.ServerResponse) => void) {
  return http.createServer(function (req, res) {
    if (before) before(res)
    send(req, file ?? (req.url as string), opts).pipe(res)
  })
}

describe('send (fork edge cases)', function () {
  it('keeps the Accept-Ranges and Last-Modified the app set', function () {
    const app = server({ root: FIXTURES }, '/name.txt', function (res) {
      res.setHeader('Accept-Ranges', 'none')
      res.setHeader('Last-Modified', 'Wed, 21 Oct 2015 07:28:00 GMT')
    })
    return request(app)
      .get('/')
      .expect('Accept-Ranges', 'none')
      .expect('Last-Modified', 'Wed, 21 Oct 2015 07:28:00 GMT')
      .expect(200, 'tobi')
  })

  it("gives a missing file's error with expose false", function () {
    const app = http.createServer(function (req, res) {
      send(req, '/nope.txt', { root: FIXTURES })
        .on('error', function (err: { status: number; expose: boolean; code: string }) {
          res.end(JSON.stringify([err.status, err.expose, err.code]))
        })
        .pipe(res)
    })
    return request(app).get('/').expect(200, '[404,false,"ENOENT"]')
  })

  describe('a path that ends in ".."', function () {
    it('is refused under a root', function () {
      return request(server({ root: FIXTURES }, '/..'))
        .get('/')
        .expect(403)
    })

    it('is refused without a root', function () {
      return request(server({}, FIXTURES + '/..'))
        .get('/')
        .expect(403)
    })
  })

  describe('If-Match', function () {
    it('matches a tag anywhere in the list, with spaces around the commas', async function () {
      const app = server({ root: FIXTURES }, '/name.txt')
      const etag = (await request(app).get('/').expect(200)).headers.etag as string

      await request(app)
        .get('/')
        .set('If-Match', etag + ' , "other"')
        .expect(200, 'tobi')
      await request(app)
        .get('/')
        .set('If-Match', '"other", ' + etag)
        .expect(200, 'tobi')
      await request(app)
        .get('/')
        .set('If-Match', '"other",' + etag)
        .expect(200, 'tobi')
      await request(app).get('/').set('If-Match', '"other" , "more"').expect(412)
    })

    it('matches a tag with a space inside', async function () {
      const app = server({ root: FIXTURES }, '/name.txt', function (res) {
        res.setHeader('ETag', '"a b"')
      })
      await request(app).get('/').set('If-Match', '"a b"').expect(200, 'tobi')
      await request(app).get('/').set('If-Match', '"a c"').expect(412)
    })
  })

  // send remembers the last root that resolved to itself
  describe('root', function () {
    it('keeps two roots apart, whichever came last', async function () {
      const pets = path.join(FIXTURES, 'pets')
      const app = http.createServer(function (req, res) {
        const [root, file] = req.url === '/pets' ? [pets, '/index.html'] : [FIXTURES, '/name.txt']
        send(req, file, { root }).pipe(res)
      })
      const page = fs.readFileSync(path.join(pets, 'index.html'), 'utf8')

      for (const url of ['/pets', '/pets', '/', '/', '/pets', '/']) {
        const res = await request(app).get(url).expect(200)
        assert.strictEqual(res.text, url === '/pets' ? page : 'tobi')
      }
    })

    it('resolves a relative root from the working directory of each request', async function () {
      const cwd = process.cwd
      const app = server({ root: '.' }, '/name.txt')

      try {
        // process.chdir() isn't available in Vitest's worker threads
        process.cwd = () => FIXTURES
        await request(app).get('/').expect(200, 'tobi')
        process.cwd = () => path.join(FIXTURES, 'pets')
        await request(app).get('/').expect(404)
        process.cwd = () => FIXTURES
        await request(app).get('/').expect(200, 'tobi')
      } finally {
        process.cwd = cwd
      }
    })
  })

  describe('If-Unmodified-Since', function () {
    it('is ignored when empty', function () {
      return request(server({ root: FIXTURES }, '/name.txt'))
        .get('/')
        .set('If-None-Match', '"other"')
        .set('If-Unmodified-Since', '')
        .expect(200, 'tobi')
    })
  })

  it('sends the whole file for a Range whose unit only ends in "bytes"', async function () {
    const app = server({ root: FIXTURES }, '/name.txt')
    await request(app).get('/').set('Range', 'bytes=0-1').expect(206, 'to')
    await request(app).get('/').set('Range', 'x bytes=0-1').expect(200, 'tobi')
  })

  it('opens no file for a HEAD request', async function () {
    let streams = 0
    const app = http.createServer(function (req, res) {
      send(req, '/name.txt', { root: FIXTURES })
        .on('stream', function () {
          streams++
        })
        .pipe(res)
    })
    await request(app).head('/').expect('Content-Length', '4').expect(200)
    assert.strictEqual(streams, 0)
    await request(app).get('/').expect(200, 'tobi')
    assert.strictEqual(streams, 1)
  })

  it('redirects a directory to a relative URL when its path has no leading slash', function () {
    return request(server({ root: FIXTURES }, 'pets'))
      .get('/')
      .expect('Location', 'pets/')
      .expect(301)
  })

  it('tries no extension after an error other than a missing file', async function () {
    // name.html is there, but name itself can't be read
    const realStat = fs.stat
    const file = path.join(FIXTURES, 'name')
    let stubbed = 0
    fs.stat = function (p, cb) {
      if (p === file) {
        stubbed++
        return process.nextTick(cb, Object.assign(new Error('EACCES'), { code: 'EACCES' }))
      }
      return realStat.apply(fs, arguments)
    } as typeof fs.stat
    try {
      await request(server({ root: FIXTURES, extensions: ['html'] }, '/name'))
        .get('/')
        .expect(500)
    } finally {
      fs.stat = realStat
    }
    assert.strictEqual(stubbed, 1, 'the fs.stat stub was not used')
  })
})
