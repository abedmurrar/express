/*!
 * router
 * MIT Licensed
 */

/**
 * Not in router 2.2.0: an index of the literal paths in a router's stack, so
 * a request skips the layers whose path it can't match without running their
 * regular expressions. After EriksRemess/express 51eb5cbb (Ēriks Remess),
 * written for this router and path-to-regexp 8.4.2 (on 6.x, 9.0.1, whose
 * path syntax, case folding and trailing slash are the same).
 *
 * Only a layer whose one matcher was built from a string is indexed, by what
 * that string requires of a request path:
 *
 * - With no path syntax in it (`\`, `:`, `*`, `{`), the whole path: a route
 *   matches it with or without one trailing slash, and `use()` matches it or
 *   it followed by a slash.
 * - With path syntax, the literal text up to the last slash before the first
 *   syntax character, which every path it matches starts with, followed by a
 *   slash (`/users/:id` gives `/users`).
 *
 * A layer that isn't indexed (a RegExp, an array of paths, `use()` without a
 * path, a path with syntax in its first segment) ends a group. Only groups of
 * at least MIN_GROUP layers whose paths are spread out enough are used.
 *
 * Case: without the `sensitive` option the RegExp has the `i` flag but not
 * `u`, and then no character outside ASCII matches one inside it (ECMA-262,
 * Canonicalize). So a layer is indexed case-insensitively only when its
 * literal text is ASCII, by that text lowercased, and a request path is
 * looked up lowercased: any path that matches the layer has the same ASCII
 * text there, and lowercases to the key. Outside ASCII the two foldings
 * differ (the flag matches "ς" to "σ" and "µ" to "μ", toLowerCase() keeps
 * them apart), so such a layer isn't indexed.
 *
 * Every key starts with a slash, so no indexed layer matches the "" that a
 * strict router below a mount tries first.
 *
 * Skipping a layer that would have matched would skip a handler, such as an
 * auth check, so the index only skips, never decides: a layer it names is
 * still matched with `layer.match()`, and every layer it skips is checked to
 * be the same object, with the same matchers and `match`, as when the index
 * was built. Anything else (`router.stack` changed in place, a layer's
 * matchers rebuilt, `Layer.prototype.match` replaced)
 * drops the index, and the request goes on layer by layer.
 *
 * @private
 */

import type { MatchFunction, ParamData } from '../../path-to-regexp'

/** What a layer's path requires of a request path. */
interface Literal {
  /** The text, lowercased unless `sensitive`. */
  key: string
  /** The whole path (a route without path syntax); otherwise a prefix that ends at a slash, or the whole path. */
  exact: boolean
  sensitive: boolean
}

/** The parts of a layer the index reads. */
interface IndexedLayer {
  matchers: Array<MatchFunction<ParamData>>
  match: (path: string) => boolean
  slash: boolean
}

interface Group {
  start: number
  end: number
  sensitive: boolean
  layers: IndexedLayer[]
  matchers: Array<Array<MatchFunction<ParamData>>>
  exact: Map<string, number[]>
  prefix: Map<string, number[]>
  largest: number
}

export interface PathIndex {
  stack: readonly unknown[]
  length: number
  /** The group each stack position belongs to, for the groups in use. */
  groups: Array<Group | undefined>
  /** Whether any group is in use. */
  used: boolean
}

/** The fewest layers in a group worth looking up. */
const MIN_GROUP = 8

/** The path syntax of path-to-regexp 8.4.2 and 9 (`}()[]+?!` alone throw). */
const SYNTAX = /[\\:*{}()[\]+?!]/

const NOT_ASCII = /[^\x00-\x7f]/

const literals = new WeakMap<MatchFunction<ParamData>, Literal>()

/**
 * Record what `matcher`, built by path-to-regexp from `text` with these
 * options, requires of a path. `text` is the string the matcher was built
 * from, after the router loosened it.
 */

function describe(matcher: MatchFunction<ParamData>, text: string, end: boolean, sensitive: boolean): void {
  if (text.charCodeAt(0) !== 47 /* / */) return

  let key: string
  let exact: boolean
  const syntax = text.search(SYNTAX)

  if (syntax === -1) {
    // use()'s ^text(?=/|$) asks for a slash or the end after the text, which
    // is what the prefix lookups find, also for a text of slashes ("//")
    key = text
    exact = end
  } else {
    const cut = text.lastIndexOf('/', syntax)
    if (cut <= 0) return
    key = text.slice(0, cut)
    exact = false
  }

  if (!sensitive) {
    if (NOT_ASCII.test(key)) return
    key = key.toLowerCase()
  }

  literals.set(matcher, { key, exact, sensitive })
}

/**
 * Whether path-to-regexp takes `text` as it is: a path without its syntax.
 */

function isPlain(text: string): boolean {
  return !SYNTAX.test(text)
}

function literalOf(layer: IndexedLayer, match: IndexedLayer['match']): Literal | undefined {
  if (layer.slash || layer.match !== match || layer.matchers.length !== 1) return undefined
  return literals.get(layer.matchers[0] as MatchFunction<ParamData>)
}

/**
 * Index `stack`. `match` is `Layer.prototype.match`: a layer with another
 * `match` isn't indexed.
 */

