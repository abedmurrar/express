// Throwaway preload: as defer.cjs, but a request from the same connection as the last one, with none waiting, goes on at once
const http = require('node:http'); const { createServer } = http
http.createServer = function (options, listener) {
  if (typeof options === 'function') { listener = options; options = {} }
  let last; let waiting = 0
  const run = (req, res) => { waiting--; listener(req, res) }
  return createServer.call(http, options, (req, res) => {
    if (waiting === 0 && req.socket === last) { listener(req, res); return }
    last = req.socket; waiting++; setImmediate(run, req, res)
  })
}
