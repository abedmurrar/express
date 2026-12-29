// autocannon waits for the body that a HEAD answer's Content-Length announces, and
// none comes. http-parser-js reads no body when this callback returns true.
const { HTTPParser } = require(require.resolve('http-parser-js', { paths: [require.resolve('autocannon')] }))

module.exports = function answersHaveNoBody(client) {
  // autocannon sets its callbacks right after this function returns
  process.nextTick(() => {
    const onHeaders = client.parser[HTTPParser.kOnHeadersComplete]
    client.parser[HTTPParser.kOnHeadersComplete] = function (info) {
      onHeaders.call(this, info)
      return true
    }
  })
}
