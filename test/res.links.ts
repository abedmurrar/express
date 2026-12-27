import express from '..'
import request from 'supertest'

describe('res', function () {
  describe('.links(obj)', function () {
    it('should set Link header field', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.links({
          next: 'http://api.example.com/users?page=2',
          last: 'http://api.example.com/users?page=5'
        })
        res.end()
      })

      request(app)
        .get('/')
        .expect(
          'Link',
          '<http://api.example.com/users?page=2>; rel="next", <http://api.example.com/users?page=5>; rel="last"'
        )
        .expect(200, done)
    })

    it('should set Link header field for multiple calls', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.links({
          next: 'http://api.example.com/users?page=2',
          last: 'http://api.example.com/users?page=5'
        })

        res.links({
          prev: 'http://api.example.com/users?page=1'
        })

        res.end()
      })

      request(app)
        .get('/')
        .expect(
          'Link',
          '<http://api.example.com/users?page=2>; rel="next", <http://api.example.com/users?page=5>; rel="last", <http://api.example.com/users?page=1>; rel="prev"'
        )
        .expect(200, done)
    })

    it('should set multiple links for single rel', function (done) {
      const app = express()

      app.use(function (req, res) {
        res.links({
          next: 'http://api.example.com/users?page=2',
          last: ['http://api.example.com/users?page=5', 'http://api.example.com/users?page=1']
        })

        res.end()
      })

      request(app)
        .get('/')
        .expect(
          'Link',
          '<http://api.example.com/users?page=2>; rel="next", <http://api.example.com/users?page=5>; rel="last", <http://api.example.com/users?page=1>; rel="last"'
        )
        .expect(200, done)
    })
  })

  // 6.x (upstream PR #2738; MIGRATING-6.md)
  describe('.links(array)', function () {
    function linked(calls, preset?) {
      const app = express()
      app.use(function (req, res) {
        if (preset) res.set('Link', preset)
        calls.forEach(function (links) {
          res.links(links)
        })
        res.end()
      })
      return request(app).get('/')
    }

    it('should set Link header field from link objects', function (done) {
      linked([
        [
          {
            href: 'http://api.example.com/users?page=2',
            rel: 'next',
            title: 'next chapter',
            type: 'text/plain;charset=UTF-8'
          },
          { href: 'http://api.example.com/users?page=5', rel: 'last', title: 'the grand finale', type: 'video/webm' }
        ]
      ])
        .expect(
          'Link',
          '<http://api.example.com/users?page=2>; rel="next"; title="next chapter"; type="text/plain;charset=UTF-8", ' +
            '<http://api.example.com/users?page=5>; rel="last"; title="the grand finale"; type="video/webm"'
        )
        .expect(200, done)
    })

    it('should put href first, then the other parameters in order', function (done) {
      linked([[{ rel: 'next', title: 'two', href: '/2', hreflang: 'en' }]])
        .expect('Link', '</2>; rel="next"; title="two"; hreflang="en"')
        .expect(200, done)
    })

    it('should send a link with only an href', function (done) {
      linked([[{ href: '/2' }]])
        .expect('Link', '</2>')
        .expect(200, done)
    })

    it('should escape quotes and backslashes in parameter values', function (done) {
      linked([[{ href: '/2', rel: 'next', title: 'say "hi" \\ bye' }]])
        .expect('Link', '</2>; rel="next"; title="say \\"hi\\" \\\\ bye"')
        .expect(200, done)
    })

    it('should send an extended value, such as title*, as it is', function (done) {
      linked([[{ href: '/2', rel: 'next', 'title*': "UTF-8'de'n%c3%a4chstes%20Kapitel" }]])
        .expect('Link', '</2>; rel="next"; title*=UTF-8\'de\'n%c3%a4chstes%20Kapitel')
        .expect(200, done)
    })

    it('should leave out a parameter whose value is undefined', function (done) {
      linked([[{ href: '/2', rel: 'next', title: undefined }]])
        .expect('Link', '</2>; rel="next"')
        .expect(200, done)
    })

    it('should leave out an entry without a URL', function (done) {
      linked([
        [null, undefined, false, '/1', { rel: 'prev', href: undefined }, { href: null }, { href: '/2', rel: 'next' }]
      ])
        .expect('Link', '</2>; rel="next"')
        .expect(200, done)
    })

    it('should add to a Link header set by an earlier call or by res.set', function (done) {
      linked([{ prev: '/1' }, [{ href: '/2', rel: 'next' }]], '</0>; rel="first"')
        .expect('Link', '</0>; rel="first", </1>; rel="prev", </2>; rel="next"')
        .expect(200, done)
    })

    it('should leave the header alone for an empty array', function (done) {
      linked([[]], '</0>; rel="first"').expect('Link', '</0>; rel="first"').expect(200, done)
    })

    it('should not set a Link header for an empty array on a fresh response', function (done) {
      linked([[]])
        .expect(function (res) {
          if ('link' in res.headers) throw new Error('unexpected Link header: ' + res.headers.link)
        })
        .expect(200, done)
    })
  })
})
