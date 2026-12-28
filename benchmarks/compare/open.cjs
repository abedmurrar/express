'use strict'

// Throwaway: loaded by mocha with --require. When the process is still running
// after 90 seconds, it writes what keeps it open, and in which test that began.

const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const net = require('node:net')

let current = 'before the first test'
const born = new WeakMap()

for (const [proto, name] of [
  [net.Socket.prototype, 'connect'],
  [net.Server.prototype, 'listen']
]) {
  const original = proto[name]
  proto[name] = function (...args) {
    if (!born.has(this)) born.set(this, current)
    return original.apply(this, args)
  }
}

net.Server.prototype.emit = function (event, ...args) {
  if (event === 'connection') born.set(args[0], current)
  return EventEmitter.prototype.emit.call(this, event, ...args)
}

exports.mochaHooks = {
  beforeEach() {
    current = `${this.currentTest.file.split('/').pop()}: ${this.currentTest.fullTitle()}`
  }
}

function pick(from, names) {
  return Object.fromEntries(names.map((name) => [name, from[name]]).filter(([, value]) => value !== undefined))
}

const STREAM = ['destroyed', 'closed', 'readableEnded', 'readableFlowing', 'readableLength', 'writableEnded']
const WRITES = ['writableFinished', 'writableLength']

function describe(handle) {
  const out = { type: handle.constructor.name, test: born.get(handle) }
  if (handle instanceof net.Server) return { ...out, address: handle.address(), connections: handle._connections }
  if (!(handle instanceof net.Socket)) return out
  Object.assign(
    out,
    { side: handle.server ? 'server' : 'client' },
    pick(handle, ['localPort', 'remotePort', 'connecting', 'readyState', 'timeout', 'bytesRead', 'bytesWritten']),
    pick(handle, STREAM),
    pick(handle, WRITES)
  )
  const message = handle._httpMessage
  if (message)
    out.message = {
      type: message.constructor.name,
      ...pick(message, ['method', 'path', 'statusCode', 'headersSent', 'shouldKeepAlive', '_last', '_header']),
      ...pick(message, ['destroyed', 'writableEnded', ...WRITES])
    }
  const incoming = handle.parser?.incoming
  if (incoming)
    out.incoming = pick(incoming, ['method', 'url', 'statusCode', 'complete', 'rawHeaders', '_dumped', ...STREAM])
  return out
}

setTimeout(() => {
  const open = { resources: process.getActiveResourcesInfo(), handles: process._getActiveHandles().map(describe) }
  fs.writeFileSync(process.env.OPEN_OUT, JSON.stringify({ last: current, ...open }, null, 1))
  process.exit(99)
}, Number(process.env.OPEN_AFTER || 90_000)).unref()