function build(stack: readonly IndexedLayer[], match: IndexedLayer['match']): PathIndex {
  const groups: Array<Group | undefined> = new Array(stack.length)
  let group: Group | undefined
  let used = false

  function close() {
    if (group === undefined) return
    const size = group.end - group.start
    // a path most of the group shares is cheaper to scan than to look up
    if (size >= MIN_GROUP && group.largest * 2 <= size) {
      groups.fill(group, group.start, group.end)
      used = true
    }
    group = undefined
  }

  for (let i = 0; i < stack.length; i++) {
    const layer = stack[i] as IndexedLayer
    const literal = literalOf(layer, match)

    if (literal === undefined || (group !== undefined && group.sensitive !== literal.sensitive)) close()
    if (literal === undefined) continue

    group ??= {
      start: i,
      end: i,
      sensitive: literal.sensitive,
      layers: [],
      matchers: [],
      exact: new Map(),
      prefix: new Map(),
      largest: 0
    }

    const map = literal.exact ? group.exact : group.prefix
    let bucket = map.get(literal.key)
    if (bucket === undefined) map.set(literal.key, (bucket = []))
    bucket.push(i)

    group.layers.push(layer)
    group.matchers.push(layer.matchers)
    group.largest = Math.max(group.largest, bucket.length)
    group.end = i + 1
  }

  close()
  return { stack, length: stack.length, groups, used }
}

/** The lookups for a request path: as it is, or lowercased. */
export interface Keys {
  exact: string[]
  prefix: string[]
}

function keysOf(path: string, sensitive: boolean): Keys {
  const text = sensitive ? path : path.toLowerCase()
  // a route matches its path with or without one trailing slash
  const exact = text.length > 1 && text.endsWith('/') ? [text, text.slice(0, -1)] : [text]
  // use(), and the literal start of a path with syntax, end at a slash
  const prefix = [text]
  for (let at = text.indexOf('/', 1); at !== -1; at = text.indexOf('/', at + 1)) prefix.push(text.slice(0, at))
  return { exact, prefix }
}

/** The first of `bucket` at or after `from`, if before `best`. */

function first(bucket: number[] | undefined, from: number, best: number): number {
  if (bucket === undefined) return best
  let low = 0
  let high = bucket.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if ((bucket[middle] as number) < from) low = middle + 1
    else high = middle
  }
  return low < bucket.length && (bucket[low] as number) < best ? (bucket[low] as number) : best
}

/** Each router's index of its stack. */
const indexes = new WeakMap<object, PathIndex>()

/**
 * A cursor over the index of `owner`'s `stack`, or undefined when no group
 * of it is used. The index is made again when the stack is another array or
 * has another length; a change that keeps the length is found when a
 * request would skip a changed layer. `match` is `Layer.prototype.match`.
 */

function cursorFor(owner: object, stack: readonly IndexedLayer[], match: IndexedLayer['match']): Cursor | undefined {
  let index = indexes.get(owner)
  if (index === undefined || index.stack !== stack || index.length !== stack.length) {
    index = build(stack, match)
    indexes.set(owner, index)
  }
  return index.used ? new Cursor(owner, index, match) : undefined
}

/**
 * Whether the layers of `stack` from `from` to `to` are as they were when
 * `group` was indexed. A function of its own, because in the middle of next()
 * V8 reads the group's arrays again for every layer: 68 machine instructions
 * for each skipped layer, against 35 here (Node.js 24).
 */

function unchanged(
  stack: readonly IndexedLayer[],
  from: number,
  to: number,
  group: Group,
  match: IndexedLayer['match']
): boolean {
  const { layers, matchers, start } = group
  for (let i = from; i < to; i++) {
    const layer = stack[i] as IndexedLayer
    const at = i - start
    if (layer !== layers[at] || layer.matchers !== matchers[at] || layer.match !== match) return false
  }
  return true
}

/** One request's walk through an indexed stack, with its path's lookups. */

class Cursor {
  owner: object
  index: PathIndex | undefined
  match: IndexedLayer['match']
  path = ''
  cased: Keys | undefined = undefined
  folded: Keys | undefined = undefined

  constructor(owner: object, index: PathIndex, match: IndexedLayer['match']) {
    this.owner = owner
    this.index = index
    this.match = match
  }

  /**
   * The next position from `from` that `path` can match in the group at
   * `from`, or the group's end when there is none. `from` itself when the
   * index can't say, or when a skipped layer changed since the index was
   * built (then the index is dropped).
   */

  next(stack: readonly IndexedLayer[], from: number, path: string): number {
    const group = this.index?.groups[from]
    if (group === undefined) return from

    if (path !== this.path) {
      this.path = path
      this.cased = this.folded = undefined
    }
    const { exact, prefix } = group.sensitive
      ? (this.cased ??= keysOf(path, true))
      : (this.folded ??= keysOf(path, false))

    let to = group.end
    for (let i = 0; i < exact.length; i++) to = first(group.exact.get(exact[i] as string), from, to)
    for (let i = 0; i < prefix.length; i++) to = first(group.prefix.get(prefix[i] as string), from, to)

    if (!unchanged(stack, from, to, group, this.match)) {
      indexes.delete(this.owner)
      this.index = undefined
      return from
    }

    return to
  }
}

export type { Cursor }
export { cursorFor, describe, isPlain, MIN_GROUP }
