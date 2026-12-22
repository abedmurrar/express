// The fork must behave exactly as on-finished 2.4.2 does. `reference` is
// the npm package itself, installed as on-finished-2.4.2.
//
// Each case is run twice, once with each module, on objects built afresh
// from the same spec, and observed; the two observations must be equal:
//
//   * isFinished() on plain objects and other values: the result, or the
//     error thrown, and every property it read, in order (through Proxies).
//   * Scripts on EventEmitter messages and sockets (Proxies that log every
//     operation made on them): onFinished() calls, events in any order,
//     sockets assigned, fields changed, turns of the event loop. Recorded:
//     each listener call (its id, `err`, whether `msg` is the message, its
//     `this`, the AsyncLocalStorage store it sees), what onFinished()
//     returns and the async resources it makes, isFinished() results, errors
//     thrown by emit(), every listener added or removed (event, name,
//     length), every operation on the objects, and afterwards the listeners
//     left on each emitter, the message's `__onFinished`, `assignSocket`
//     and own keys.
//   * Real HTTP servers and sockets: responses that finish then close,
//     close before finishing, error, keep-alive reuse, pipelining, listeners
//     added before and after the end, already destroyed sockets, Upgrade
//     and CONNECT requests, and client requests. Recorded: the listener
//     calls as above, isFinished() at each step, the listeners the module
//     adds and removes on each message and socket, and the ones it leaves.
//
// fast-check picks the specs with a fixed seed (PROPERTY_SEED to change
// it), so every run checks the same cases.

import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import asyncHooks from 'node:async_hooks'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import net from 'node:net'
import fc from 'fast-check'
import fork from '../../lib/on-finished'
import reference from 'on-finished-2.4.2'

// Express's shared property settings (PROPERTY_RUNS, PROPERTY_SEED)
import { PROPERTY } from '../property/support'
import type { AddressInfo } from 'node:net'

const SEED = PROPERTY.seed
const RUNS = PROPERTY.numRuns
const REAL_RUNS = Number(process.env.PROPERTY_REAL_RUNS) || 40

function check(property, numRuns) {
  return fc.assert(property, { numRuns: numRuns, seed: SEED })
}

const tick = () => new Promise<any>((resolve) => setImmediate(resolve))

async function flush() {
  for (let i = 0; i < 3; i++) await tick()
}

// --- describing values -------------------------------------------------------

function describeValue(value, labels?) {
  if (value === null) return 'null'
  if (labels && labels.has(value)) return labels.get(value)
  switch (typeof value) {
    case 'undefined':
      return 'undefined'
    case 'string':
      return 'string:' + JSON.stringify(value)
    case 'number':
    case 'boolean':
    case 'bigint':
      return typeof value + ':' + String(value)
    case 'symbol':
      return 'symbol:' + String(value.description)
    case 'function':
      return 'function:' + value.name + '/' + value.length
  }
  if (value instanceof Error) {
    return 'error:' + value.name + ':' + (value.code || '') + ':' + value.message
  }
  return 'object:' + Object.prototype.toString.call(value)
}

function describeThrown(err, labels) {
  return 'throws ' + describeValue(err, labels)
}

// the shared listener on-finished keeps on a message, as `__onFinished`
function describeAttached(msg) {
  if (!Object.hasOwn(msg, '__onFinished')) return 'absent'
  const attached = msg.__onFinished
  if (typeof attached !== 'function') return describeValue(attached)
  const queue = attached.queue
  return describeValue(attached) + ' queue ' + (Array.isArray(queue) ? queue.length : describeValue(queue))
}

const EVENTS = ['end', 'finish', 'error', 'close', 'socket', 'data']

// --- isFinished on plain values ----------------------------------------------

const TRAPS = ['get', 'set', 'has', 'defineProperty', 'deleteProperty', 'getOwnPropertyDescriptor', 'ownKeys']

