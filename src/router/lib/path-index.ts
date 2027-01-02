/*!
 * router
 * MIT Licensed
 */

/**
 * Not in router 2.2.0: an index of the paths in a router's stack, so a request
 * skips the layers whose path it can't match without running their regular
 * expressions. The idea is EriksRemess/express 51eb5cbb's (Ēriks Remess), which
 * looks literal paths up; this looks a path up in a tree with a level for each
 * part between slashes, written for this router and path-to-regexp 8.4.2 (on
 * 6.x, 9.0.1, whose path syntax, case folding and trailing slash are the same).
 *
 * A layer is in the tree by what its string path requires of a request path:
 *
 * - A part without path syntax (`\`, `:`, `*`, `{`) requires that text. A part
 *   with a parameter (`:id`, `v:major.:minor`) takes any text: a parameter
 *   never matches a slash, so it is still one part.
 * - From the first part with a wildcard or a quoted name, which can have slashes
 *   in them, anything goes.
 * - A path with optional groups is as many paths, with and without each of them:
 *   `/users{/:id}` is `/users` and `/users/:id`.
 * - A route needs as many parts as its path has, with or without one trailing
 *   slash; after the parts of a `use()` path anything can follow.
 *
 * So `/users/:id/posts` is tried for `/users/1/posts` and `/users/x/POSTS/`, and
 * not for `/users/1` or `/users/1/photos`. A layer whose path isn't a string (a
 * RegExp), or has none (`use()` without a path), is tried for every request.
 *
 * Case: both sides are lowercased. Without the `sensitive` option the RegExp has
 * the `i` flag but not `u`, and then no character outside ASCII matches one
 * inside it (ECMA-262, Canonicalize), so an ASCII part that matches lowercases to
 * the same text. Outside ASCII the two foldings differ (the flag matches "ς" to
 * "σ" and "µ" to "μ", toLowerCase() keeps them apart), so there such a part
 * takes any text. With `sensitive`, equal texts lowercase to equal ones.
 *
 * Every path in the tree starts with a slash, so none matches the "" that a
 * strict router below a mount tries first.
 *
 * Skipping a layer that would have matched would skip a handler, such as an
 * auth check, so the index only skips, never decides: a layer it names is
 * still matched with `layer.match()`, and once anything outside the router has
 * read `router.stack` (lib/stack-watch.ts), every layer it skips is checked to
 * be the same object, with the same matchers and `match`, as when the index
 * was built. Anything else (`router.stack` changed in place, a layer's
 * matchers rebuilt, `Layer.prototype.match` replaced)
 * drops the index, and the request goes on layer by layer.
 *
 * Routers mounted at the same path, as in `app.use('/api', users)` and
 * `app.use('/api', posts)`: the mount path says nothing about which one has the
 * route, and going into a router and out again takes as long as some twenty
 * layers that don't match. So such a router is in the tree by the paths of its
 * own layers below the mount path, `/api/users/:id`. A router is only skipped so
 * when nobody can tell:
 *
 * - None of its layers can match, middleware included.
 * - No tool looks: nothing outside has had the layers of either router in hand,
 *   no handler or `handle` is wrapped, and there is no tracing or debug output.
 * - The mount path has no parameters, whose callbacks would run.
 * - The router below sees the rest of the same path: it is all of `req.url` up to
 *   a "?", without a `//`, which can start a host, and the request came without one.
 * - `req.baseUrl` is what the router set: going into a router and out again
 *   puts it back when a middleware changed it.
 *
 * A router with middleware for every path, such as an auth check of its own
 * (`router.use(auth)`), is always gone into, but often only for that: none of its
 * routes match. Which routers have a route that starts like the path is known on the
 * way in, under the same rules. Then only the middleware runs, and the request goes
 * straight to the next such router at the same path, without putting `req.url` back and
 * cutting it again (`passThrough()` in index.ts). Only for four routers or more in a
 * row: with fewer, the time it takes to read this code too is longer than what it saves.
 *
 * An app that `app.use(path, subApp)` mounts is a router one step further in, and
 * going into it takes as long as going into ten routers: `app.handle()` changes
 * the prototypes of `req` and `res`, and then back. It is skipped as a router is,
 * when `req` and `res` are as it would leave them; `X-Powered-By`, which it sets,
 * is set here (`passApps()`).
 *
 * @private
 */

