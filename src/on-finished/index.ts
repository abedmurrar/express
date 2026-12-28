/*!
 * on-finished
 * Copyright(c) 2013 Jonathan Ong
 * Copyright(c) 2014 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict'

import type { EventEmitter } from 'node:events'
import type { IncomingMessage, OutgoingMessage } from 'node:http'

/**
 * A socket, as this module reads it.
 * @private
 */
interface SocketLike extends EventEmitter {
  readable?: unknown
  writable?: unknown
}

/**
 * A request or response, as this module reads and writes it: the fields
 * isFinished() reads, the socket, and the shared listener it keeps on the
 * message as `__onFinished`.
 * @private
 */
interface MessageLike extends EventEmitter {
  socket?: SocketLike | null
  writableEnded?: unknown
  finished?: unknown
  complete?: unknown
  upgrade?: unknown
  readable?: unknown
  assignSocket?: unknown
  __onFinished?: AttachedListener | null
}

/**
 * A listener, as onFinished() takes it.
 * @private
 */
type Listener = (err: Error | null, msg: MessageLike) => void

/**
 * What first() calls `done` with: the error for an 'error' event (null for
 * any other), the emitter, the event, and every argument emitted.
 * @private
 */
type FirstDone = (err: Error | null, ee: EventEmitter, event: string, args: unknown[]) => void

/**
 * The listeners first() adds: one per event, each named `onevent`.
 * @private
 */
type EventListener = (this: EventEmitter, arg1: unknown) => void

/**
 * What first() returns: `cancel()` removes every listener it added.
 * @private
 */
interface First {
  cancel(): void
}

/**
 * The one listener a message gets, with the queue of listeners it calls.
 * @private
 */
interface AttachedListener {
  (err: Error | null): void
  queue: Listener[] | null
}

/**
 * Module exports.
 *
 * `export =` compiles to `module.exports = onFinished` alone, which tsc
 * puts at the end of index.js. A file with an ES `export` (even of types
 * only) would also get tsc's `__esModule` marker, which `import` then
 * lists as a name; 2.4.2 has none.
 *
 * `isFinished` is set on the function itself, so it is there once
 * `module.exports` is the function. Node's `import` takes the names it
 * lists from the text of index.js (cjs-module-lexer), and finds
 * `isFinished` in the `module.exports.isFinished =` line below, as in
 * 2.4.2. At run time that line writes to the original exports object,
 * which the `module.exports = onFinished` at the end then replaces.
 * test/property.js checks the names `import` lists.
 * @public
 */

onFinished.isFinished = isFinished
module.exports.isFinished = isFinished
export = onFinished

/**
 * Module dependencies.
 *
 * Loaded with `require` and typed with `typeof import(...)`, so the compiled
 * output calls them directly, with no interop helpers in between.
 *
 * 2.4.2 tried `require('async_hooks')` and fell back to `{}`; it is there
 * on every Node.js this fork runs on. AsyncResource is still read from the
 * module at each call, as 2.4.2 does.
 *
 * 2.4.2 also required `ee-first`; its function is ported as first() below.
 * @private
 */

const asyncHooks = require('node:async_hooks') as typeof import('node:async_hooks')

/**
 * Variables.
 *
 * 2.4.2 fell back to process.nextTick where there is no setImmediate;
 * every Node.js this fork runs on has it. It is read once, when the module
 * loads, as 2.4.2 does.
 * @private
 */

const defer = setImmediate

/**
 * Invoke callback when the response has finished, useful for
 * cleaning up resources afterwards.
 *
 * @param {object} msg
 * @param {function} listener
 * @return {object}
 * @public
 */

function onFinished(msg: MessageLike, listener: Listener): MessageLike {
  if (isFinished(msg) !== false) {
    defer(listener, null, msg)
    return msg
  }

  // attach the listener to the message
  attachListener(msg, wrap(listener))

  return msg
}

/**
 * Determine if message is already finished.
 *
 * @param {object} msg
 * @return {boolean}
 * @public
 */

