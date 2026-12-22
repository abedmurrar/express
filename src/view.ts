/*!
 * express
 * Copyright(c) 2009-2013 TJ Holowaychuk
 * Copyright(c) 2013 Roman Shtylman
 * Copyright(c) 2014-2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 * @private
 */

const debug = (require('node:util') as typeof import('node:util')).debuglog('express:view')
const path = require('node:path') as typeof import('node:path')
const fs = require('node:fs') as typeof import('node:fs')
const { withCode } = require('./error-code') as typeof import('./error-code')
const { viewNotFound } = require('./utils') as typeof import('./utils')

/** The callback a template engine calls when it has rendered: an error, or the output. */
export type RenderCallback = (err: Error | null | undefined, str?: string) => void

/** A template engine, as registered with `app.engine()`: renders the file at `path`. */
export type Engine = (path: string, options: object, callback: RenderCallback) => void

/** The options `app.render()` creates a `View` with. */
export interface ViewOptions {
  /** the default template engine name */
  defaultEngine?: string | undefined
  /** template engine require() cache */
  engines: Record<string, Engine>
  /**
   * the "view engines" setting: more engine extensions to try, in order,
   * after the default engine's, for a name without a known extension
   */
  extensions?: string | string[] | undefined
  /** root path for view lookup */
  root: string | string[]
}

/** A view: a template file found under the view roots, and the engine that renders it. */
export interface View {
  defaultEngine: string | undefined
  ext: string
  name: string
  root: string | string[]
  engine: Engine
  /**
   * The extensions tried, in order, for a name without a known extension,
   * when the "view engines" setting is used. Unset otherwise.
   */
  extensions?: string[]
  /** The file found for the view: unset until its first render has looked it up. */
  path: string | undefined
  lookup(name: string, callback: LookupCallback): void
  render(options: object, callback: RenderCallback): void
  resolve(dir: string, file: string, callback: LookupCallback): void
}

/** Called with the file found for a view, or none. */
export type LookupCallback = (err: Error | null, path?: string) => void

/** The `View` constructor, the default "view" setting. */
export interface ViewConstructor {
  new (name: string, options: ViewOptions): View
  prototype: View
}

/**
 * Module variables.
 * @private
 */

const dirname = path.dirname
const basename = path.basename
const extname = path.extname
const join = path.join
const resolve = path.resolve

/**
 * The engines each view was created with, for the "view engines" lookup on
 * its first render, and the renders waiting on a view's lookup, which share
 * it. Kept here, not on the view, so a view has the properties it had.
 * @private
 */

const enginesOf = new WeakMap<View, Record<string, Engine>>()
const waiting = new WeakMap<View, Array<[object, RenderCallback]>>()

/**
 * Module exports.
 * @public
 */

module.exports = View

/**
 * Initialize a new `View` with the given `name`.
 *
 * Options:
 *
 *   - `defaultEngine` the default template engine name
 *   - `engines` template engine require() cache
 *   - `extensions` more engine extensions to try ("view engines" setting)
 *   - `root` root path for view lookup
 *
 * @param {string} name
 * @param {object} options
 * @public
 */

function View(this: View, name: string, options: ViewOptions) {
  const opts = options || {}

  this.defaultEngine = opts.defaultEngine
  this.ext = extname(name)
  this.name = name
  this.root = opts.root

  // a name ending in "." has the extension "." (extname('index.')), which
  // would load the engine module require(''). Unless an engine is
  // registered for ".", it is a name without an extension, so it gets the
  // default engine's, or the usual error when there is none.
  if (this.ext === '.' && !opts.engines['.']) {
    this.ext = ''
  }

  // the "view engines" setting (opt-in): a name without a known extension
  // tries the default engine's extension, then each listed one, in order,
  // and takes the first that has a file
  const extensions = opts.extensions ? engineExtensions(this.defaultEngine, opts.extensions) : undefined

  // the file is looked up on the first render (6.x): no file I/O here
  this.path = undefined

  if (extensions && !knownExtension(this.ext, extensions, opts.engines)) {
    this.extensions = extensions
    enginesOf.set(this, opts.engines)
    return
  }

  if (!this.ext && !this.defaultEngine) {
    throw withCode(
      new Error('No default engine was specified and no extension was provided.'),
      'EXPRESS_ERR_NO_DEFAULT_ENGINE'
    )
  }

  if (!this.ext) {
    // get extension from default engine name (set, as checked above)
    const defaultEngine = this.defaultEngine as string
    this.ext = defaultEngine[0] !== '.' ? '.' + defaultEngine : defaultEngine
  }

  // store loaded engine
  this.engine = loadEngine(opts.engines, this.ext)
}

