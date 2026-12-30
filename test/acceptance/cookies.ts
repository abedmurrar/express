import app from '../../examples/cookies'
import request from 'supertest'
import * as utils from '../support/utils'

describe('cookies', function () {
  describe('GET /', function () {
    it('should have a form', function (done) {
      request(app).get('/').expect(/<form/, done)
    })

    it('should respond with no cookies', function (done) {
      request(app).get('/').expect(utils.shouldNotHaveHeader('Set-Cookie')).expect(200, done)
    })

    it('should respond to cookie', function (done) {
      request(app)
        .post('/')
        .type('urlencoded')
        .send({ remember: 1 })
        .expect(302, function (err, res) {
          if (err) return done(err)
          request(app)
            .get('/')
            .set('Cookie', res.headers['set-cookie'][0])
            .expect(200, /Remembered/, done)
        })
    })
  })

  describe('GET /forget', function () {
    it('should clear cookie', function (done) {
      request(app)
        .post('/')
        .type('urlencoded')
        .send({ remember: 1 })
        .expect(302, function (err, res) {
          if (err) return done(err)
          request(app)
            .get('/forget')
            .set('Cookie', res.headers['set-cookie'][0])
            .set('Referrer', 'http://example.com/')
            .expect('Set-Cookie', /remember=;/)
            .expect('Location', '/')
            .expect(302, done)
        })
    })
  })

  describe('POST /', function () {
    it('should set a cookie', function (done) {
      request(app)
        .post('/')
        .type('urlencoded')
        .send({ remember: 1 })
        .set('Referrer', 'http://example.com/')
        .expect('Set-Cookie', /remember=1; .*HttpOnly; SameSite=Lax/)
        .expect('Location', '/')
        .expect(302, done)
    })

    it('should no set cookie w/o reminder', function (done) {
      request(app).post('/').send({}).expect(utils.shouldNotHaveHeader('Set-Cookie')).expect(302, done)
    })
  })
})