function isFinished(msg: MessageLike): boolean | undefined {
  const socket = msg.socket
  const finished = writableEnded(msg)

  if (typeof finished === 'boolean') {
    // OutgoingMessage
    return Boolean(finished || (socket && !socket.writable))
  }

  if (typeof msg.complete === 'boolean') {
    // IncomingMessage
    return Boolean(msg.upgrade || !socket || !socket.readable || (msg.complete && !msg.readable))
  }

  // don't know
  return undefined
}

/**
 * Attach a finished listener to the message.
 *
 * @param {object} msg
 * @param {function} callback
 * @private
 */

function attachFinishedListener(msg: MessageLike, callback: (err: Error | null) => void): void {
  let eeMsg: First
  let eeSocket: First
  let finished = false

  function onFinish(error: Error | null): void {
    eeMsg.cancel()
    eeSocket.cancel()

    finished = true
    callback(error)
  }

  // finished on first message event
  eeMsg = eeSocket = first([[msg, 'end', 'finish']], onFinish)

  function onSocket(socket: SocketLike): void {
    // remove listener
    msg.removeListener('socket', onSocket)

    if (finished) return
    if (eeMsg !== eeSocket) return
    if ((msg as any).headers && hasArrived(msg as any)) return

    // finished on first socket event
    eeSocket = first([[socket, 'error', 'close']], onFinish)
  }

  if (msg.socket) {
    // socket already assigned
    onSocket(msg.socket)
    return
  }

  // wait for socket to be assigned
  msg.on('socket', onSocket)

  if (msg.socket === undefined) {
    // node.js 0.8 patch
    patchAssignSocket(msg, onSocket)
  }
}

/**
 * Attach the listener to the message.
 *
 * @param {object} msg
 * @return {function}
 * @private
 */

function attachListener(msg: MessageLike, listener: Listener): void {
  let attached = msg.__onFinished

  // create a private single listener with queue
  if (!attached || !attached.queue) {
    attached = msg.__onFinished = createListener(msg)
    attachFinishedListener(msg, attached)
  }
  // the queue is null here only if a 'newListener' listener finished the
  // message while attachFinishedListener() added its listeners: this then
  // throws, as 2.4.2 does
  attached.queue!.push(listener)
}

/** Throwaway: 6.x's check. */
function hasArrived(req: any): boolean {
  if (req.complete) return true
  const length = req.headers['content-length']
  return req.headers['transfer-encoding'] === undefined && (length === undefined || length === '0')
}

/**
 * Create listener on message.
 *
 * @param {object} msg
 * @return {function}
 * @private
 */

function createListener(msg: MessageLike): AttachedListener {
  function listener(err: Error | null): void {
    if (msg.__onFinished === listener) msg.__onFinished = null
    if (!listener.queue) return

    const queue = listener.queue
    listener.queue = null

    for (let i = 0; i < queue.length; i++) {
      // i < queue.length
      queue[i]!(err, msg)
    }
  }

  listener.queue = [] as Listener[] | null

  return listener
}

/**
 * Patch ServerResponse.prototype.assignSocket for node.js 0.8.
 *
 * Only a message whose `socket` is undefined (not null, as Node.js's own
 * messages have it before a socket is assigned) and that has an
 * `assignSocket` method gets here.
 *
 * @param {ServerResponse} res
 * @param {function} callback
 * @private
 */

function patchAssignSocket(res: MessageLike, callback: (socket: SocketLike) => void): void {
  const assignSocket = res.assignSocket

  if (typeof assignSocket !== 'function') return

  // res.on('socket', callback) is broken in 0.8
  res.assignSocket = function _assignSocket(this: MessageLike, socket: SocketLike): void {
    assignSocket.call(this, socket)
    callback(socket)
  }
}

/**
 * Wrap function with async resource.
 * AsyncResource.bind static method backported.
 *
 * 2.4.2 returned the function unwrapped where there is no AsyncResource or
 * no runInAsyncScope; every Node.js this fork runs on has both.
 * @private
 */

