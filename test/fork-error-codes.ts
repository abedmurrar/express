// Not from upstream. Every error Express creates, thrown or forwarded to
// next(), carries a stable `code` (expressjs/express#6951; the names follow
// expressjs/express#6982). Everything else stays as on Express 5.3.0: the
// message, the class, the enumerable own properties (so JSON.stringify,
// Object.keys and util.inspect print the same), `status`, `statusCode` and
// `expose`, and where the stack starts. Each case runs on the fork and on
// Express 5.3.0 (whose res.sendFile and express.static use the npm send and
// serve-static).

import assert from 'node:assert'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import util from 'node:util'
import express from '..'
import baseline from 'express-baseline'
import send from '../lib/send'
import baselineSend from 'send'
import request from 'supertest'
import tmpl from './support/tmpl'
import createError from '../lib/http-errors'

// 6.x: Express's http-errors is vendored (lib/http-errors). Express 5.3.0's
// errors come from the npm package, the copy it loads.
const baselineHttpErrors = require(
  require.resolve('http-errors', { paths: [path.dirname(require.resolve('express-baseline'))] })
)

const FIXTURES = path.join(__dirname, 'fixtures')
const SEND_FIXTURES = path.join(__dirname, 'send', 'fixtures')
const FILE = path.join(FIXTURES, 'name.txt')

// The error `fn` throws.
function thrown(fn) {
  try {
    fn()
  } catch (err) {
    return Promise.resolve(err)
  }
  return Promise.reject(new Error('nothing was thrown'))
}

// Requests `url` from an app made with `lib` and `setup`, and resolves with
// the error that reached the app's error handler (or that `setup` passes to
// `done`).
function caught(lib, setup, url?, headers?) {
  return new Promise<any>(function (resolve, reject) {
    const app = lib()
    setup(app, resolve)
    app.use(function (err, req, res, next) {
      resolve(err)
      res.end()
    })
    const test = request(app).get(url || '/')
    Object.keys(headers || {}).forEach(function (name) {
      test.set(name, headers[name])
    })
    test.end(function (err) {
      if (err) reject(err)
    })
  })
}

// Runs `handler` as the only route of an app made with `lib`.
function handled(lib, handler, url?, headers?) {
  return caught(
    lib,
    function (app) {
      app.get('*splat', handler)
    },
    url,
    headers
  )
}

// Pipes a send stream for `url` (after `before(res)`, if given) and resolves
// with the error it emits.
function emitted(sendFn, url, options, before?) {
  return new Promise<any>(function (resolve, reject) {
    const server = http.createServer(function (req, res) {
      if (before) before(res)
      sendFn(req, url, options)
        .on('error', function (err) {
          resolve(err)
          res.end()
        })
        .pipe(res)
    })
    request(server)
      .get('/')
      .end(function (err) {
        if (err) reject(err)
      })
  })
}

// The function name of each stack frame: the name it was called by when V8
// gives one ("[as handle]"), else its own name without the receiver. The fork
// renamed some functions and receivers (VENDORED.md, and its TypeScript
// sources assign methods through `proto`), which this leaves out.
function frames(err) {
  return err.stack
    .split('\n')
    .slice(1)
    .map(function (line) {
      line = line.trim().replace(/ \(.*\)$/, '')
      const alias = /\[as ([^\]]+)\]$/.exec(line)
      const name = alias ? alias[1] : line.split(' ').pop()
      // an anonymous function's frame is only its position
      if (/:\d+:\d+$/.test(name)) return '<anonymous>'
      return name.slice(name.lastIndexOf('.') + 1)
    })
}