// a Proxy that logs each operation made on `target`, under `name`
function traced(target, name, log, labels) {
  const handler = {}
  for (const trap of TRAPS) {
    handler[trap] = function (...args) {
      if (log.on) {
        const key = trap === 'ownKeys' ? '' : ' ' + String(args[1])
        const value = trap === 'set' ? ' = ' + describeValue(args[2], labels) : ''
        log.push(name + ' ' + trap + key + value)
      }
      return Reflect[trap](...args)
    }
  }
  const proxy = new Proxy(target, handler)
  labels.set(proxy, name)
  labels.set(target, name + '<target>')
  return proxy
}

const flag = fc.constantFrom(undefined, null, true, false, 0, 1, '', 'x')
const plainSocket = fc.record({ readable: flag, writable: flag }, { requiredKeys: [] })
const plainMessage = fc.record(
  {
    socket: fc.oneof(fc.constantFrom(undefined, null, false, 0, 'socket'), plainSocket),
    connection: plainSocket,
    writableEnded: flag,
    finished: flag,
    complete: flag,
    upgrade: flag,
    readable: flag
  },
  { requiredKeys: [] }
)

function observeIsFinished(lib, spec) {
  const log: any = []
  const labels = new Map()
  let value = spec
  if (spec !== null && typeof spec === 'object') {
    const msg = { ...spec }
    for (const key of ['socket', 'connection']) {
      if (msg[key] !== null && typeof msg[key] === 'object') msg[key] = traced({ ...msg[key] }, key, log, labels)
    }
    value = traced(msg, 'msg', log, labels)
  }
  log.on = true
  let result
  try {
    result = describeValue(lib.isFinished(value), labels)
  } catch (err) {
    result = describeThrown(err, labels)
  }
  log.on = false
  return { result, log }
}

describe('property: isFinished() as on-finished 2.4.2', function () {
  it('on objects with any of the fields it reads, and on other values', function () {
    const value = fc.oneof(
      { weight: 9, arbitrary: plainMessage },
      { weight: 1, arbitrary: fc.constantFrom(null, undefined, 0, 123, '', 'string', true, false, Symbol('s'), 10n) }
    )
    check(
      fc.property(value, function (spec) {
        assert.deepStrictEqual(observeIsFinished(fork, spec), observeIsFinished(reference, spec))
      }),
      RUNS * 5
    )
  })
})

// --- scripts on EventEmitter messages and sockets -----------------------------

const als = new asyncHooks.AsyncLocalStorage()

// the types of the async resources made while `record.on` is set: an
// AsyncResource named after the listener, or the Immediate of a deferred one
const resources = { on: false, types: [] }
const hook = asyncHooks.createHook({
  init(asyncId, type) {
    if (resources.on && type !== 'PROMISE') resources.types.push(type)
  }
})

const messageShape = fc.oneof(
  // a response: writableEnded, and a writable socket
  fc.record({ writableEnded: fc.constant(false), socket: fc.constantFrom('A', null, 'absent', 'undefined') }),
  // a response from before writableEnded: finished only
  fc.record({ finished: fc.constant(false), socket: fc.constantFrom('A', null, 'absent', 'undefined') }),
  // a request: complete, readable, and a readable socket
  fc.record({ complete: fc.boolean(), readable: fc.constant(true), socket: fc.constantFrom('A', null, 'absent') }),
  // any fields, and a socket only as `connection`
  fc.record(
    {
      writableEnded: flag,
      finished: flag,
      complete: flag,
      upgrade: flag,
      readable: flag,
      socket: fc.constantFrom('A', 'B', null, 'absent', 'undefined', 'connection')
    },
    { requiredKeys: ['socket'] }
  )
)
const messageSpec = fc.record({ fields: messageShape, assignSocket: fc.boolean() })
const socketSpec = fc.record({ readable: flag, writable: flag }, { requiredKeys: [] })
const liveSocketSpec = fc.oneof(
  { weight: 3, arbitrary: fc.constant({ readable: true, writable: true }) },
  { weight: 1, arbitrary: socketSpec }
)

