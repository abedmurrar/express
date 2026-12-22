import assert from 'node:assert'

import bodyParser from '../../lib/body-parser'

describe('bodyParser()', function () {
  it('should throw an error', function () {
    assert.throws(bodyParser, /bodyParser\(\) generic has been split/)
  })
})