// Each code, what raises it, and how to get the error from an Express:
// get(lib, sendFn) resolves with the error.
const CASES: [
  string,
  string,
  (lib, sendFn?) => Promise<any>,
  {
    forkOnly?: boolean
    addedFrame?: string
    addedFrameAt?: number
    frames?: string[]
    added?: Record<string, unknown>
  }?
][] = [
  // application
  ['EXPRESS_ERR_MIDDLEWARE_REQUIRED', 'app.use() without a function', (lib) => thrown(() => lib().use('/'))],
  [
    'EXPRESS_ERR_ENGINE_CALLBACK_REQUIRED',
    'app.engine() without a callback',
    (lib) => thrown(() => lib().engine('html'))
  ],
  [
    'EXPRESS_ERR_INVALID_ETAG_OPTION',
    'app.set("etag") with an unknown value',
    (lib) => thrown(() => lib().set('etag', 'bogus'))
  ],
  [
    'EXPRESS_ERR_INVALID_QUERY_PARSER_OPTION',
    'app.set("query parser") with an unknown value',
    (lib) => thrown(() => lib().set('query parser', 'bogus'))
  ],
  [
    'EXPRESS_ERR_TRUST_PROXY_HOP_COUNT',
    'app.set("trust proxy") with a hop count',
    (lib) => thrown(() => lib().set('trust proxy', 1)),
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_CONFLICTING_ROUTING_SETTING',
    'app.use() mounting a sub-app under a second parent whose routing settings differ (6.x)',
    (lib) => {
      const strict = lib()
      const sub = lib()
      strict.enable('strict routing')
      strict.use('/sub', sub)
      return thrown(() => lib().use('/sub', sub))
    },
    { forkOnly: true }
  ],
  // views
  [
    'EXPRESS_ERR_NO_DEFAULT_ENGINE',
    'res.render() with no extension and no "view engine"',
    (lib) => handled(lib, (req, res) => res.render('user'))
  ],
  [
    'EXPRESS_ERR_VIEW_ENGINE_NOT_FOUND',
    'res.render() with an extension whose module has no __express',
    (lib) => handled(lib, (req, res) => res.render(path.join(FIXTURES, 'broken.send'))),
    // already on master: the "view engines" lookup moved the require into
    // loadEngine(), called from the View constructor
    { addedFrame: 'loadEngine' }
  ],
  [
    'EXPRESS_ERR_VIEW_NOT_FOUND',
    'res.render() of a view that is not there',
    (lib) =>
      caught(lib, function (app) {
        app.set('views', FIXTURES)
        app.engine('tmpl', tmpl)
        app.set('view engine', 'tmpl')
        app.get('/', (req, res) => res.render('missing'))
      }),
    // 6.x: the view is looked up after app.render returns, so the error is
    // made in the lookup's fs callbacks, where 5.3.0's frames were app.render
    // and res.render (MIGRATING-6.md, "Views are looked up asynchronously")
    { frames: ['onFound', 'next'] }
  ],
  // request
  ['EXPRESS_ERR_HEADER_NAME_REQUIRED', 'req.get() without a name', (lib) => handled(lib, (req) => req.get())],
  ['EXPRESS_ERR_HEADER_NAME_NOT_STRING', 'req.get() with a number', (lib) => handled(lib, (req) => req.get(42))],
  // 6.x: 5.3.0 drops the parts after the first 1,000
  [
    'EXPRESS_ERR_QUERY_TOO_MANY_PARAMETERS',
    'req.query with more than 1000 parameters',
    (lib) => handled(lib, (req) => req.query, '/?' + '&'.repeat(1000)),
    { forkOnly: true }
  ],
  // response
  [
    'EXPRESS_ERR_INVALID_STATUS_CODE',
    'res.status() with a non-integer',
    (lib) => handled(lib, (req, res) => res.status(200.5))
  ],
  [
    'EXPRESS_ERR_STATUS_CODE_OUT_OF_RANGE',
    'res.status() below 100',
    (lib) => handled(lib, (req, res) => res.status(99))
  ],
  [
    'EXPRESS_ERR_SENDFILE_PATH_REQUIRED',
    'res.sendFile() without a path',
    (lib) => handled(lib, (req, res) => res.sendFile())
  ],
  [
    'EXPRESS_ERR_SENDFILE_PATH_NOT_STRING',
    'res.sendFile() with a number',
    (lib) => handled(lib, (req, res) => res.sendFile(42))
  ],
  [
    'EXPRESS_ERR_SENDFILE_PATH_NOT_ABSOLUTE',
    'res.sendFile() with a relative path and no root',
    (lib) => handled(lib, (req, res) => res.sendFile('name.txt'))
  ],
  // 6.x: res.redirect throws where 5.3.0 printed a deprecation
  [
    'EXPRESS_ERR_REDIRECT_URL_REQUIRED',
    'res.redirect() without a url',
    (lib) => handled(lib, (req, res) => res.redirect()),
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_REDIRECT_URL_NOT_STRING',
    'res.redirect() with a number',
    (lib) => handled(lib, (req, res) => res.redirect(42)),
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_REDIRECT_STATUS_NOT_NUMBER',
    'res.redirect() with a string status',
    (lib) => handled(lib, (req, res) => res.redirect('302', '/next')),
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_CONTENT_TYPE_ARRAY',
    'res.set("Content-Type") with an array',
    (lib) => handled(lib, (req, res) => res.set('Content-Type', ['text/plain']))
  ],
  [
    'EXPRESS_ERR_COOKIE_SECRET_REQUIRED',
    'res.cookie() signed without a secret',
    (lib) => handled(lib, (req, res) => res.cookie('name', 'tobi', { signed: true }))
  ],
  [
    'EXPRESS_ERR_NOT_ACCEPTABLE',
    'res.format() with no type the client accepts',
    (lib) =>
      handled(lib, (req, res) => res.format({ 'text/html': () => res.end() }), '/', { Accept: 'application/json' })
  ],
  // router
  ['EXPRESS_ERR_PARAM_NAME_REQUIRED', 'router.param() without a name', (lib) => thrown(() => lib.Router().param())],
  [
    'EXPRESS_ERR_PARAM_NAME_NOT_STRING',
    'router.param() with a number',
    (lib) => thrown(() => lib.Router().param(42, () => {}))
  ],
  [
    'EXPRESS_ERR_PARAM_CALLBACK_REQUIRED',
    'router.param() without a callback',
    (lib) => thrown(() => lib.Router().param('id'))
  ],
  [
    'EXPRESS_ERR_PARAM_CALLBACK_NOT_FUNCTION',
    'router.param() with a callback that is not a function',
    (lib) => thrown(() => lib.Router().param('id', 42))
  ],
  [
    'EXPRESS_ERR_ROUTER_CALLBACK_REQUIRED',
    'router.handle() without a callback',
    (lib) => thrown(() => lib.Router().handle({}, {}))
  ],
  ['EXPRESS_ERR_HANDLER_REQUIRED', 'router.use() without a handler', (lib) => thrown(() => lib.Router().use('/'))],
  [
    'EXPRESS_ERR_HANDLER_REQUIRED',
    'route.all() without a handler',
    (lib) => thrown(() => lib().all('/')),
    // 6.x: app.all() adds the methods without a helper (acl, ...) through
    // route.method() (MIGRATING-6.md)
    { addedFrame: 'method', addedFrameAt: 1 }
  ],
  ['EXPRESS_ERR_HANDLER_REQUIRED', 'route.METHOD() without a handler', (lib) => thrown(() => lib().post('/'))],
  // app.all() calls each method's function, so these call the route's all() itself
  [
    'EXPRESS_ERR_HANDLER_REQUIRED',
    "a route's own all() without a handler",
    (lib) => thrown(() => lib.Router().route('/').all())
  ],
  [
    'EXPRESS_ERR_HANDLER_NOT_FUNCTION',
    "a route's own all() with a handler that is not a function",
    (lib) => thrown(() => lib.Router().route('/').all(42))
  ],
  [
    'EXPRESS_ERR_HANDLER_NOT_FUNCTION',
    'router.use() with a handler that is not a function',
    (lib) => thrown(() => lib.Router().use('/', 42))
  ],
  [
    'EXPRESS_ERR_HANDLER_NOT_FUNCTION',
    'route.all() with a handler that is not a function',
    (lib) => thrown(() => lib().all('/', 42)),
    { addedFrame: 'method', addedFrameAt: 1 }
  ],
  [
    'EXPRESS_ERR_HANDLER_NOT_FUNCTION',
    'route.METHOD() with a handler that is not a function',
    (lib) => thrown(() => lib().post('/', 42))
  ],
  [
    'EXPRESS_ERR_UNKNOWN_METHOD',
    'route.method(), router.method() or app.method() with a method Node does not support (6.x)',
    (lib) =>
      thrown(() =>
        lib
          .Router()
          .route('/')
          .method('GTE', () => {})
      ),
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_ROUTER_MOUNTS_ITSELF',
    'router.use() mounting the router on itself at "/" (fork only: 5.3.0 accepts it and loops)',
    (lib) => {
      const router = lib.Router()
      return thrown(() => router.use(router))
    },
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_ERROR_HANDLER_IS_ROUTER',
    'router.error() given a router (fork only: 5.3.0 has no error())',
    (lib) => thrown(() => lib.Router().error(lib.Router())),
    { forkOnly: true }
  ],
  [
    'EXPRESS_ERR_PARAM_DECODE_FAILED',
    'a route parameter that is not valid percent-encoding',
    (lib) => caught(lib, (app) => app.get('/users/:id', (req, res) => res.end()), '/users/%E0'),
    // router 2.3.0 (pillarjs/router#171); the baseline has 2.2.0
    { added: { statusCode: 400 } }
  ],
  [
    'EXPRESS_ERR_REJECTED_PROMISE',
    'a handler whose promise rejects without a reason',
    (lib) => handled(lib, () => Promise.reject())
  ],
  [
    'EXPRESS_ERR_REJECTED_PROMISE',
    'an error handler whose promise rejects without a reason',
    (lib) =>
      caught(lib, function (app) {
        app.get(
          '/',
          (req, res, next) => next(new Error('boom')),
          (err, req, res, next) => Promise.reject()
        )
      })
  ],
  [
    'EXPRESS_ERR_REJECTED_PROMISE',
    'a param callback whose promise rejects without a reason',
    (lib) =>
      caught(
        lib,
        function (app) {
          app.param('id', () => Promise.reject())
          app.get('/:id', (req, res) => res.end())
        },
        '/1'
      )
  ],
  // send (res.sendFile, res.download, express.static)
  [
    'EXPRESS_ERR_INVALID_DOTFILES_OPTION',
    'res.sendFile() with an unknown dotfiles option',
    (lib) => handled(lib, (req, res) => res.sendFile(FILE, { dotfiles: 'maybe' }))
  ],
  [
    'EXPRESS_ERR_INVALID_EXTENSIONS_OPTION',
    'res.sendFile() with an extensions option that is not strings',
    (lib) => handled(lib, (req, res) => res.sendFile(FILE, { extensions: [42] }))
  ],
  [
    'EXPRESS_ERR_INVALID_INDEX_OPTION',
    'res.sendFile() with an index option that is not strings',
    (lib) => handled(lib, (req, res) => res.sendFile(FILE, { index: [42] }))
  ],
  [
    'EXPRESS_ERR_SEND_HEADERS_SENT',
    'send piped to a response whose headers were sent (res.sendFile() after a response)',
    // send directly: through res.sendFile(), a finished response can also
    // report ECONNABORTED first, depending on timing
    (lib, sendFn) =>
      emitted(sendFn, '/name.txt', { root: SEND_FIXTURES }, function (res) {
        res.writeHead(200)
      })
  ],
  [
    'EXPRESS_ERR_SEND_INVALID_PATH',
    'express.static() for a path that is not valid percent-encoding',
    (lib) => caught(lib, (app) => app.use(lib.static(FIXTURES, { fallthrough: false })), '/%E0')
  ],
  [
    'EXPRESS_ERR_SEND_INVALID_PATH',
    'express.static() for a path with a null byte',
    (lib) => caught(lib, (app) => app.use(lib.static(FIXTURES, { fallthrough: false })), '/name%00.txt')
  ],
  [
    'EXPRESS_ERR_SEND_MALICIOUS_PATH',
    'res.sendFile() with ".." above its root',
    (lib) => handled(lib, (req, res) => res.sendFile('../name.txt', { root: FIXTURES }))
  ],
  [
    'EXPRESS_ERR_SEND_MALICIOUS_PATH',
    'res.sendFile() with ".." and no root',
    (lib) => handled(lib, (req, res) => res.sendFile(FIXTURES + '/users/../name.txt'))
  ],
  [
    'EXPRESS_ERR_SEND_DOTFILE_DENIED',
    'res.sendFile() of a dotfile with dotfiles "deny"',
    (lib) => handled(lib, (req, res) => res.sendFile(path.join(FIXTURES, '.name'), { dotfiles: 'deny' }))
  ],
  [
    'EXPRESS_ERR_SEND_DOTFILE_IGNORED',
    'res.sendFile() of a dotfile with dotfiles "ignore" (the default)',
    (lib) => handled(lib, (req, res) => res.sendFile(path.join(FIXTURES, '.name')))
  ],
  [
    'EXPRESS_ERR_SEND_IS_DIRECTORY',
    'express.static() for a directory, with redirect off',
    (lib) => caught(lib, (app) => app.use(lib.static(FIXTURES, { fallthrough: false, redirect: false })), '/users')
  ],
  [
    'EXPRESS_ERR_SEND_IS_DIRECTORY',
    'express.static() for a directory with a trailing slash and no index',
    (lib) => caught(lib, (app) => app.use(lib.static(FIXTURES, { fallthrough: false, index: false })), '/users/')
  ],
  [
    'EXPRESS_ERR_SEND_IS_DIRECTORY',
    'send for a directory with a trailing slash, with no "directory" listener',
    (lib, sendFn) => emitted(sendFn, '/pets/', { root: SEND_FIXTURES, index: false })
  ],
  [
    'EXPRESS_ERR_SEND_NOT_FOUND',
    'res.sendFile() where every extension tried is a directory',
    (lib) => handled(lib, (req, res) => res.sendFile(path.join(SEND_FIXTURES, 'name'), { extensions: ['dir'] }))
  ],
  [
    'EXPRESS_ERR_SEND_NOT_FOUND',
    'res.sendFile() of a directory whose index is a directory',
    (lib) => handled(lib, (req, res) => res.sendFile(SEND_FIXTURES + '/', { index: ['name.dir'] }))
  ],
  [
    'EXPRESS_ERR_SEND_NOT_FOUND',
    'send for a file path with a trailing separator that stats as a file',
    (lib, sendFn) => {
      // Linux and macOS answer ENOTDIR for "file/"; Windows stats the file.
      const file = path.join(SEND_FIXTURES, 'name.txt')
      const realStat = fs.stat
      fs.stat = function (p, cb) {
        return p === file + path.sep ? realStat.call(fs, file, cb) : realStat.apply(fs, arguments)
      } as typeof fs.stat
      return emitted(sendFn, '/name.txt/', { root: SEND_FIXTURES, index: false }).finally(function () {
        fs.stat = realStat
      })
    }
  ],
  [
    'EXPRESS_ERR_SEND_PRECONDITION_FAILED',
    'res.sendFile() with an If-Match that does not match',
    (lib) => handled(lib, (req, res) => res.sendFile(FILE), '/', { 'If-Match': '"nope"' })
  ],
  [
    'EXPRESS_ERR_SEND_RANGE_NOT_SATISFIABLE',
    'res.sendFile() with a Range past the end',
    (lib) => handled(lib, (req, res) => res.sendFile(FILE), '/', { Range: 'bytes=9999-' })
  ],
  // serve-static
  ['EXPRESS_ERR_STATIC_ROOT_REQUIRED', 'express.static() without a root', (lib) => thrown(() => lib.static())],
  ['EXPRESS_ERR_STATIC_ROOT_NOT_STRING', 'express.static() with a number', (lib) => thrown(() => lib.static(42))],
  [
    'EXPRESS_ERR_STATIC_SET_HEADERS_NOT_FUNCTION',
    'express.static() with a setHeaders that is not a function',
    (lib) => thrown(() => lib.static(FIXTURES, { setHeaders: 42 }))
  ]
]

