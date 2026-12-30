'use strict'

// Wraps `parse` or `unescape` of Node's querystring before or after Express is
// loaded, then prints how often the wrapper ran for a handler that reads
// `req.query` twice. Arguments: the Express to load, the function, and "before"
// or "after".

const querystring = require('node:querystring')

const [, , dir, name, when] = process.argv
const original = querystring[name]
let calls = 0

function wrap() {
  querystring[name] = function (...args) {
    calls++
    return original.apply(this, args)
  }
}

if (when === 'before') wrap()
const express = require(dir)
if (when === 'after') wrap()

const app = express()
app.get('/', (req, res) => void res.json([req.query, req.query]))

const server = app.listen(0, '127.0.0.1', async () => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/?a=%41&b=2`)
  console.log(JSON.stringify({ calls, body: await res.json() }))
  server.close()
  server.closeAllConnections()
})
