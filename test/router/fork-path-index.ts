// Not in router 2.2.0: the router's index of literal paths
// (src/router/lib/path-index.ts) skips the layers a request path can't match.
// It must never skip one that would match: that would skip a handler such as
// an auth check. Each property builds the same router twice, once as it is
// and once with every layer's `match` wrapped (a layer with its own `match`
// is never indexed, so that router tries every layer), sends both the same
// requests, and expects the same handlers to run with the same req.url,
// req.baseUrl and req.params. It also counts RegExp#exec calls, so a run
// where the index skipped nothing is seen: across the runs the index has to
// have skipped layers.

import assert from 'node:assert'
import fc from 'fast-check'
import Router from '../../lib/router'
import Layer from '../../lib/router/lib/layer'
import { configureRouter } from '../../lib/router/lib/configure'
import { check, timeout } from '../property/support'

const { PROPERTY_RUNS } = process.env
const RUNS = PROPERTY_RUNS ? Number(PROPERTY_RUNS) : 300

/**
 * Run `router` on a request: the handlers that ran, how it finished, and how
 * many RegExp#exec calls it made (the router finishes with setImmediate once
 * a handler has run, and a mounted router resumes its parent that way).
 */
function run(router, url, method?) {
  return new Promise<any>(function (resolve) {
    const trace = []
    let execs = 0
    const exec = RegExp.prototype.exec
    RegExp.prototype.exec = function () {
      // path-to-regexp's, not the ones that read a path to index it
      if (this.source.startsWith('^(?:')) execs++
      return exec.apply(this, arguments)
    }
    router({ method: method || 'GET', url, headers: {}, trace }, {}, function (err) {
      RegExp.prototype.exec = exec
      resolve({ trace, finished: err ? 'error ' + (err.status || err.message) : 'done', execs })
    })
  })
}

function record(name) {
  return function (req, res, next) {
    req.trace.push(name + ' ' + req.baseUrl + ' ' + req.url + ' ' + JSON.stringify(req.params))
    next()
  }
}

/**
 * A router where `execs` counts the layers tried, for paths with text outside
 * ASCII: the router leaves those to the regular expression, where it compares
 * other text. (Without regard to case, the index leaves such text out.)
 */
function countedRouter() {
  return new Router({ caseSensitive: true })
}

/** Every layer tries its match: an own `match` isn't indexed. */
function unindexed(router) {
  const match = Layer.prototype.match
  router.stack.forEach(function (layer) {
    layer.match = function (path) {
      return match.call(this, path)
    }
    if (layer.handle && Array.isArray(layer.handle.stack)) unindexed(layer.handle)
  })
  return router
}

// path text: ASCII letters in both cases, characters that are literal in
// path-to-regexp 8.4.2 (and 9), and characters whose case folding differs between
// toLowerCase() and a RegExp's i flag (KELVIN SIGN, LATIN SMALL LETTER LONG
// S, LATIN CAPITAL LETTER I WITH DOT ABOVE, ß, and σ and μ, which the flag
// matches to ς and µ, MICRO SIGN)
const letter = fc.oneof(
  { weight: 12, arbitrary: fc.constantFrom('a', 'b', 'k', 's', 'i', 'A', 'B', 'K', 'S', 'I', '0', '.', '-', '~') },
  { weight: 1, arbitrary: fc.constantFrom('%', 'é', '\u212A', '\u017F', '\u0130', 'ß', 'σ', 'μ') }
)
const literal = fc.array(letter, { minLength: 1, maxLength: 3 }).map((cs) => cs.join(''))

/** A path: literal segments, sometimes with path syntax, sometimes a trailing slash. */
const path = fc
  .record({
    segments: fc.array(
      fc.oneof(
        { weight: 20, arbitrary: literal },
        { weight: 1, arbitrary: fc.constant(':p') },
        { weight: 1, arbitrary: literal.map((t) => t + '{-:q}') },
        { weight: 1, arbitrary: literal.map((t) => t + '\\:x') },
        // an optional group with no parameter: a brace is the only syntax in it
        { weight: 1, arbitrary: literal.map((t) => t + '{/o}') }
      ),
      { minLength: 1, maxLength: 3 }
    ),
    wildcard: fc.boolean(),
    slash: fc.boolean()
  })
  .map(function (o) {
    let n = 0
    // unique parameter names
    let p = '/' + o.segments.map((s) => s.replace(/:p|:q/g, (m) => m + n++)).join('/')
    if (o.wildcard && o.segments.length < 3) p += '/*w'
    else if (o.slash) p += '/'
    return p
  })