// Every code, in the order the docs list them.
const CODES = CASES.map((c) => c[0]).filter((code, i, all) => all.indexOf(code) === i)
// and the one that Express 5.3.0 has no error for (test/send/fork-changed-file.ts)
CODES.splice(CODES.indexOf('EXPRESS_ERR_SEND_IS_DIRECTORY'), 0, 'EXPRESS_ERR_SEND_FILE_CHANGED')

// The own properties an app could see, other than `stack` and `code`.
function visible(err) {
  const out = {}
  Object.getOwnPropertyNames(err).forEach(function (name) {
    if (name === 'stack' || name === 'code' || name === 'view') return
    const desc = Object.getOwnPropertyDescriptor(err, name)
    out[name] = [desc.enumerable, desc.writable, desc.value]
  })
  return out
}

describe('error codes (fork)', function () {
  CASES.forEach(function (c) {
    const code = c[0]
    const when = c[1]
    const get = c[2]
    const forkOnly = c[3] && c[3].forkOnly
    const addedFrame = c[3] && c[3].addedFrame
    const addedFrameAt = (c[3] && c[3].addedFrameAt) || 0
    const ownFrames = c[3] && c[3].frames
    const added = (c[3] && c[3].added) || {}

    describe(code + ': ' + when, function () {
      it('has the code, as an own property that is writable and configurable but not enumerable', function () {
        return get(express, send).then(function (err) {
          assert.ok(err instanceof Error)
          assert.strictEqual(err.code, code)
          assert.deepStrictEqual(Object.getOwnPropertyDescriptor(err, 'code'), {
            value: code,
            writable: true,
            enumerable: false,
            configurable: true
          })
          assert.ok(!/withCode/.test(err.stack), 'a frame for withCode: ' + err.stack)
        })
      })

      if (forkOnly) return

      it('keeps the message, class, properties, serialisation and first frames of Express 5.3.0', function () {
        return Promise.all([get(express, send), get(baseline, baselineSend)]).then(function (errs) {
          const ours = errs[0]
          const theirs = errs[1]
          assert.ok(!('code' in theirs), '5.3.0 has a code')
          Object.keys(added).forEach(function (name) {
            assert.ok(!(name in theirs), '5.3.0 has ' + name)
            assert.strictEqual(ours[name], added[name])
            delete ours[name]
          })
          assert.strictEqual(ours.message, theirs.message)
          if (theirs instanceof baselineHttpErrors.HttpError) {
            // 6.x: the copy's class of the same name, which npm's
            // isHttpError() still recognises; instanceof npm's classes is
            // false (MIGRATING-6.md)
            assert.strictEqual(ours.constructor.name, theirs.constructor.name)
            assert.ok(ours instanceof createError.HttpError)
            assert.ok(ours instanceof createError[ours.status])
            assert.ok(!(ours instanceof baselineHttpErrors.HttpError))
            assert.strictEqual(baselineHttpErrors.isHttpError(ours), true)
          } else {
            assert.strictEqual(ours.constructor, theirs.constructor)
            assert.strictEqual(Object.getPrototypeOf(ours), Object.getPrototypeOf(theirs))
          }
          assert.strictEqual(ours.name, theirs.name)
          assert.deepStrictEqual(Object.keys(ours), Object.keys(theirs))
          assert.deepStrictEqual(visible(ours), visible(theirs))
          if (!ours.view) {
            assert.strictEqual(JSON.stringify(ours), JSON.stringify(theirs))
            assert.strictEqual(
              util.inspect(ours).replace(ours.stack, ''),
              util.inspect(theirs).replace(theirs.stack, '')
            )
          }
          const ourFrames = frames(ours)
          if (addedFrame) assert.strictEqual(ourFrames.splice(addedFrameAt, 1)[0], addedFrame)
          assert.deepStrictEqual(ourFrames.slice(0, 2), ownFrames || frames(theirs).slice(0, 2))
        })
      })
    })
  })

  it('lets an app assign and delete the code, as on any error', function () {
    return thrown(() => express().use('/')).then(function (err) {
      err.code = 'MINE'
      assert.strictEqual(err.code, 'MINE')
      assert.ok(delete err.code)
      assert.ok(!('code' in err))
    })
  })

  describe('errors that already have a code keep it', function () {
    it('ENOENT from res.sendFile() of a missing file', function () {
      const missing = (lib) => handled(lib, (req, res) => res.sendFile(path.join(FIXTURES, 'missing.txt')))
      return Promise.all([missing(express), missing(baseline)]).then(function (errs) {
        assert.strictEqual(errs[0].code, 'ENOENT')
        assert.deepStrictEqual(
          Object.getOwnPropertyDescriptor(errs[0], 'code'),
          Object.getOwnPropertyDescriptor(errs[1], 'code')
        )
        assert.deepStrictEqual(Object.keys(errs[0]), Object.keys(errs[1]))
      })
    })

    it('EISDIR from res.sendFile() of a directory', function () {
      // without a callback, res.sendFile() calls next() with no error for EISDIR
      const dir = (lib) =>
        caught(lib, function (app, done) {
          app.get('/', (req, res) => res.sendFile(path.join(FIXTURES, 'users'), done))
        })
      return Promise.all([dir(express), dir(baseline)]).then(function (errs) {
        assert.strictEqual(errs[0].code, 'EISDIR')
        assert.deepStrictEqual(
          Object.getOwnPropertyDescriptor(errs[0], 'code'),
          Object.getOwnPropertyDescriptor(errs[1], 'code')
        )
      })
    })

    it("ERR_HTTP_HEADERS_SENT from Node's response", function () {
      const twice = (lib) =>
        caught(lib, function (app, done) {
          app.get('/', function (req, res) {
            res.send('first')
            try {
              res.set('X-Late', 'yes')
            } catch (err) {
              done(err)
            }
          })
        })
      return Promise.all([twice(express), twice(baseline)]).then(function (errs) {
        assert.strictEqual(errs[0].code, 'ERR_HTTP_HEADERS_SENT')
        assert.deepStrictEqual(
          Object.getOwnPropertyDescriptor(errs[0], 'code'),
          Object.getOwnPropertyDescriptor(errs[1], 'code')
        )
      })
    })
  })

  it("send's error() still emits an error without a code when it is given none", function () {
    const bare = (sendFn) =>
      new Promise<any>(function (resolve) {
        const stream = sendFn({ headers: {}, url: '/' }, '/name.txt', { root: SEND_FIXTURES })
        stream.on('error', resolve)
        stream.error(404)
      })
    return Promise.all([bare(send), bare(baselineSend)]).then(function (errs) {
      assert.ok(!('code' in errs[0]))
      assert.strictEqual(errs[0].message, errs[1].message)
      assert.strictEqual(errs[0].status, 404)
    })
  })

  describe('the list of codes', function () {
    it('is the list in docs/api/errors.md, in order', function () {
      const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'api', 'errors.md'), 'utf8')
      const listed = doc.match(/^\| `EXPRESS_ERR_[A-Z_]+`/gm).map((row) => row.slice(3, -1))
      assert.deepStrictEqual(listed, CODES)
    })

    it('is the ErrorCode type in typings/index.d.ts', function () {
      const types = fs.readFileSync(path.join(__dirname, '..', 'typings', 'index.d.ts'), 'utf8')
      let union = types.slice(types.indexOf('type ErrorCode ='))
      union = union.slice(0, union.indexOf('\n\n'))
      assert.deepStrictEqual(union.match(/EXPRESS_ERR_[A-Z_]+/g).sort(), CODES.slice().sort())
    })

    it('is every code the source gives an error', function () {
      const found = new Set()
      fs.readdirSync(path.join(__dirname, '..', 'src'), { recursive: true }).forEach(function (file) {
        if (!/\.ts$/.test(file)) return
        const text = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8')
        ;(text.match(/'EXPRESS_ERR_[A-Z_]+'/g) || []).forEach((code) => found.add(code.slice(1, -1)))
      })
      assert.deepStrictEqual([...found].sort(), CODES.slice().sort())
    })
  })
})
