// Throwaway preload: every node:http server hands each request to its listener from a setImmediate of its own
const http = require('node:http'); const { createServer } = http
http.createServer = function (options, listener) {
  if (typeof options === 'function') { listener = options; options = {} }
  return createServer.call(http, options, (req, res) => { setImmediate(listener, req, res) })
}