/** What a layer is: mostly literal paths, sometimes what ends a group. */
const layerSpec = fc.oneof(
  { weight: 30, arbitrary: fc.record({ kind: fc.constantFrom('use', 'route'), path }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('use'), path: fc.constant(undefined) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('route'), path: fc.constant('/') }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('route'), path: fc.constant(/^\/re\/(\w+)/i) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('route'), path: fc.tuple(path, path) }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('mount'),
      path,
      routes: fc.array(path, { minLength: 8, maxLength: 12 }),
      strict: fc.boolean()
    })
  }
)

const routerSpec = fc.record({
  caseSensitive: fc.boolean(),
  strict: fc.boolean(),
  layers: fc.array(layerSpec, { minLength: 10, maxLength: 30 })
})

function build(spec) {
  const router = new Router({ caseSensitive: spec.caseSensitive, strict: spec.strict })
  spec.layers.forEach(function (layer, i) {
    if (layer.kind === 'use') {
      if (layer.path === undefined) router.use(record('use' + i))
      else router.use(layer.path, record('use' + i))
    } else if (layer.kind === 'route') {
      router.route(layer.path).all(record('route' + i))
    } else {
      const inner = new Router({ caseSensitive: spec.caseSensitive, strict: layer.strict })
      layer.routes.forEach(function (p, j) {
        inner.route(p).all(record('inner' + i + '.' + j))
      })
      router.use(layer.path, inner)
    }
  })
  return router
}

/** The literal text a path asks for, with its syntax filled in. */
function concrete(p) {
  return p
    .replace(/\{-:q\d+\}/g, '-v')
    .replace(/\\:x/g, ':x')
    .replace(/\{\/o\}/g, '/o')
    .replace(/:p\d+/g, 'v')
    .replace(/\*w/, 'w/x')
}

const mutation = fc.constantFrom(
  'none',
  'upper',
  'lower',
  'flip',
  'slash',
  'slashes',
  'more',
  'cut',
  'kelvin',
  'longs',
  'dotted',
  'encode',
  'query',
  'semicolon',
  'sigma',
  'micro'
)

function mutate(p, how, at) {
  const i = p.length > 1 ? 1 + (at % (p.length - 1)) : 0
  switch (how) {
    case 'upper':
      return p.toUpperCase()
    case 'lower':
      return p.toLowerCase()
    case 'flip':
      return p.replace(/[a-zA-Z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))
    case 'slash':
      return p + '/'
    case 'slashes':
      return p.replace('/', '//') + '//'
    case 'more':
      return p + '/more/x'
    case 'cut':
      return p.slice(0, i) || '/'
    case 'kelvin':
      return p.replace(/k/gi, 'K')
    case 'longs':
      return p.replace(/s/gi, 'ſ')
    case 'dotted':
      return p.replace(/i/gi, 'İ')
    case 'encode':
      return p[i] === '/' ? p : p.slice(0, i) + '%' + p.charCodeAt(i).toString(16).padStart(2, '0') + p.slice(i + 1)
    case 'query':
      return p + '?a=/b'
    case 'semicolon':
      return p + ';x'
    case 'sigma':
      return p.replace(/σ/g, 'ς')
    case 'micro':
      return p.replace(/μ/g, 'µ')
    default:
      return p
  }
}

function pathsOf(spec) {
  const paths = []
  spec.layers.forEach(function (layer) {
    if (typeof layer.path === 'string') paths.push(concrete(layer.path))
    if (Array.isArray(layer.path)) layer.path.forEach((p) => paths.push(concrete(p)))
    if (layer.kind === 'mount') layer.routes.forEach((r) => paths.push(concrete(layer.path) + concrete(r)))
  })
  return paths
}

const scenario = routerSpec.chain(function (spec) {
  const paths = pathsOf(spec)
  const request = fc.oneof(
    { weight: 6, arbitrary: fc.tuple(fc.constantFrom(...paths), mutation, fc.nat()) },
    { weight: 1, arbitrary: fc.tuple(path.map(concrete), mutation, fc.nat()) }
  )
  return fc.tuple(fc.constant(spec), fc.array(request, { minLength: 1, maxLength: 8 }))
})