function wrap(fn: Listener): Listener {
  // create anonymous resource
  const res = new asyncHooks.AsyncResource(fn.name || 'bound-anonymous-fn')

  // return bound function
  return res.runInAsyncScope.bind(res, fn, null)
}

/**
 * Determines if a writable stream has finished.
 *
 * @param {Object} res
 * @returns {boolean}
 * @private
 */
function writableEnded(res: MessageLike): unknown {
  return typeof res.writableEnded === 'boolean' ? res.writableEnded : res.finished
}

/**
 * Get the first event in a set of event emitters and event pairs: add a
 * listener for each event on each emitter, and on the first of them to be
 * emitted, remove them all and call `done`. `cancel()` removes them all
 * without calling `done`.
 *
 * Ported from ee-first 1.1.1 (https://github.com/jonathanong/ee-first),
 * Copyright(c) 2014 Jonathan Ong, MIT Licensed. As there, the listeners
 * are added with `ee.on()` in the order given, each one recorded only
 * after it is added, and removed with `ee.removeListener()` in the same
 * order. Nothing stops `done` from being called twice: a listener removed
 * while an emit() is already calling that event's listeners is still
 * called by it (EventEmitter calls a copy of the list), as with ee-first.
 * Not in ee-first, which threw `ee.on is not a function`: a plain object is
 * skipped, as it emits nothing. The request that an AWS Lambda adapter
 * (@codegenie/serverless-express) makes has one as its socket.
 * Not ported, because on-finished never uses them: the TypeError for
 * arguments that are not `[ee, ...events]` arrays, and calling the
 * returned thunk to replace `done`.
 *
 * @param {array} stuff
 * @param {function} done
 * @private
 */

function first(stuff: [EventEmitter, ...string[]][], done: FirstDone): First {
  const cleanups: { ee: EventEmitter; event: string; fn: EventListener }[] = []

  for (let i = 0; i < stuff.length; i++) {
    // i < stuff.length, and each member is [ee, ...events]
    const arr = stuff[i]!
    const ee = arr[0]

    for (let j = 1; j < arr.length; j++) {
      const { on } = ee as Partial<EventEmitter>
      if (typeof on !== 'function') break

      const event = arr[j] as string
      const fn = eventListener(event, callback)

      // listen to the event
      on.call(ee, event, fn)
      // push this listener to the list of cleanups
      cleanups.push({ ee: ee, event: event, fn: fn })
    }
  }

  function callback(err: Error | null, ee: EventEmitter, event: string, args: unknown[]): void {
    cleanup()
    done(err, ee, event, args)
  }

  function cleanup(): void {
    for (let i = 0; i < cleanups.length; i++) {
      const x = cleanups[i]!
      x.ee.removeListener(x.event, x.fn)
    }
  }

  return { cancel: cleanup }
}

/**
 * Create the event listener: it calls `done` with the first argument
 * emitted as the error if the event is 'error' (null otherwise), the
 * emitter, the event, and a copy of every argument emitted.
 *
 * Ported from ee-first 1.1.1's listener(), named `onevent` and taking one
 * parameter, as there.
 * @private
 */

function eventListener(event: string, done: FirstDone): EventListener {
  return function onevent(this: EventEmitter, arg1: unknown): void {
    // a copy of every argument, made as ee-first makes it (Array.from()
    // on `arguments` makes attaching about a third slower)
    const args: unknown[] = new Array(arguments.length)
    for (let i = 0; i < args.length; i++) {
      args[i] = arguments[i]
    }
    // whatever an 'error' event emits, typed as onFinished's listeners get it
    const err = event === 'error' ? (arg1 as Error | null) : null

    done(err, this, event, args)
  }
}

/**
 * The types this module exports, merged with the function (types only, so
 * nothing is emitted).
 * @public
 */

declare namespace onFinished {
  /** The `onFinished` function, and `onFinished.isFinished`. */
  export interface OnFinished {
    <T extends IncomingMessage | OutgoingMessage>(msg: T, listener: (err: Error | null, msg: T) => void): T
    isFinished(msg: IncomingMessage | OutgoingMessage): boolean
  }
}