const step = fc.oneof(
  { weight: 4, arbitrary: fc.record({ op: fc.constant('listen'), named: fc.boolean(), reenter: fc.boolean() }) },
  { weight: 1, arbitrary: fc.constant({ op: 'isFinished' }) },
  {
    weight: 2,
    arbitrary: fc.record({
      op: fc.constant('set'),
      target: fc.constantFrom('msg', 'A', 'B'),
      key: fc.constantFrom('writableEnded', 'finished', 'complete', 'upgrade', 'readable', 'writable'),
      value: flag
    })
  },
  {
    weight: 5,
    arbitrary: fc.record({
      op: fc.constant('emit'),
      target: fc.constantFrom('msg', 'msg', 'A', 'A', 'B'),
      event: fc.constantFrom('end', 'finish', 'error', 'close', 'data'),
      arg: fc.constantFrom('none', 'error', 'value')
    })
  },
  {
    weight: 2,
    arbitrary: fc.record({
      op: fc.constant('assign'),
      socket: fc.constantFrom('A', 'B'),
      how: fc.constantFrom('set-emit', 'emit', 'set', 'assignSocket')
    })
  },
  {
    // a listener of the test's own that, the first time `event` is emitted
    // on `from`, emits `then` on `to`: on-finished's listener can then be
    // called from an emit() that started before it was removed
    weight: 1,
    arbitrary: fc.record({
      op: fc.constant('relay'),
      from: fc.constantFrom('msg', 'A', 'B'),
      event: fc.constantFrom('end', 'finish', 'error', 'close', 'newListener'),
      to: fc.constantFrom('msg', 'A', 'B'),
      then: fc.constantFrom('end', 'finish', 'close')
    })
  },
  { weight: 2, arbitrary: fc.constant({ op: 'tick' }) }
)
const script = fc.record({
  msg: messageSpec,
  A: liveSocketSpec,
  B: liveSocketSpec,
  steps: fc.array(step, { minLength: 1, maxLength: 14 })
})

// a function's `this`, as a listener sees it
function describeThis(self, labels) {
  if (self === null || self === undefined || labels.has(self)) return describeValue(self, labels)
  return 'object:' + (self.constructor ? self.constructor.name : '?')
}

// an emitter that logs every listener added to or removed from it
function emitter(name, fields, log, labels) {
  const target = new EventEmitter()
  Object.assign(target, fields)
  const proxy = traced(target, name, log, labels)
  target.on('removeListener', (event, fn) => log.push(['remove', name, event, fn.name, fn.length]))
  target.on('newListener', (event, fn) => log.push(['add', name, event, fn.name, fn.length]))
  return { proxy, target }
}