describe('router path index (fork)', function () {
  describe('runs the same handlers as trying every layer', function () {
    this.timeout(timeout(RUNS, 40))

    it('for random routers and the paths derived from them', async function () {
      let requests = 0
      let skipped = 0

      await check(
        fc.asyncProperty(scenario, async function ([spec, reqs]) {
          const indexed = build(spec)
          const reference = unindexed(build(spec))
          for (const [p, how, at] of reqs) {
            const url = mutate(p, how, at)
            const ours = await run(indexed, url)
            const theirs = await run(reference, url)
            assert.deepStrictEqual(
              { trace: ours.trace, finished: ours.finished },
              { trace: theirs.trace, finished: theirs.finished },
              url
            )
            assert.ok(ours.execs <= theirs.execs, url + ': the index tried more layers')
            requests++
            if (ours.execs < theirs.execs) skipped++
          }
        })
      )

      // not vacuous: the index was in use for a good share of the requests
      assert.ok(skipped > requests / 5, 'the index skipped layers for ' + skipped + ' of ' + requests + ' requests')
    })
  })

  // Every kind of part a path can have, from so few texts that many paths share
  // them, and requests made of the same texts. That puts most layers in the same
  // branches of the index, next to parameters, wildcards and optional groups.
  describe('runs the same handlers as trying every layer, for paths that share their parts', function () {
    this.timeout(timeout(RUNS, 60))

    const text = fc.constantFrom('a', 'b', 'A', 'é', 'σ', 'k', '', 'a.b')
    const part = fc.oneof(
      { weight: 6, arbitrary: text },
      { weight: 4, arbitrary: fc.constant(':p') },
      {
        weight: 3,
        arbitrary: fc.constantFrom(
          'v:p',
          ':p.b',
          ':p-:p',
          '*p',
          'a*p',
          ':p*p',
          'a{:p}',
          'a{/b}',
          '{:p}',
          'a{/:p}',
          'a{/b{/:p}}',
          'a{b}{/:p}',
          '{a/}b',
          'a{:p/}',
          '{a}{b}{/a}{/b}{/k}',
          'a{/"b"}',
          'a\\{b\\}',
          'a{\\}}',
          ':"p}"',
          ':"p/q"',
          ':"p"',
          'a\\/b',
          '\\:p',
          '\\*',
          'a"b'
        )
      }
    )
    const start = fc.oneof(
      { weight: 9, arbitrary: fc.constant('/') },
      { weight: 1, arbitrary: fc.constantFrom('{/:p}/', '{/a}/', '{/a}{/b}/') }
    )
    const sharedPath = fc
      .tuple(start, fc.array(part, { minLength: 1, maxLength: 4 }))
      .map(function ([start, parts]) {
        let n = 0
        return (start + parts.join('/')).replace(/([:*]"?)p/g, (all, start) => start + 'p' + n++)
      })
      // path-to-regexp refuses some, such as a parameter right after a wildcard
      .filter(function (path) {
        try {
          return Boolean(new Layer(path, {}, function () {}))
        } catch {
          return false
        }
      })
    const layer = fc.record({
      kind: fc.constantFrom('use', 'route', 'route', 'route'),
      path: fc.oneof({ weight: 8, arbitrary: sharedPath }, { weight: 1, arbitrary: fc.tuple(sharedPath, sharedPath) }),
      // set between two layers, as an app that changes its settings late does
      caseSensitive: fc.boolean(),
      strict: fc.boolean()
    })
    const url = fc
      .array(
        fc.oneof(
          text,
          fc.constantFrom('v1', 'x.b', 'x-y', 'a{b}', 'a}', 'B', 'ς', '\u212A', ':p', '*', 'a"b', 'a%2Fb', '%')
        ),
        {
          minLength: 1,
          maxLength: 5
        }
      )
      .map((parts) => '/' + parts.join('/'))

    function router(layers) {
      const router = new Router()
      layers.forEach(function (layer, i) {
        router.caseSensitive = layer.caseSensitive
        router.strict = layer.strict
        if (layer.kind === 'use') router.use(layer.path, record('use' + i))
        else router.route(layer.path).all(record('route' + i))
      })
      return router
    }

    it('for random routers and requests', async function () {
      let ran = 0
      let ours = 0
      let theirs = 0

      await check(
        fc.asyncProperty(
          fc.array(layer, { minLength: 10, maxLength: 40 }),
          fc.array(url, { minLength: 1, maxLength: 10 }),
          async function (layers, urls) {
            const indexed = router(layers)
            const reference = unindexed(router(layers))
            for (const url of urls) {
              const one = await run(indexed, url)
              const all = await run(reference, url)
              assert.deepStrictEqual([one.trace, one.finished], [all.trace, all.finished], url)
              if (all.trace.length) ran++
              ours += one.execs
              theirs += all.execs
            }
          }
        )
      )

      // not vacuous: handlers ran, and the index skipped most of the layers
      assert.ok(ran > RUNS, ran + ' requests ran a handler')
      assert.ok(ours * 2 < theirs, ours + ' of ' + theirs + ' regular expressions run')
    })
  })

  describe('tries only the layers whose path can match', function () {
    const things = ['branchés', 'commíts', 'issués', 'pülls', 'labéls', 'reléases', 'höoks', 'kéys']

    function api(router, base) {
      for (const thing of things) {
        for (const path of [thing, thing + '/:id', thing + '/:id/events', thing + '/:id/events/:event']) {
          router.route(base + path).all(record(path))
        }
      }
      return router
    }

    it('when they all start with the same parameters', async function () {
      const router = api(countedRouter(), '/repos/:owner/:repo/')
      const { trace, execs } = await run(router, '/repos/o/r/kéys/7/events')
      assert.deepStrictEqual(trace, ['kéys/:id/events  /repos/o/r/kéys/7/events {"owner":"o","repo":"r","id":"7"}'])
      assert.strictEqual(execs, 1)
    })

    it('in a router mounted at the resource', async function () {
      const outer = new Router()
      outer.use('/repos', api(countedRouter(), '/:owner/:repo/'))
      const { trace, execs } = await run(outer, '/repos/o/r/höoks/7')
      assert.deepStrictEqual(trace, ['höoks/:id /repos /o/r/höoks/7 {"owner":"o","repo":"r","id":"7"}'])
      assert.strictEqual(execs, 1)
    })

    it('when a part of them is optional', async function () {
      const router = countedRouter()
      for (const thing of things) router.route('/api/' + thing + '{/:id{/events}}').all(record(thing))
      for (const thing of things) router.route('{/:lang}/' + thing).all(record('page of ' + thing))
      for (const [url, name, params] of [
        ['/api/kéys', 'kéys', '{}'],
        ['/api/kéys/7', 'kéys', '{"id":"7"}'],
        ['/api/kéys/7/events', 'kéys', '{"id":"7"}'],
        ['/kéys', 'page of kéys', '{}'],
        ['/en/kéys', 'page of kéys', '{"lang":"en"}']
      ]) {
        const { trace, execs } = await run(router, url)
        assert.deepStrictEqual(trace[0], name + '  ' + url + ' ' + params)
        // "/api/kéys" is a page of kéys in the language "api" too
        assert.strictEqual(execs, url === '/api/kéys' ? 2 : 1, url)
      }
    })

    it('between middleware, RegExps and wildcards, which it tries every time', async function () {
      const router = countedRouter()
      router.use(record('first'))
      api(router, '/:owner/')
      router.route(/^\/o\//).all(record('RegExp'))
      router.route('/*rest').all(record('wildcard'))
      api(router, '/:owner/:repo/')
      router.use(record('last'))
      const { trace, execs } = await run(router, '/o/kéys/7')
      assert.deepStrictEqual(
        trace.map((line) => line.split('  ')[0]),
        ['first', 'kéys/:id', 'RegExp', 'wildcard', 'last']
      )
      // the route's and the wildcard's: the count leaves out the app's own RegExp
      assert.strictEqual(execs, 2)
    })
  })

  it('tries a list of paths with a RegExp in it every time', async function () {
    const router = new Router()
    for (let i = 0; i < 10; i++) router.route('/r' + i).all(record('r' + i))
    router.route(['/list', /^\/r\d/]).all(record('list'))
    router.route([/^\/r3/, '/list']).all(record('other list'))
    assert.deepStrictEqual((await run(router, '/r3')).trace, ['r3  /r3 {}', 'list  /r3 {}', 'other list  /r3 {}'])
    assert.deepStrictEqual((await run(router, '/list')).trace, ['list  /list {}', 'other list  /list {}'])
  })

  describe('an auth check among literal routes', function () {
    function app() {
      const router = new Router()
      for (let i = 0; i < 10; i++) router.route('/page' + i).all(record('page' + i))
      router.use('/admin', function auth(req, res, next) {
        req.trace.push('auth')
        next()
      })
      for (let i = 0; i < 10; i++) router.route('/admin/page' + i).all(record('admin' + i))
      router.route('/admin/:id').all(record('admin :id'))
      return router
    }

    for (const url of [
      '/admin',
      '/ADMIN',
      '/Admin/',
      '/admin/page3',
      '/ADMIN/PAGE3',
      '/admin//page3',
      '/admin/x?y=/z',
      '/admin/%70age3'
    ]) {
      it('runs it for ' + url, async function () {
        const ours = await run(app(), url)
        assert.strictEqual(ours.trace[0], 'auth')
        assert.deepStrictEqual(ours.trace, (await run(unindexed(app()), url)).trace)
      })
    }

    // with the RegExp i flag but not u, these don't match "/admin" (and so
    // neither do the routes below it)
    for (const url of ['/adm\u0130n', '/admın', '/\u212Aadmin', '/admin;x', '/adminx']) {
      it('runs it for ' + url + ' only as trying every layer does', async function () {
        assert.deepStrictEqual((await run(app(), url)).trace, (await run(unindexed(app()), url)).trace)
      })
    }
  })

  describe('when the stack changes after the index was made', function () {
    function literalRouter() {
      const router = new Router()
      for (let i = 0; i < 12; i++) router.route('/r' + i).all(record('r' + i))
      return router
    }

    it('runs a layer added at the start (stack.unshift)', async function () {
      const router = literalRouter()
      assert.deepStrictEqual((await run(router, '/r11')).trace, ['r11  /r11 {}'])
      const extra = new Router()
      extra.use(record('first'))
      router.stack.unshift(extra.stack[0])
      assert.deepStrictEqual((await run(router, '/r11')).trace, ['first  /r11 {}', 'r11  /r11 {}'])
    })

    it('runs a layer put in place of another (the same length)', async function () {
      const router = countedRouter()
      for (let i = 0; i < 12; i++) router.route('/é' + i).all(record('é' + i))
      assert.strictEqual((await run(router, '/é11')).execs, 1)
      const other = countedRouter()
      other.route('/é11').all(record('replaced'))
      router.stack[3] = other.stack[0]
      assert.deepStrictEqual((await run(router, '/é11')).trace, ['replaced  /é11 {}', 'é11  /é11 {}'])
      // the request that found the change dropped the index; the next one has
      // a new one, which skips again
      const again = await run(router, '/é11')
      assert.deepStrictEqual(again.trace, ['replaced  /é11 {}', 'é11  /é11 {}'])
      assert.strictEqual(again.execs, 2)
      assert.strictEqual((await run(unindexed(router), '/é11')).execs, 12)
    })

    it('indexes a new stack array of the same length', async function () {
      const router = literalRouter()
      await run(router, '/r11')
      const other = countedRouter()
      for (let i = 0; i < 12; i++) other.route('/é' + i).all(record('é' + i))
      router.stack = other.stack
      const ours = await run(router, '/é11')
      assert.deepStrictEqual(ours.trace, ['é11  /é11 {}'])
      assert.strictEqual(ours.execs, 1)
    })

    it('skips the layers around one with a match of its own', async function () {
      const router = countedRouter()
      for (let i = 0; i < 8; i++) router.route('/á' + i).all(record('á' + i))
      router.route('/ówn').all(record('ówn'))
      const own = router.stack[8]
      own.match = function (path) {
        return Layer.prototype.match.call(this, path)
      }
      for (let i = 0; i < 8; i++) router.route('/é' + i).all(record('é' + i))
      const ours = await run(router, '/é7')
      assert.deepStrictEqual(ours.trace, ['é7  /é7 {}'])
      // the one with its own, and the one that matches
      assert.strictEqual(ours.execs, 2)
      assert.strictEqual((await run(unindexed(router), '/é7')).execs, 17)
    })

    it('looks the new path up after a handler rewrites req.url', async function () {
      const router = new Router()
      router.route('/old').all(function rewrite(req, res, next) {
        req.trace.push('rewrite')
        req.url = '/new'
        next()
      })
      for (let i = 0; i < 10; i++) router.route('/r' + i).all(record('r' + i))
      router.route('/new').all(record('new'))
      const ours = await run(router, '/old')
      assert.deepStrictEqual(ours.trace, ['rewrite', 'new  /new {}'])
      assert.deepStrictEqual(ours.trace, (await run(unindexed(router), '/old')).trace)
    })

    it('runs a layer whose matchers were replaced', async function () {
      const router = new Router({ caseSensitive: true })
      for (let i = 0; i < 12; i++) router.route('/R' + i).all(record('R' + i))
      // made case sensitive: "/r11" matches nothing
      assert.deepStrictEqual((await run(router, '/r11')).trace, [])
      // the last layer's matchers swapped for case-insensitive ones, as code
      // that rebuilds a router's layers would
      router.stack[11].matchers = new Layer('/R11', {}, function () {}).matchers
      assert.deepStrictEqual((await run(router, '/r11')).trace, ['R11  /r11 {}'])
    })

    it('runs a layer whose matchers configureRouter rebuilt', async function () {
      const router = new Router({ caseSensitive: true })
      for (let i = 0; i < 12; i++) router.route('/R' + i).all(record('R' + i))
      // made case sensitive: "/r11" matches nothing
      assert.deepStrictEqual((await run(router, '/r11')).trace, [])
      configureRouter(router, { caseSensitive: false, strict: false, strictMount: false })
      assert.deepStrictEqual((await run(router, '/r11')).trace, ['R11  /r11 {}'])
    })

    it('runs a layer whose matchers configureRouter rebuilt, in every router with that stack', async function () {
      const router = new Router({ caseSensitive: true })
      const other = new Router({ caseSensitive: true })
      for (let i = 0; i < 12; i++) router.route('/R' + i).all(record('R' + i))
      other.stack = router.stack
      assert.deepStrictEqual((await run(other, '/r11')).trace, [])
      configureRouter(router, { caseSensitive: false, strict: false, strictMount: false })
      assert.deepStrictEqual((await run(other, '/r11')).trace, ['R11  /r11 {}'])
    })

    it('runs a layer whose matchers configureRouter rebuilt during the request', async function () {
      const router = new Router({ caseSensitive: true })
      router.route('/r11').all(function (req, res, next) {
        configureRouter(router, { caseSensitive: false, strict: false, strictMount: false })
        next()
      })
      for (let i = 0; i < 12; i++) router.route('/R' + i).all(record('R' + i))
      assert.deepStrictEqual((await run(router, '/r11')).trace, ['R11  /r11 {}'])
    })

    it('tries every layer once Layer.prototype.match is replaced', async function () {
      const router = literalRouter()
      await run(router, '/r11')
      const match = Layer.prototype.match
      const seen = []
      Layer.prototype.match = function (p) {
        seen.push(p)
        return match.call(this, p)
      }
      try {
        await run(router, '/r11')
      } finally {
        Layer.prototype.match = match
      }
      assert.strictEqual(seen.length, 12)
    })

    it('looks each layer up as it was made when caseSensitive changes in between', async function () {
      const router = new Router()
      for (let i = 0; i < 8; i++) router.route('/A' + i).all(record('A' + i))
      // set directly, so only the layers added from now on are case sensitive
      router.caseSensitive = true
      for (let i = 0; i < 8; i++) router.route('/B' + i).all(record('B' + i))
      assert.deepStrictEqual((await run(router, '/a3')).trace, ['A3  /a3 {}'])
      assert.deepStrictEqual((await run(router, '/B3')).trace, ['B3  /B3 {}'])
      assert.deepStrictEqual((await run(router, '/b3')).trace, [])
    })

    it('runs routes added during the request, once each', async function () {
      const router = literalRouter()
      router.route('/r3').all(function add(req, res, next) {
        for (const name of ['one', 'two', 'three']) router.route('/r3').all(record(name))
        router.route('/r4').all(record('not this one'))
        next()
      })
      assert.deepStrictEqual((await run(router, '/r3')).trace, [
        'r3  /r3 {}',
        'one  /r3 {}',
        'two  /r3 {}',
        'three  /r3 {}'
      ])
    })

    it('indexes routes added after the first request', async function () {
      const router = countedRouter()
      for (let i = 0; i < 12; i++) router.route('/é' + i).all(record('é' + i))
      await run(router, '/é0')
      for (let i = 12; i < 24; i++) router.route('/é' + i).all(record('é' + i))
      const ours = await run(router, '/é23')
      assert.deepStrictEqual(ours.trace, ['é23  /é23 {}'])
      assert.strictEqual(ours.execs, 1)
    })
  })

  it('looks nothing up for the "" a strict router sees below a mount with no slash', async function () {
    const inner = new Router({ strict: true })
    inner.route('').all(record('empty'))
    for (let i = 0; i < 10; i++) inner.route('/r' + i).all(record('r' + i))
    inner.route('/').all(record('slash'))
    const outer = new Router()
    outer.use('/mount', inner)
    assert.deepStrictEqual((await run(outer, '/mount')).trace, (await run(unindexed(outer), '/mount')).trace)
    assert.deepStrictEqual((await run(outer, '/mount')).trace, ['empty /mount / {}', 'slash /mount / {}'])
  })
})