import type { MatchFunction, ParamData } from '../../path-to-regexp'
import type { Layer, RouterRequest, RouterResponse } from './layer'
import type { StackWatch } from './stack-watch'

const { appMethods, hasRouter, mountedApps } = require('./list-routes') as typeof import('./list-routes')
const { watchOf } = require('./stack-watch') as typeof import('./stack-watch')

/** The string a matcher was built from, and how. */
interface Pattern {
  /** The path, or each of the paths that it stands for with its optional groups. */
  texts: string[]
  end: boolean
  sensitive: boolean
}

/** The parts of a layer the index reads. */
interface IndexedLayer {
  matchers: Array<MatchFunction<ParamData>>
  match: (path: string) => boolean
  slash: boolean
  handle: unknown
}

/** The parts of a router the index reads. */
interface InnerRouter {
  stack: Layer[]
  handle: unknown
}

/** An Express app that `app.use(path, subApp)` or `router.use(path, subApp)` mounted. */
interface InnerApp {
  handle: unknown
  router: InnerRouter
  enabled(setting: string): boolean
}

/** A router in the tree by its own paths, as it was then, and the app it is the router of. */
interface Inner {
  position: number
  app: InnerApp | undefined
  router: InnerRouter
  watch: StackWatch
  length: number
}

/** A place in the tree: the parts of a path up to a slash or its end. */
class Branch {
  /** The next part's text, lowercased, to where it leads. */
  texts: Map<string, Branch> | undefined = undefined
  /** Where any next part leads. */
  any: Branch | undefined = undefined
  /** The stack positions of the layers whose path ends here. */
  ends: number[] = []
  /** The stack positions of the layers that take anything from here on. */
  open: number[] = []
}

/** The routers at one path that have middleware for every path. */
interface Group {
  /** The path, "" for "/". */
  mount: string
  size: number
  /** Which of them have a route that starts with a path, such as "/api/users", in lower case. */
  starts: Map<string, number[]>
}

/** A router with middleware for every path, which a request that none of its other layers can match only passes through. */
interface Guarded {
  router: InnerRouter
  watch: StackWatch
  length: number
  /** Where in its stack that middleware is. */
  always: number[]
  group: Group
  /** How many of the group are in front of it. */
  nth: number
}

interface PathIndex {
  /** The layers as they were indexed, and their matchers. */
  layers: IndexedLayer[]
  matchers: Array<IndexedLayer['matchers'] | undefined>
  /** Whether each layer is tried for every request. */
  always: boolean[]
  /** The path a layer is mounted at, when it has no syntax: often the one before is mounted there too. */
  mounts: Array<string | undefined>
  tree: Branch
  /** The routers in the tree by their own paths, and whether apps are among them. */
  inner: Inner[]
  apps: boolean
  /** The routers with middleware for every path, by position, where enough share a path. */
  guarded: Array<Guarded | undefined>
  /** `Router.prototype.handle`, when it was made with those. */
  handle: unknown
  /** Whether enough layers can be skipped. */
  used: boolean
}

/** The fewest layers that some request can skip for an index to be worth looking up. */
const MIN_INDEXED = 8

/** The fewest routers to pass through at once: the code for it has to be read into the processor's cache too. */
const MIN_PASSED = 4

/** The path syntax of path-to-regexp 8.4.2 and 9 (`}()[]+?!` alone throw). */
const SYNTAX = /[\\:*{}()[\]+?!]/