async function runScript(lib, spec) {
  const log: any = []
  const labels = new Map()
  const A = emitter('A', spec.A, log, labels)
  const B = emitter('B', spec.B, log, labels)
  const sockets = { A: A.proxy, B: B.proxy }
  const fields = { ...spec.msg.fields }
  const socket = fields.socket
  delete fields.socket
  if (socket === 'A' || socket === 'B') fields.socket = sockets[socket]
  if (socket === 'undefined') fields.socket = undefined
  if (socket === 'connection') fields.connection = sockets.A
  if (socket === null) fields.socket = null
  if (spec.msg.assignSocket) {
    // Node.js 0.8's ServerResponse: assignSocket() and no 'socket' event
    fields.assignSocket = function assignSocket(s) {
      this.socket = s
    }
  }
  const msg = emitter('msg', fields, log, labels)
  const objects = { msg: msg.proxy, A: A.proxy, B: B.proxy }

  let n = 0
  function listener(id, named, reenter) {
    function onDone(err, m) {
      log.push([
        'call',
        id,
        describeValue(err, labels),
        describeValue(m, labels),
        describeThis(this, labels),
        als.getStore()
      ])
      if (reenter) listen(id + '.r', !named, false)
    }
    // an anonymous listener (its name is ''): the AsyncResource is then
    // named 'bound-anonymous-fn'
    const anonymous = [
      function (err, m) {
        onDone.call(this, err, m)
      }
    ][0]
    return named ? onDone : anonymous
  }
  function listen(id, named, reenter) {
    resources.on = true
    resources.types = []
    let returned
    try {
      returned = describeValue(
        als.run(id, () => lib(objects.msg, listener(id, named, reenter))),
        labels
      )
    } catch (err) {
      returned = describeThrown(err, labels)
    } finally {
      resources.on = false
    }
    log.push(['listen', id, returned, resources.types.slice()])
  }

  hook.enable()
  log.on = true
  try {
    for (const s of spec.steps) {
      switch (s.op) {
        case 'listen':
          listen('L' + n++, s.named, s.reenter)
          break
        case 'isFinished':
          log.push(['isFinished', describeValue(lib.isFinished(objects.msg), labels)])
          break
        case 'set':
          objects[s.target][s.key] = s.value
          break
        case 'emit': {
          const args = s.arg === 'none' ? [] : [s.arg === 'error' ? new Error('e' + n) : 'v' + n]
          if (s.arg === 'error') labels.set(args[0], 'err:e' + n)
          try {
            log.push(['emit', s.target, s.event, objects[s.target].emit(s.event, ...args)])
          } catch (err) {
            log.push(['emit', s.target, s.event, describeThrown(err, labels)])
          }
          break
        }
        case 'assign': {
          const m = objects.msg
          const sock = sockets[s.socket]
          if (s.how === 'set' || s.how === 'set-emit') m.socket = sock
          if (s.how === 'emit' || s.how === 'set-emit') m.emit('socket', sock)
          if (s.how === 'assignSocket') {
            log.push(['assignSocket', typeof m.assignSocket === 'function' ? m.assignSocket(sock) : 'none'])
          }
          break
        }
        case 'relay': {
          let fired = false
          objects[s.from].on(s.event, function relay() {
            if (fired) return
            fired = true
            log.push(['relay', s.from, s.event, s.to, s.then, objects[s.to].emit(s.then)])
          })
          break
        }
        case 'tick':
          await tick()
          break
      }
    }
    await flush()
  } finally {
    log.on = false
    hook.disable()
  }

  const left = []
  for (const [name, { target }] of Object.entries({ msg, A, B })) {
    for (const event of EVENTS) {
      left.push([name, event, target.listeners(event).map((fn) => fn.name + '/' + fn.length)])
    }
  }
  return {
    log,
    left,
    attached: describeAttached(msg.target),
    assignSocket: describeValue((msg.target as any).assignSocket),
    keys: Reflect.ownKeys(msg.target).map(String)
  }
}

async function sameScript(spec) {
  const ours = await runScript(fork, spec)
  const theirs = await runScript(reference, spec)
  assert.deepStrictEqual(ours, theirs)
}

