import express from '../'
import request from 'supertest'

describe('throw after .end()', function () {
  it('should fail gracefully', function (done) {
    const app = express()

    app.get('/', function (req, res) {
      res.end('yay')
      throw new Error('boom')
    })

    request(app).get('/').expect('yay').expect(200, done)
  })
})