/** Syntax that a slash can be in: a wildcard, a group, and a name in quotes. */
const OPEN = /[*{]|:"/

const NOT_ASCII = /[^\x00-\x7f]/

/** The most optional groups of a path to look inside: each makes twice as many paths. */
const MAX_GROUPS = 4

const patterns = new WeakMap<MatchFunction<ParamData>, Pattern>()

/**
 * Record the string `text` that path-to-regexp built `matcher` from, after the
 * router loosened it, and the options it was given.
 */

function describe(matcher: MatchFunction<ParamData>, text: string, end: boolean, sensitive: boolean): void {
  const texts = expand(text)
  if (texts.every((text) => text.charCodeAt(0) === 47 /* / */)) patterns.set(matcher, { texts, end, sensitive })
}

/** The paths that `text` stands for, without and with each of its optional groups. */

function expand(text: string): string[] {
  const close = text.indexOf('}')
  // a brace after a backslash or in a quoted name isn't a group
  if (close === -1 || /[\\"]/.test(text) || text.split('{').length > MAX_GROUPS + 1) return [text]

  // the first one that ends has no other in it
  const open = text.lastIndexOf('{', close)
  const before = text.slice(0, open)
  const after = text.slice(close + 1)
  return expand(before + after).concat(expand(before + text.slice(open + 1, close) + after))
}

/**
 * Whether path-to-regexp takes `text` as it is: a path without its syntax.
 */

function isPlain(text: string): boolean {
  return !SYNTAX.test(text)
}

/** Put the layer at `position` in the tree, for one of its patterns. */

function plant(tree: Branch, { texts, end, sensitive }: Pattern, position: number): void {
  for (const text of texts) placeOf(tree, text, end, sensitive).push(position)
}

/** Where in the tree the positions of the layers with the path `text` are. */

function placeOf(tree: Branch, text: string, end: boolean, sensitive: boolean): number[] {
  let branch = tree

  for (const part of text.slice(1).split('/')) {
    if (OPEN.test(part)) return branch.open

    if (!isPlain(part) || (!sensitive && NOT_ASCII.test(part))) {
      branch = branch.any ??= new Branch()
      continue
    }

    const key = part.toLowerCase()
    const texts = (branch.texts ??= new Map<string, Branch>())
    let next = texts.get(key)
    if (next === undefined) texts.set(key, (next = new Branch()))
    branch = next
  }

  return end ? branch.ends : branch.open
}

/**
 * The watch over the layers of `router`, when it is a router as it was made:
 * not a tool's wrapper with its properties, with `handle` for its `handle`, and
 * with layers that nothing outside has had in hand.
 */

function untouchedWatch(router: InnerRouter, handle: unknown): StackWatch | undefined {
  const watch = watchOf(router)
  return watch !== undefined && watch.router === router && !watch.touched && router.handle === handle
    ? watch
    : undefined
}

/** The path that `layer` is mounted at, when it has only one, without syntax. */

function plainMount({ matchers }: IndexedLayer): string | undefined {
  const pattern = matchers.length === 1 ? patterns.get(matchers[0]!) : undefined
  if (pattern === undefined || pattern.end || pattern.texts.length !== 1) return undefined
  return isPlain(pattern.texts[0]!) ? pattern.texts[0] : undefined
}

/** The app that `layer` mounts, when it has a router and the `handle` that `express()` gave it. */

function appOf(layer: IndexedLayer): InnerApp | undefined {
  const app = mountedApps.get(layer.handle as object) as InnerApp | undefined
  return app !== undefined && app.handle === appMethods.handle && hasRouter(app) ? app : undefined
}

/** The path that `layer` mounts such a router at ("" for "/"), or an app with one, when it has no syntax. */

function mountPath(layer: IndexedLayer, handle: unknown): string | undefined {
  if (untouchedWatch(appOf(layer)?.router ?? (layer.handle as InnerRouter), handle) === undefined) return undefined
  if (layer.slash) return ''
  return plainMount(layer)
}

/**
 * What `layers`, those of a router mounted at `mount`, require of a request's
 * path, but for the ones that take any path, whose positions are in `always`.
 * Undefined when they don't say.
 */

function innerPaths(mount: string, layers: readonly Layer[]): { paths: Pattern[]; always: number[] } | undefined {
  // an empty router lets the request wait for the next turn of the event loop
  if (layers.length === 0) return undefined

  const paths: Pattern[] = []
  const always: number[] = []

  for (const [position, inner] of layers.entries()) {
    if (inner.slash) {
      always.push(position)
      continue
    }
    for (const matcher of inner.matchers) {
      const pattern = patterns.get(matcher)
      if (pattern === undefined) return undefined
      const texts = pattern.texts.map((text) => mount + text)
      // the mount path itself is "/" to the router below
      if (pattern.texts.includes('/')) texts.push(mount)
      paths.push({ texts, end: pattern.end, sensitive: false })
    }
  }

  return { paths, always }
}

/**
 * The mount path with the first part of each of `paths`, in lower case.
 * Undefined when one of them can start with anything.
 */

function startsOf(mount: string, paths: readonly Pattern[]): Set<string> | undefined {
  const starts = new Set<string>()
  for (const text of paths.flatMap(({ texts }) => texts)) {
    const [part] = text.slice(mount.length + 1).split('/', 1) as [string]
    if (!isPlain(part) || NOT_ASCII.test(part)) return undefined
    starts.add(`${mount}/${part}`.toLowerCase())
  }
  return starts
}

/**
 * Index `stack`. `match` is `Layer.prototype.match`: a layer with another
 * `match` is tried for every request. `handle` is `Router.prototype.handle` when
 * routers mounted at the same path may be in the tree by their own paths.
 */

function build(stack: readonly IndexedLayer[], match: IndexedLayer['match'], handle: unknown): PathIndex {
  const layers = stack.slice()
  const tree = new Branch()
  const inner: Inner[] = []
  const guarded = new Array<Guarded | undefined>(layers.length).fill(undefined)
  const groups = new Map<string, Group>()
  const mounts = new Array<string | undefined>(layers.length).fill(undefined)
  // with a `handle`, nothing outside has had the layers in hand, so there are no holes
  const routers = handle === undefined ? [] : layers.map((layer) => mountPath(layer, handle))
  let skippable = 0

  const always = Array.from(layers, function (layer: IndexedLayer | undefined, position) {
    const mount = routers[position]
    if (mount !== undefined && routers.indexOf(mount) !== routers.lastIndexOf(mount)) {
      const app = appOf(layer!)
      const router = app?.router ?? (layer!.handle as InnerRouter)
      const watch = watchOf(router) as StackWatch
      const { length } = watch.layers
      const own = innerPaths(mount, watch.layers)
      if (own !== undefined && own.always.length === 0) {
        for (const path of own.paths) plant(tree, path, position)
        inner.push({ position, app, router, watch, length })
        return false
      }
      const starts = own !== undefined && app === undefined ? startsOf(mount, own.paths) : undefined
      if (starts !== undefined) {
        const group = groups.get(mount) ?? { mount, size: 0, starts: new Map<string, number[]>() }
        groups.set(mount, group)
        const nth = group.size++
        for (const start of starts) group.starts.set(start, [...(group.starts.get(start) ?? []), nth])
        guarded[position] = { router, watch, length, always: own!.always, group, nth }
      }
    }

    // undefined: a hole, after `delete router.stack[i]`. Only a request that
    // gets there fails, as in Express 5.3.0
    if (layer !== undefined && !layer.slash && layer.match === match) {
      const paths = layer.matchers.map((matcher) => patterns.get(matcher))
      if (!paths.includes(undefined)) {
        for (const path of paths) plant(tree, path as Pattern, position)
        mounts[position] = plainMount(layer)
        skippable++
        return false
      }
    }

    tree.open.push(position)
    return true
  })

  for (const [position, router] of guarded.entries()) {
    if (router !== undefined && router.group.size < MIN_PASSED) guarded[position] = undefined
  }

  return {
    layers,
    matchers: Array.from(layers, (layer: IndexedLayer | undefined) => layer?.matchers),
    always,
    mounts,
    tree,
    inner,
    apps: inner.some(({ app }) => app !== undefined),
    guarded,
    handle,
    used: skippable >= MIN_INDEXED || inner.length !== 0 || guarded.some((router) => router !== undefined)
  }
}

/** The first of `positions` at or after `from`, if before `best`. */

function first(positions: number[], from: number, best: number): number {
  let low = 0
  let high = positions.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((positions[middle] as number) < from) low = middle + 1
    else high = middle
  }
  return low < positions.length && (positions[low] as number) < best ? (positions[low] as number) : best
}

/**
 * The first stack position at or after `from`, if before `best`, of a layer that
 * can match `path` when its parts before the slash at `at` (or before
 * its end) led to `branch`.
 */

function firstMatch(branch: Branch, path: string, at: number, from: number, best: number): number {
  best = first(branch.open, from, best)

  // the end, or a slash there
  if (at >= path.length - 1) best = first(branch.ends, from, best)

  const { any, texts } = branch
  if (at === path.length || (any === undefined && texts === undefined)) return best

  const slash = path.indexOf('/', at + 1)
  const to = slash === -1 ? path.length : slash

  if (texts !== undefined) {
    // most requests are in lower case, and changing the case takes longer than looking
    const part = path.slice(at + 1, to)
    const next = texts.get(part) ?? texts.get(part.toLowerCase())
    if (next !== undefined) best = firstMatch(next, path, to, from, best)
  }

  return any === undefined ? best : firstMatch(any, path, to, from, best)
}

/** The index of each router's stack, by the stack: routers can share one. */
const indexes = new WeakMap<readonly IndexedLayer[], PathIndex>()

/**
 * A cursor over the index of `stack`, or undefined when it isn't worth using.
 * The index is made again when the stack has another length; a change that
 * keeps the length is found when a request would skip a changed layer. `match`
 * is `Layer.prototype.match`, `watch` the watch over the stack, if it is a
 * router's own, `handle` as for build(), and `baseUrl` what the router sets
 * `req.baseUrl` to after a mounted one.
 */

function cursorFor(
  stack: readonly IndexedLayer[],
  match: IndexedLayer['match'],
  watch: StackWatch | undefined,
  handle: unknown,
  baseUrl: string
): Cursor | undefined {
  let index = indexes.get(stack)
  if (index === undefined || index.layers.length !== stack.length || index.handle !== handle) {
    index = build(stack, match, handle)
    indexes.set(stack, index)
  }
  return index.used ? new Cursor(index, match, watch, baseUrl) : undefined
}

/**
 * Whether the layers of `stack` from `from` to `to` are as they were when they
 * were indexed. A function of its own, because in the middle of next()
 * V8 reads the index's arrays again for every layer: 68 machine instructions
 * for each skipped layer, against 35 here (Node.js 24).
 */

function unchanged(
  stack: readonly IndexedLayer[],
  from: number,
  to: number,
  index: PathIndex,
  match: IndexedLayer['match']
): boolean {
  const { layers, matchers } = index
  for (let i = from; i < to; i++) {
    const layer = stack[i] as IndexedLayer
    if (layer !== layers[i] || layer.matchers !== matchers[i] || layer.match !== match) return false
  }
  return true
}

/** Whether `path` is all of `url` up to a "?". */

function isWhole(path: string, url: unknown): boolean {
  if (typeof url !== 'string' || !url.startsWith(path)) return false
  return url.length === path.length || url.charCodeAt(path.length) === 63 /* ? */
}

/** Whether the routers from `from` to `to` that are in the tree by their own paths are as they were. */

function innerUnchanged({ inner, handle }: PathIndex, from: number, to: number): boolean {
  for (const { position, app, router, watch, length } of inner) {
    if (
      position >= from &&
      position < to &&
      (untouchedWatch(router, handle) !== watch ||
        watch.layers.length !== length ||
        (app !== undefined && (app.handle !== appMethods.handle || app.router !== router)))
    ) {
      return false
    }
  }
  return true
}

/**
 * Do to `req` and `res` what sending them through the apps from `from` to `to`,
 * which have no layer for `path`, would leave behind: `X-Powered-By`, which the
 * app around them can have off. Only for an app whose mount path `path` is
 * under, and only before the headers are sent, as in `app.handle()`. False when
 * that takes entering them: they also make `req.res`, `res.req` and `res.locals`.
 */

function passApps(
  { inner, layers }: PathIndex,
  from: number,
  to: number,
  path: string,
  req: RouterRequest,
  res: RouterResponse
): boolean {
  if (req.res !== res || res.req !== req || !res.locals) return false
  if (res.headersSent || res.getHeader('X-Powered-By') === 'Express') return true

  const named = inner.some(
    ({ position, app }) =>
      position >= from &&
      position < to &&
      app !== undefined &&
      app.enabled('x-powered-by') &&
      layers[position]!.match(path)
  )
  if (named) res.setHeader('X-Powered-By', 'Express')
  return true
}

/**
 * How far in `group` a request for `path` passes through every router, from the
 * `nth` on, or 0 when that is only a few. `url` as for Cursor#next().
 */

function passedUntil({ mount, size, starts }: Group, nth: number, path: string, url: unknown): number {
  const at = mount.length + 1
  // the mount path itself
  if (path.length <= at) return 0

  const slash = path.indexOf('/', at)
  const start = slash === -1 ? path : path.slice(0, slash)
  // most requests are in lower case, and changing the case takes longer than looking
  const routers = starts.get(start) ?? starts.get(start.toLowerCase())
  const until = routers === undefined ? size : first(routers, nth, size)
  return until - nth >= MIN_PASSED && isWhole(path, url) && !path.includes('//') ? until : 0
}

/** One request's walk through an indexed stack. */

class Cursor {
  index: PathIndex | undefined
  /**
   * Whether it skips routers and apps. After an error the router doesn't use it
   * then: Express 5.3.0 goes past them one by one, and leaves a turn later than
   * it would if there were none. Meanwhile Node.js sends what a handler wrote
   * before it failed.
   */
  passesRouters: boolean
  match: IndexedLayer['match']
  watch: StackWatch | undefined
  baseUrl: string
  /** How many of `group` a request for `url` passes through, for guarded(). */
  group: Group | undefined = undefined
  url: unknown = undefined
  until = 0

  constructor(index: PathIndex, match: IndexedLayer['match'], watch: StackWatch | undefined, baseUrl: string) {
    this.index = index
    this.passesRouters = index.inner.length !== 0
    this.match = match
    this.watch = watch
    this.baseUrl = baseUrl
  }

  /**
   * The next position from `from` whose layer can match `path`, or the end of
   * the indexed stack when there is none. `from` itself when the
   * index can't say, or when a skipped layer changed since the index was
   * built (then the index is dropped). `url` is `req.url`, or undefined for a
   * request that came with a host in it, and `baseUrl` is `req.baseUrl`.
   */

  next(
    stack: readonly IndexedLayer[],
    from: number,
    path: string,
    url: unknown,
    baseUrl: string | undefined,
    req: RouterRequest,
    res: RouterResponse
  ): number {
    const { index } = this
    // past the end: a layer added during the request. A path such as "*" matches
    // nothing in the tree, but isn't made of parts
    if (index === undefined || index.always[from] !== false || path.charCodeAt(0) !== 47 /* / */) return from

    // to look at one path takes less than to go through the tree
    const mount = index.mounts[from]
    if (mount !== undefined && path.startsWith(mount)) return from

    const to = firstMatch(index.tree, path, 0, from, index.layers.length)
    const untouched = this.watch !== undefined && !this.watch.touched
    let same = true

    if (index.inner.length !== 0 && to > from) {
      // a middleware's own `req.baseUrl` is gone after a router at the path
      if (!isWhole(path, url) || path.includes('//') || baseUrl !== this.baseUrl) return from
      same = untouched && innerUnchanged(index, from, to)
    }

    // While nothing outside the router has had a layer, the first one skipped
    // answers for all of them: their one `match` is on the prototype.
    const checked = to > from && untouched ? from + 1 : to

    if (!same || !unchanged(stack, from, checked, index, this.match)) {
      indexes.delete(stack)
      this.index = undefined
      return from
    }

    return index.apps && to > from && !passApps(index, from, to, path, req, res) ? from : to
  }

  /**
   * Whether the last layer, which next() skipped with those before it, is a router
   * or an app mounted where `path` is under, with nothing for it.
   */

  endsInRouter(path: string): boolean {
    const { inner, layers } = this.index as PathIndex
    const last = layers.length - 1
    return inner.at(-1)?.position === last && layers[last]!.match(path)
  }

  /**
   * The router at `position`, mounted where `path` is under, when all it has for
   * `path` is middleware for every path. `url` as for next().
   */

  guarded(position: number, path: string, url: unknown): Guarded | undefined {
    const { index } = this
    const guarded = index?.guarded[position]
    if (guarded === undefined || this.watch?.touched !== false) return undefined

    const { group, nth, router, watch } = guarded
    if (this.group !== group || this.url !== url) {
      this.group = group
      this.url = url
      this.until = passedUntil(group, nth, path, url)
    }
    return nth < this.until && untouchedWatch(router, index!.handle) === watch ? guarded : undefined
  }

  /**
   * The position from `from` that a request for `path` goes to next, when that is
   * another such router at the same `mount`, or -1.
   */

  following(
    stack: readonly IndexedLayer[],
    from: number,
    mount: string,
    path: string,
    url: unknown,
    req: RouterRequest,
    res: RouterResponse
  ): number {
    if (this.index?.guarded[from] === undefined) {
      const baseUrl = mount === '' ? req.baseUrl : this.baseUrl
      from = this.next(stack, from, path, url, baseUrl, req, res)
    }
    const router = this.guarded(from, path, url)
    return router !== undefined && router.group.mount === mount ? from : -1
  }
}

export type { Cursor, Guarded }
export { cursorFor, describe, MIN_INDEXED }