describe('property: onFinished() on EventEmitters as on-finished 2.4.2', function () {
  it('random scripts of listeners, events, sockets and fields', async function () {
    await check(fc.asyncProperty(script, sameScript), RUNS)
  })

  it('fixed scripts', async function () {
    const res = { fields: { writableEnded: false, socket: 'A' }, assignSocket: false }
    const req = { fields: { complete: false, readable: true, socket: 'A' }, assignSocket: false }
    const pending = { fields: { writableEnded: false, socket: null }, assignSocket: false }
    const old = { fields: { finished: false, socket: 'undefined' }, assignSocket: true }
    const live = { readable: true, writable: true }
    const L = (named = true, reenter = false) => ({ op: 'listen', named, reenter })
    const emit = (target, event, arg = 'none') => ({ op: 'emit', target, event, arg })
    const set = (target, key, value) => ({ op: 'set', target, key, value })
    const assign = (socket, how) => ({ op: 'assign', socket, how })
    const relay = (from, event, to, then) => ({ op: 'relay', from, event, to, then })
    const T = { op: 'tick' }
    const I = { op: 'isFinished' }
    const scripts = [
      // finish, then close
      [res, [L(), L(false), I, set('msg', 'writableEnded', true), emit('msg', 'finish'), I, emit('A', 'close'), L()]],
      // close before finish
      [res, [L(), emit('A', 'close'), set('A', 'writable', false), I, L(true, true)]],
      // socket error, and an error after the listeners are gone
      [res, [L(), L(), emit('A', 'error', 'error'), emit('A', 'error', 'error')]],
      [res, [L(), emit('A', 'error', 'value'), emit('A', 'error')]],
      // request end, request socket closed
      [req, [L(), emit('msg', 'end'), emit('msg', 'end'), L()]],
      [req, [L(false, true), emit('A', 'close'), T, L()]],
      // socket assigned later: by event, twice, and after finishing
      [pending, [L(), assign('A', 'set-emit'), emit('A', 'close')]],
      [pending, [L(), assign('A', 'set-emit'), assign('B', 'set-emit'), emit('B', 'close'), emit('A', 'close')]],
      [pending, [L(), emit('msg', 'finish'), assign('A', 'set-emit'), emit('A', 'close')]],
      // Node.js 0.8: socket undefined, assignSocket() and no 'socket' event
      [old, [L(), assign('A', 'assignSocket'), emit('A', 'error', 'error')]],
      [old, [L(), assign('A', 'assignSocket'), assign('A', 'emit'), emit('A', 'close')]],
      // assignSocket() again: the second socket is not listened to
      [old, [L(), assign('A', 'assignSocket'), assign('B', 'assignSocket'), emit('B', 'close'), emit('A', 'close')]],
      [
        { ...old, assignSocket: false },
        [L(), assign('A', 'assignSocket'), assign('A', 'set-emit'), emit('A', 'close')]
      ],
      // socket reuse: the first message's listeners are off the socket
      [res, [L(), emit('msg', 'finish'), emit('A', 'close'), L(), T, L()]],
      // listeners queued on one message share one attachment
      [res, [L(), L(), L(false), L(true, true), emit('msg', 'finish'), L(), emit('msg', 'finish')]],
      // finished, before any listener
      [{ fields: { writableEnded: true, socket: 'A' }, assignSocket: false }, [L(), L(false, true), T, L()]],
      [{ fields: { upgrade: true, complete: false, socket: 'A' }, assignSocket: false }, [L()]],
      [{ fields: { socket: 'connection', complete: false, readable: true }, assignSocket: false }, [L(), I]],
      // the socket's 'close' makes the message finish while the socket's
      // emit() still holds on-finished's listener, removed meanwhile: it is
      // called after all, finds the queue gone (or a new attachment that is
      // not its own), and does nothing
      [res, [relay('A', 'close', 'msg', 'finish'), L(), emit('A', 'close')]],
      [res, [relay('A', 'close', 'msg', 'finish'), L(true, true), emit('A', 'close'), emit('A', 'close')]],
      // a 'newListener' listener that finishes the message while on-finished
      // adds its listeners: onFinished() throws
      [res, [relay('A', 'newListener', 'msg', 'finish'), L(), L()]],
      [res, [relay('A', 'newListener', 'A', 'close'), L(), L()]]
    ]
    for (const [msg, steps] of scripts) {
      await sameScript({ msg, A: live, B: live, steps })
    }
  })
})

// --- real HTTP servers and sockets --------------------------------------------

const MODULE_LISTENERS = new Set(['onevent', 'onSocket'])