/**
 * The prototype, typed (a function declaration's `prototype` is untyped).
 * @private
 */

const proto = View.prototype as View

/**
 * Lookup view by the given `name` in each root in turn, calling back with
 * the first file found, or none.
 *
 * @param {string} name
 * @param {function} callback
 * @private
 */

proto.lookup = function lookup(name, callback) {
  const view = this
  const roots = ([] as string[]).concat(this.root)
  let i = 0

  debug('lookup "%s"', name)

  next()

  function next(): void {
    if (i === roots.length) {
      return callback(null, undefined)
    }

    const root = roots[i++] as string
    let loc: string

    // resolve the path; a views entry that isn't a string throws, as it did
    try {
      loc = resolve(root, name)
    } catch (err) {
      return callback(err as Error)
    }

    // resolve the file
    view.resolve(dirname(loc), basename(loc), function onResolve(_err, path) {
      if (path) {
        return callback(null, path)
      }

      next()
    })
  }
}

/**
 * Render with the given options. The first render looks the file up; the
 * renders that come while it does wait for that lookup.
 *
 * @param {object} options
 * @param {function} callback
 * @private
 */

proto.render = function render(options, callback) {
  if (this.path) {
    return renderFile(this, options, callback)
  }

  const renders = waiting.get(this)

  if (renders) {
    renders.push([options, callback])
    return
  }

  const view = this
  waiting.set(view, [[options, callback]])

  findFile(view, function onFound(err, path) {
    const renders = waiting.get(view) as Array<[object, RenderCallback]>
    waiting.delete(view)

    if (path) {
      view.path = path
    }

    for (const [options, callback] of renders) {
      if (path) {
        renderFile(view, options, callback)
      } else {
        // each on its own tick, so one callback that throws can't keep
        // the others from being called
        process.nextTick(callback, err || viewNotFound(view))
      }
    }
  })
}

/**
 * Resolve the file within the given directory: `<file>`, then
 * `<file without its extension>/index<ext>`. Calls back with the first that
 * is a file, or none; a stat that fails is a miss.
 *
 * @param {string} dir
 * @param {string} file
 * @param {function} callback
 * @private
 */

proto.resolve = function resolve(dir, file, callback) {
  const ext = this.ext

  // <path>.<ext>
  const path = join(dir, file)

  isFile(path, function onFile(found) {
    if (found) {
      return callback(null, path)
    }

    // <path>/index.<ext>
    const index = join(dir, basename(file, ext), 'index' + ext)

    isFile(index, function onIndex(found) {
      callback(null, found ? index : undefined)
    })
  })
}

/**
 * Look the file up for `view`: its name, with the engine's extension when
 * it has none, through `view.lookup`. With the "view engines" setting, the
 * name with each of its extensions in turn, each one in every root before
 * the next one, taking the first that has a file: the view's `ext` and
 * `engine` become its own. Only one lookup runs for a view at a time.
 *
 * @param {View} view
 * @param {function} callback
 * @private
 */

function findFile(view: View, callback: LookupCallback): void {
  const extensions = view.extensions
  const engines = enginesOf.get(view)

  if (!extensions || !engines) {
    // a name without its own extension gets the engine's
    const name = extname(view.name) === view.ext ? view.name : view.name + view.ext
    return view.lookup(name, callback)
  }

  const ext = view.ext
  let i = 0

  next()

  function next(): void {
    if (i === (extensions as string[]).length) {
      view.ext = ext
      return callback(null, undefined)
    }

    view.ext = (extensions as string[])[i++] as string

    view.lookup(view.name + view.ext, function onLookup(err, path) {
      if (err) {
        view.ext = ext
        return callback(err)
      }

      if (!path) {
        return next()
      }

      try {
        view.engine = loadEngine(engines as Record<string, Engine>, view.ext)
      } catch (err) {
        return callback(err as Error)
      }

      callback(null, path)
    })
  }
}

/**
 * Render `view`'s file with its engine, calling back on a later tick when the
 * engine calls back at once. An engine that throws before it calls back
 * passes the error to the callback.
 *
 * @param {View} view
 * @param {object} options
 * @param {function} callback
 * @private
 */

