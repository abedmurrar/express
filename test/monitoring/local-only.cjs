'use strict'

// Loaded first (`node -r`): refuses every connection that isn't to this
// machine, so no tool can send anything to its vendor.

const dgram = require('node:dgram')
const net = require('node:net')

const LOCAL = new Set([undefined, 'localhost', '127.0.0.1', '::1'])
const connect = net.Socket.prototype.connect

net.Socket.prototype.connect = function (...args) {
  // net.connect() passes its arguments on as one array, already normalized
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  const host = typeof first === 'object' ? first.host : typeof args[1] === 'string' ? args[1] : undefined
  if (LOCAL.has(host)) return connect.apply(this, args)
  process.nextTick(() => this.destroy(new Error('not a local connection: ' + host)))
  return this
}

dgram.Socket.prototype.send = function (...args) {
  const callback = args.at(-1)
  if (typeof callback === 'function') process.nextTick(callback)
}
