'use strict'

const http = require('node:http')

// Not the framework's: the date and the connection change from run to run, and
// the fork's 6.x sends no X-Powered-By.
const LEFT_OUT = ['date', 'connection', 'keep-alive', 'x-powered-by']

/**
 * Sends requests to a server of this machine, one at a time, and returns what
 * came back as lines to compare. A request is `'GET /path'`, or an array of
 * that, a body (an object is sent as JSON) and headers.
 */
module.exports = async function requests(port, list) {
  const lines = []
  for (const item of list) {
    const [line, body, headers] = Array.isArray(item) ? item : [item]
    const [method, path] = line.split(' ')
    const res = await fetchRaw(port, method, path, body, headers)
    for (const name of LEFT_OUT) delete res.headers[name]
    lines.push([line, res.status, JSON.stringify(res.headers), res.body].join(' | '))
  }
  return lines
}

function fetchRaw(port, method, path, body, headers) {
  const type = body === undefined ? {} : { 'content-type': 'application/json' }
  return new Promise((resolve, reject) => {
    http
      .request({ host: '127.0.0.1', port, method, path, agent: false, headers: { ...type, ...headers } }, (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          text += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
        res.on('error', reject)
      })
      .on('error', reject)
      .end(typeof body === 'object' ? JSON.stringify(body) : body)
  })
}
