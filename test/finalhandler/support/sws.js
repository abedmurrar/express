const { Writable } = require('node:stream')

// A writable stream that takes a second for each chunk (finalhandler 2.1.1's
// test helper, as a class).
class SlowWriteStream extends Writable {
  _write(chunk, encoding, callback) {
    setTimeout(callback, 1000)
  }
}

module.exports = SlowWriteStream