function renderFile(view: View, options: object, callback: RenderCallback): void {
  let sync = true
  let called = false

  debug('render "%s"', view.path)

  try {
    // render, normalizing sync callbacks
    view.engine(view.path as string, options, onRender)
  } catch (err) {
    // the first render runs after the lookup's stat, where a throw would end
    // the process: an engine that throws gives the callback the error. One
    // that throws after it called back has already given its result, and the
    // throw is ignored, so the callback is called once (as in PR #2653)
    if (!called) {
      onRender(err as Error)
    }
  }

  sync = false

  function onRender(this: unknown, ...args: Parameters<RenderCallback>) {
    called = true

    if (!sync) {
      return callback.apply(this, args)
    }

    // keep the context, for the callback below
    const cntx = this

    // force callback to be async
    return process.nextTick(function renderTick() {
      return callback.apply(cntx, args)
    })
  }
}

/**
 * The engine for `ext`: the one registered for it, or one registered in
 * another case ("Eta" for "search.eta"), or else the `__express` export of
 * the module named after it, which is then cached in `engines`.
 *
 * @param {object} engines
 * @param {string} ext
 * @return {function}
 * @private
 */

function loadEngine(engines: Record<string, Engine>, ext: string): Engine {
  const engine = engines[ext] || engineIgnoringCase(engines, ext)

  if (engine) {
    return engine
  }

  // load engine
  const mod = ext.slice(1)
  debug('require "%s"', mod)

  // default engine export
  const fn: unknown = (require(mod) as { __express?: unknown }).__express

  if (typeof fn !== 'function') {
    throw withCode(
      new Error('Module "' + mod + '" does not provide a view engine.'),
      'EXPRESS_ERR_VIEW_ENGINE_NOT_FOUND'
    )
  }

  return (engines[ext] = fn as Engine)
}

/**
 * The extensions the "view engines" setting tries, in order, each with its
 * leading dot: the default engine's first, then the listed ones, without
 * repeats. Undefined when the setting lists none, so it is off.
 *
 * @param {string} defaultEngine
 * @param {string|string[]} setting
 * @return {string[]}
 * @private
 */

function engineExtensions(defaultEngine: string | undefined, setting: string | string[]): string[] | undefined {
  const listed = ([] as string[]).concat(setting)

  if (listed.length === 0) {
    return undefined
  }

  const extensions: string[] = []

  for (const name of defaultEngine ? [defaultEngine, ...listed] : listed) {
    const ext = name[0] !== '.' ? '.' + name : name

    if (!extensions.includes(ext)) {
      extensions.push(ext)
    }
  }

  return extensions
}

/**
 * Whether `ext` is a known view extension when the "view engines" setting is
 * on: an engine is registered for it (in any case), or it is one of the
 * extensions the setting tries (in any case). Any other extension, and none,
 * is part of the view name.
 *
 * @param {string} ext
 * @param {string[]} extensions
 * @param {object} engines
 * @return {boolean}
 * @private
 */

function knownExtension(ext: string, extensions: string[], engines: Record<string, Engine>): boolean {
  if (!ext) {
    return false
  }

  if (engines[ext] || engineIgnoringCase(engines, ext)) {
    return true
  }

  const wanted = ext.toLowerCase()

  return extensions.some(function sameExtension(known) {
    return known.toLowerCase() === wanted
  })
}

/**
 * Find an engine registered for `ext` in another case, such as `.Eta` for
 * `.eta`. `for...in` also walks the engines a sub-app inherits from its
 * parent, after its own. Undefined when there is none.
 *
 * @param {object} engines
 * @param {string} ext
 * @return {function}
 * @private
 */

function engineIgnoringCase(engines: Record<string, Engine>, ext: string): Engine | undefined {
  const wanted = ext.toLowerCase()

  for (const key in engines) {
    const engine = engines[key]

    if (engine && key.toLowerCase() === wanted) {
      return engine
    }
  }

  return undefined
}

/**
 * Call back with whether `path` is a file. A stat that fails, or that
 * fs.stat() refuses at once (a path with a null byte), is a miss.
 *
 * @param {string} path
 * @param {function} callback
 * @private
 */

function isFile(path: string, callback: (found: boolean) => void): void {
  debug('stat "%s"', path)

  try {
    fs.stat(path, function onStat(err, stat) {
      callback(!err && stat.isFile())
    })
  } catch {
    process.nextTick(callback, false)
  }
}