function realContext(lib, sc) {
  const ctx = {
    lib,
    sc,
    log: [],
    labels: new Map(),
    watched: [],
    clients: [],
    ids: 0,
    // record the listeners the module adds to and removes from an emitter
    watch(emitter, name) {
      if (ctx.watched.some((w) => w.emitter === emitter)) return
      ctx.labels.set(emitter, name)
      ctx.watched.push({ emitter, name })
      emitter.on('newListener', (event, fn) => {
        if (MODULE_LISTENERS.has(fn.name)) ctx.log.push(['add', name, event, fn.name, fn.length])
      })
      emitter.on('removeListener', (event, fn) => {
        if (MODULE_LISTENERS.has(fn.name)) ctx.log.push(['remove', name, event, fn.name, fn.length])
      })
    },
    // watch a message, its socket now, and the socket it is given later
    watchMessage(msg, name) {
      ctx.watch(msg, name)
      if (msg.socket) ctx.watch(msg.socket, name + '.socket')
      msg.on('socket', (socket) => ctx.watch(socket, name + '.socket'))
    },
    isFinished(msg, when) {
      ctx.log.push(['isFinished', when, ctx.labels.get(msg), ctx.lib.isFinished(msg)])
    },
    // the listeners from the spec; the first adds one more from its callback
    listen(msg) {
      for (let i = 0; i < sc.listeners; i++) ctx.listenOne(msg, sc.nested && i === 0)
    },
    listenOne(msg, nested) {
      const id = 'L' + ctx.ids++
      const returned = als.run(id, () =>
        lib(msg, function onDone(err, m) {
          ctx.log.push(['call', id, describeValue(err), m === msg, this === null, als.getStore()])
          if (nested) ctx.listenOne(msg, false)
        })
      )
      ctx.log.push(['listen', id, returned === msg])
    },
    late(msg) {
      if (sc.late) ctx.listenOne(msg, false)
    },
    client(port, text) {
      const socket = net.connect(port, '127.0.0.1')
      ctx.clients.push(socket)
      socket.on('error', () => {})
      socket.resume()
      if (text) socket.write(text)
      return socket
    }
  }
  return ctx
}

function once(emitter, event) {
  return new Promise<any>((resolve) => emitter.once(event, (...args) => resolve(args)))
}

function closed(socket) {
  return socket.destroyed && socket.closed ? Promise.resolve() : once(socket, 'close')
}

const GET = 'GET / HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n'
const CHUNKED = 'GET / HTTP/1.1\r\nHost: localhost\r\nTransfer-Encoding: chunked\r\n\r\n'

