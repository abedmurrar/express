// The examples in docs/fork/from-express-4.md, and what its table says of the fork.
// Not from upstream. What is said there of Express 4 was measured with 4.22.3 on
// 2026-12-31; the values here are what it answered. Keep the page and this file in step.

import assert from 'node:assert'
import http from 'node:http'
import path from 'node:path'
import baseline from 'express-baseline'
import qs from 'qs'
import request from 'supertest'
import express from '..'

const LIST = Array.from({ length: 30 }, (_, i) => 'ids[]=' + i).join('&')

describe('docs/fork/from-express-4.md', function () {
  describe('Keep `req.query` as it was', function () {
    function createApp(express, keep: boolean) {
      const app = express()

      if (keep) {
        function store(req, value) {
          Object.defineProperty(req, 'query', { value, writable: true, enumerable: true, configurable: true })
          return value
        }

        const { get } = Object.getOwnPropertyDescriptor(express.request, 'query')!
        Object.defineProperty(app.request, 'query', {
          configurable: true,
          enumerable: true,
          get() {
            return store(this, get!.call(this))
          },
          set(value) {
            store(this, value)
          }
        })

        app.set('query parser', (text) => qs.parse(text, { allowPrototypes: true, arrayLimit: 1000 }))

        // Express 4 parsed the query before the first middleware, which could change req.url
        app.use((req, res, next) => {
          void req.query
          next()
        })
      } else {
        app.set('query parser', 'extended')
      }

      app.use('/assign', (req, res, next) => {
        req.query = { ...req.query, added: 1 }
        next()
      })
      app.use('/writable', (req, res) => {
        // false where an assignment throws in strict mode
        res.json(Reflect.set(req, 'query', {}))
      })
      app.use('/change', (req, res, next) => {
        req.query.page = Number(req.query.page)
        Object.assign(req.query, { more: true })
        next()
      })
      app.use('/rewrite', (req, res, next) => {
        req.url = '/other?z=9'
        next()
      })
      const inner = express.Router()
      inner.use((req, res) => res.json([req.query, req.query === req.query]))
      const other = express()
      other.use(inner)
      app.use('/app', other)
      app.use(inner)
      app.use((err, req, res, next) => {
        res.status(500).json(err.message)
      })
      return app
    }

    const answers = {
      '/assign?a=1': [{ a: '1', added: 1 }, true],
      '/change?page=3': [{ page: 3, more: true }, true],
      '/app/change?page=3': [{ page: '3' }, true],
      '/rewrite?a=1': [{ a: '1' }, true],
      '/writable': true,
      '/none': [{}, true],
      ['/list?' + LIST]: [{ ids: Array.from({ length: 30 }, (_, i) => String(i)) }, true]
    }

    for (const [name, serve] of Object.entries({
      'app.listen()': (app) => app.listen(0),
      'http.createServer(app)': (app) => http.createServer(app).listen(0),
      supertest: (app) => app
    })) {
      it('with ' + name, async function () {
        const app = serve(createApp(express, true))
        try {
          for (const [url, answer] of Object.entries(answers)) {
            assert.deepStrictEqual((await request(app).get(url)).body, answer, url)
          }
        } finally {
          if (app.close) app.close()
        }
      })
    }

    // 6.x keeps req.query for the request, and long lists stay arrays: there it is
    // needed only to assign req.query
    it('is needed on Express 5.3.0, and in part on 6.x', async function () {
      for (const copy of [baseline, express]) {
        const kept = copy === express
        const app = createApp(copy, false)
        const get = async (url) => (await request(app).get(url)).body
        assert.strictEqual(await get('/writable'), false)
        assert.deepStrictEqual(await get('/change?page=3'), [kept ? { page: 3, more: true } : { page: '3' }, kept])
        assert.deepStrictEqual(await get('/rewrite?a=1'), [{ z: '9' }, kept])
        const [{ ids }] = await get('/list?' + LIST)
        assert.strictEqual(Array.isArray(ids), kept)
        assert.strictEqual(Object.keys(ids).length, 30)
      }
    })
  })

  it('Keep `{}` for `req.body`', async function () {
    const app = express()
    app.use((req, res, next) => {
      req.body ??= {}
      next()
    })
    app.use(express.json())
    app.use(express.urlencoded({ extended: true }))
    app.use((req, res) => {
      res.json(req.body)
    })
    app.use((err, req, res, next) => {
      res.status(err.status).json([err.type, req.body])
    })

    const post = (type, body?) => request(app).post('/').set('Content-Type', type).send(body)
    assert.deepStrictEqual((await request(app).get('/')).body, {})
    assert.deepStrictEqual((await post('text/plain', 'x')).body, {})
    assert.deepStrictEqual((await post('application/json', '{"a":1}')).body, { a: 1 })
    assert.deepStrictEqual((await post('application/x-www-form-urlencoded', 'a[b]=1')).body, { a: { b: '1' } })
    assert.deepStrictEqual((await post('application/json', '{"a":')).body, ['entity.parse.failed', {}])
    assert.deepStrictEqual((await post('application/json; charset=x', '{}')).body, ['charset.unsupported', {}])
  })

  it('Routes without a handler', function () {
    for (const copy of [baseline, express]) {
      for (const method of ['get', 'post', 'all']) {
        assert.throws(() => copy.Router()[method]('/:id/link'), /^TypeError: argument handler is required$/)
      }
      assert.throws(() => copy().post('/:id/link'), /^TypeError: argument handler is required$/)
      assert.strictEqual(copy().get('/:id/link'), undefined)
    }
  })

  it('Parameters that take only digits', async function () {
    const app = express()
    assert.throws(() => app.use('/:userId([0-9]+)/badges', express.Router()), /Unexpected \(/)

    const badges = express.Router({ mergeParams: true })
    badges.get('/:badgeId', (req, res) => {
      res.json([req.params, req.originalRoute])
    })

    const isNumber = (text) => /^[0-9]+$/.test(text)

    app.use('/users/:userId/badges', (req, res, next) => {
      if (isNumber(req.params.userId)) badges(req, res, next)
      else next()
    })
    app.use(/^\/named\/(?<userId>[0-9]+)\/badges/, badges)
    app.use((req, res) => {
      res.json('next')
    })

    const get = async (url) => (await request(app).get(url)).body
    const params = { userId: '5', badgeId: '7' }
    assert.deepStrictEqual(await get('/users/5/badges/7'), [params, '/users/:userId/badges/:badgeId'])
    assert.strictEqual(await get('/users/me/badges/7'), 'next')
    assert.deepStrictEqual(await get('/named/5/badges/7'), [params, null])
    assert.strictEqual(await get('/named/me/badges/7'), 'next')
    assert.strictEqual((await request(app).get('/users/%E0/badges/7')).status, 400)
    assert.strictEqual(await get('/named/%E0/badges/7'), 'next')
  })

  it('Errors in async handlers', async function () {
    for (const copy of [baseline, express]) {
      const heard: string[] = []
      const app = copy()
      app.get('/both', async (req, res, next) => {
        next(new Error('first'))
        throw new Error('second')
      })
      app.get('/late', async (req, res) => {
        res.json('sent')
        throw new Error('late')
      })
      app.get('/nothing', async () => {
        throw undefined
      })
      app.use((err, req, res, next) => {
        heard.push(`${err.message} ${res.headersSent}`)
        if (res.headersSent) return next(err)
        // waits for something
        setImmediate(() => res.headersSent || res.status(500).json({ error: err.message }))
      })
      app.use((err, req, res, next) => {
        heard.push(`after: ${err.message} ${res.headersSent}`)
        if (!res.headersSent) res.status(500).json('the second handler')
      })

      assert.strictEqual((await request(app).get('/both')).body, 'the second handler')
      assert.strictEqual((await request(app).get('/late')).body, 'sent')
      assert.deepStrictEqual((await request(app).get('/nothing')).body, { error: 'Rejected promise' })
      assert.deepStrictEqual(heard, [
        'first false',
        'after: second false',
        'late true',
        'after: late true',
        'Rejected promise false'
      ])
    }
  })

  it('Smaller changes', async function () {
    const app = express()
    const handlers = {
      'json then status': (req, res) => res.json({ a: 1 }, 201),
      'status then json': (req, res) => res.json(201, { a: 1 }),
      'status then send': (req, res) => res.send(201, 'x'),
      'send a number': (req, res) => res.send(200),
      'status as text': (req, res) => res.status('404').end(),
      'params without a prototype': (req, res) => res.json(req.params.hasOwnProperty('id')),
      attachment: (req, res) => res.attachment('é.pdf').end(),
      script: (req, res) => res.sendFile(path.join(__dirname, 'fixtures', 'diagnostics-throwing.js'))
    }
    app.use('/old', (req, res, next) => {
      req.url = '/new?z=9'
      next()
    })
    app.get('/:id', (req, res) => handlers[req.params.id](req, res))
    app.use('/old/new', (req, res) => {
      res.json(req.originalUrl + ' ' + req.baseUrl + req.url)
    })
    app.use((err, req, res, next) => {
      res.status(500).json(err.message)
    })

    const get = (name) => request(app).get('/' + encodeURIComponent(name))
    const answer = async (name) => {
      const { status, body } = await get(name)
      return [status, body]
    }
    assert.deepStrictEqual(await answer('json then status'), [200, { a: 1 }])
    assert.deepStrictEqual(await answer('status then json'), [200, 201])
    assert.deepStrictEqual(await answer('status then send'), [200, 201])
    assert.deepStrictEqual(await answer('send a number'), [200, 200])
    assert.match((await answer('status as text'))[1], /^Invalid status code: "404"/)
    assert.match((await answer('params without a prototype'))[1], /hasOwnProperty is not a function/)
    assert.strictEqual(
      (await get('attachment')).headers['content-disposition'],
      `attachment; filename="?.pdf"; filename*=UTF-8''%C3%A9.pdf`
    )
    assert.strictEqual((await get('script')).headers['content-type'], 'text/javascript; charset=utf-8')
    assert.strictEqual((await get('old')).body, '/old /old/new/?z=9')

    const options = await request(app).options('/any')
    assert.strictEqual(options.headers.allow, 'GET, HEAD')
    assert.strictEqual(options.headers['content-type'], 'text/plain')
    assert.strictEqual(options.headers.etag, undefined)
  })
})