// each scenario takes the server, its port and the context, and leaves the
// server's sockets closed
const SCENARIOS = {
  // the response ends, then the client closes the connection
  async 'finish-close'(server, port, ctx) {
    const request = once(server, 'request')
    const client = ctx.client(port, GET)
    const [req, res] = await request
    const msg = ctx.sc.target === 'req' ? req : res
    const socket = req.socket
    ctx.watchMessage(msg, ctx.sc.target)
    ctx.isFinished(msg, 'start')
    ctx.listen(msg)
    req.resume()
    res.end('ok')
    await once(res, 'finish')
    await tick()
    ctx.isFinished(msg, 'finished')
    ctx.late(msg)
    client.end()
    await closed(socket)
    await flush()
    ctx.isFinished(msg, 'closed')
  },

  // the client closes the connection before the response ends
  async 'close-before-finish'(server, port, ctx) {
    const request = once(server, 'request')
    const client = ctx.client(port, CHUNKED)
    const [req, res] = await request
    const msg = ctx.sc.target === 'req' ? req : res
    const socket = req.socket
    ctx.watchMessage(msg, ctx.sc.target)
    ctx.listen(msg)
    ctx.isFinished(msg, 'open')
    client.destroy()
    await closed(socket)
    await flush()
    ctx.isFinished(msg, 'closed')
    ctx.late(msg)
    await flush()
  },

  // a framing error in the request body: the socket errors
  async error(server, port, ctx) {
    const request = once(server, 'request')
    const client = ctx.client(port, CHUNKED)
    const [req, res] = await request
    const msg = ctx.sc.target === 'req' ? req : res
    const socket = req.socket
    ctx.watchMessage(msg, ctx.sc.target)
    ctx.listen(msg)
    client.write('W')
    await closed(socket)
    await flush()
    ctx.isFinished(msg, 'closed')
    ctx.late(msg)
    await flush()
  },

  // two requests one after the other on one keep-alive connection
  async 'keep-alive'(server, port, ctx) {
    let request = once(server, 'request')
    const client = ctx.client(port, GET)
    const [req1, res1] = await request
    const socket = req1.socket
    const first = ctx.sc.target === 'req' ? req1 : res1
    ctx.watchMessage(first, 'first')
    ctx.listen(first)
    req1.resume()
    res1.end('one')
    await once(res1, 'finish')
    await tick()
    ctx.isFinished(first, 'finished')
    request = once(server, 'request')
    client.write(GET)
    const [req2, res2] = await request
    const second = ctx.sc.target === 'req' ? req2 : res2
    ctx.log.push(['same socket', req2.socket === socket])
    ctx.watchMessage(second, 'second')
    ctx.isFinished(second, 'start')
    ctx.listen(second)
    ctx.late(first)
    req2.resume()
    res2.end('two')
    await once(res2, 'finish')
    await tick()
    ctx.isFinished(second, 'finished')
    client.end()
    await closed(socket)
    await flush()
  },

  // two requests written at once: the second response waits for the socket
  async pipelined(server, port, ctx) {
    const requests = []
    const both = new Promise<void>((resolve) => {
      server.on('request', function onRequest(req, res) {
        requests.push([req, res])
        if (requests.length === 2) {
          server.removeListener('request', onRequest)
          resolve()
        }
      })
    })
    const client = ctx.client(port, GET + GET)
    await both
    const [[req1, res1], [req2, res2]] = requests
    const socket = req1.socket
    const target = ctx.sc.target === 'req' ? [req1, req2] : [res1, res2]
    ctx.watchMessage(target[0], 'first')
    ctx.watchMessage(target[1], 'second')
    ctx.log.push(['second has socket', Boolean(res2.socket)])
    ctx.isFinished(target[1], 'start')
    ctx.listen(target[1])
    ctx.listen(target[0])
    req1.resume()
    req2.resume()
    res1.end('one')
    await once(res1, 'finish')
    await tick()
    ctx.isFinished(target[1], 'first finished')
    res2.end('two')
    await once(res2, 'finish')
    await tick()
    ctx.late(target[1])
    client.end()
    await closed(socket)
    await flush()
  },

  // the listeners are added after the message finished
  async 'after-finish'(server, port, ctx) {
    const request = once(server, 'request')
    const client = ctx.client(port, GET)
    const [req, res] = await request
    const msg = ctx.sc.target === 'req' ? req : res
    const socket = req.socket
    ctx.watchMessage(msg, ctx.sc.target)
    req.resume()
    res.end('ok')
    await once(res, 'finish')
    if (ctx.sc.target === 'req' && !req.readableEnded) await once(req, 'end')
    ctx.isFinished(msg, 'finished')
    ctx.listen(msg)
    await flush()
    client.end()
    await closed(socket)
    await flush()
  },

  // the socket is destroyed before any listener
  async destroyed(server, port, ctx) {
    const request = once(server, 'request')
    const client = ctx.client(port, CHUNKED)
    const [req, res] = await request
    const msg = ctx.sc.target === 'req' ? req : res
    const socket = req.socket
    ctx.watchMessage(msg, ctx.sc.target)
    client.destroy()
    await closed(socket)
    ctx.isFinished(msg, 'destroyed')
    ctx.listen(msg)
    await flush()
  },

  // an Upgrade request: finished at once
  async upgrade(server, port, ctx) {
    const upgrade = once(server, 'upgrade')
    const client = ctx.client(port, 'GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: raw\r\n\r\n')
    const [req, socket] = await upgrade
    ctx.watchMessage(req, 'req')
    ctx.isFinished(req, 'upgrade')
    ctx.listen(req)
    await flush()
    client.destroy()
    socket.destroy()
    await closed(socket)
    await flush()
  },

  // a CONNECT request: finished at once
  async connect(server, port, ctx) {
    const connect = once(server, 'connect')
    const client = ctx.client(port, 'CONNECT 127.0.0.1:80 HTTP/1.1\r\nHost: 127.0.0.1:80\r\n\r\n')
    const [req, socket] = await connect
    ctx.watchMessage(req, 'req')
    ctx.isFinished(req, 'connect')
    ctx.listen(req)
    await flush()
    client.destroy()
    socket.destroy()
    await closed(socket)
    await flush()
  },

  // the client's request (no socket yet) and its response
  async client(server, port, ctx) {
    server.once('request', (req, res) => {
      req.resume()
      res.end('ok')
    })
    const clientReq = http.request({ host: '127.0.0.1', port, agent: false })
    clientReq.on('error', () => {})
    const response = once(clientReq, 'response')
    if (ctx.sc.target === 'req') {
      ctx.watchMessage(clientReq, 'req')
      ctx.isFinished(clientReq, 'start')
      ctx.listen(clientReq)
    }
    clientReq.end()
    const [res] = await response
    const socket = res.socket
    if (ctx.sc.target === 'res') {
      ctx.watchMessage(res, 'res')
      ctx.isFinished(res, 'start')
      ctx.listen(res)
    }
    res.resume()
    await once(res, 'end')
    await closed(socket)
    await flush()
    ctx.isFinished(ctx.sc.target === 'req' ? clientReq : res, 'closed')
    ctx.late(ctx.sc.target === 'req' ? clientReq : res)
    await flush()
  }
}

async function realRun(lib, sc) {
  const ctx = realContext(lib, sc)
  const server = http.createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await SCENARIOS[sc.kind](server, (server.address() as AddressInfo).port, ctx)
  } finally {
    for (const socket of ctx.clients) socket.destroy()
    server.closeAllConnections()
    await new Promise<any>((resolve) => server.close(resolve))
  }
  // the module's listeners left on each message and socket, by event
  const left = ctx.watched.map(({ emitter, name }) => [
    name,
    EVENTS.map((event) => [event, emitter.listeners(event).filter((fn) => MODULE_LISTENERS.has(fn.name)).length]),
    describeAttached(emitter)
  ])
  return { log: ctx.log, left }
}

async function sameReal(sc) {
  const ours = await realRun(fork, sc)
  const theirs = await realRun(reference, sc)
  assert.deepStrictEqual(ours, theirs)
}

const realScenario = fc.record({
  kind: fc.constantFrom(...Object.keys(SCENARIOS)),
  target: fc.constantFrom('req', 'res'),
  listeners: fc.integer({ min: 1, max: 3 }),
  nested: fc.boolean(),
  late: fc.boolean()
})

describe('property: onFinished() on real requests and responses as on-finished 2.4.2', function () {
  it('every scenario, for requests and responses', async function () {
    for (const kind of Object.keys(SCENARIOS)) {
      for (const target of ['req', 'res']) {
        await sameReal({ kind, target, listeners: 1, nested: false, late: false })
        await sameReal({ kind, target, listeners: 3, nested: true, late: true })
      }
    }
  })

  it('random listener plans', async function () {
    await check(fc.asyncProperty(realScenario, sameReal), REAL_RUNS)
  })
})

describe('property: what `import` sees, as on-finished 2.4.2', function () {
  // Node's own import, in a child process: the names it lists come from
  // cjs-module-lexer reading the compiled file, so an `__esModule` marker or
  // an export it can't see changes them
  it('the same names, and default is module.exports', function () {
    const script = [
      "import { createRequire } from 'node:module'",
      "import { pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      'const [ours, theirs] = process.argv.slice(1)',
      'const a = await import(pathToFileURL(ours).href)',
      'const b = await import(pathToFileURL(theirs).href)',
      'console.log(JSON.stringify({ ours: Object.keys(a), theirs: Object.keys(b), same: a.default === require(ours) }))'
    ].join('\n')
    const out = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          script,
          require.resolve('../../lib/on-finished'),
          require.resolve('on-finished-2.4.2')
        ],
        { encoding: 'utf8' }
      )
    )
    assert.deepStrictEqual(out.ours, out.theirs)
    assert.strictEqual(out.same, true)
  })
})
