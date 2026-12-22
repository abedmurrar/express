const assert = require('assert')
const Buffer = require('node:buffer').Buffer
const etag = require('../../lib/etag')
const fs = require('fs')

// a fixed 5 KB body instead of seedrandom, as upstream's #68 did
const str5kb = 'beep boop\n'.repeat(512)
const buf5kb = Buffer.from(str5kb)

describe('etag(entity)', function () {
  it('should require an entity', function () {
    assert.throws(etag.bind(), /argument entity is required/)
  })

  it('should reject number entities', function () {
    assert.throws(etag.bind(null, 4), /argument entity must be/)
  })

  describe('when "entity" is a string', function () {
    it('should generate a strong ETag', function () {
      assert.equal(etag('beep boop'), '"9~kOpojiddWAVnMlAySStZe8dyIcYkk-djMLhd3aGR73w"')
    })

    it('should work containing Unicode', function () {
      assert.equal(etag('论'), '"3~x8ziQE-YlDcTOdm8SeUCOgGhK60yyXFdum_Oy6-gH-g"')
      assert.equal(etag('论', { weak: true }), 'W/"3~x8ziQE-YlDcTOdm8SeUCOgGhK60yyXFdum_Oy6-gH-g"')
    })

    it('should work for empty string', function () {
      assert.equal(etag(''), '"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"')
    })
  })

  describe('when "entity" is a Buffer', function () {
    it('should generate a strong ETag', function () {
      assert.equal(etag(Buffer.from([1, 2, 3])), '"3~A5BYxvLAy0ksUzsKTRTvd8wPeKvMztUofYShogEc-4E"')
    })

    it('should work for empty Buffer', function () {
      assert.equal(etag(Buffer.alloc(0)), '"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"')
    })
  })

  describe('when "entity" is a fs.Stats', function () {
    it('should generate a weak ETag', function () {
      assert.ok(isweak(etag(fs.statSync(__filename))))
    })

    it('should generate consistently', function () {
      assert.equal(etag(fs.statSync(__filename)), etag(fs.statSync(__filename)))
    })
  })

  describe('when "entity" looks like a stats object', function () {
    it('should generate a weak ETag', function () {
      const fakeStat = {
        ctime: new Date('2014-09-01T14:52:07Z'),
        mtime: new Date('2014-09-01T14:52:07Z'),
        ino: 0,
        size: 3027
      }
      assert.equal(etag(fakeStat), 'W/"2uj~190or76eo"')
    })
  })

  describe('with "weak" option', function () {
    describe('when "false"', function () {
      it('should generate a strong ETag for a string', function () {
        assert.equal(etag('', { weak: false }), '"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"')
        assert.equal(etag('beep boop', { weak: false }), '"9~kOpojiddWAVnMlAySStZe8dyIcYkk-djMLhd3aGR73w"')
        assert.equal(etag(str5kb, { weak: false }), '"500~5LnbD3U9_YHDcyuPVi5-ICAvez7H2P0q8c7w8MgyK1c"')
      })

      it('should generate a strong ETag for a Buffer', function () {
        assert.equal(etag(Buffer.alloc(0), { weak: false }), '"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"')
        assert.equal(etag(Buffer.from([1, 2, 3]), { weak: false }), '"3~A5BYxvLAy0ksUzsKTRTvd8wPeKvMztUofYShogEc-4E"')
        assert.equal(etag(buf5kb, { weak: false }), '"500~5LnbD3U9_YHDcyuPVi5-ICAvez7H2P0q8c7w8MgyK1c"')
      })

      it('should generate a strong ETag for fs.Stats', function () {
        assert.ok(!isweak(etag(fs.statSync(__filename), { weak: false })))
      })
    })

    describe('when "true"', function () {
      it('should generate a weak ETag for a string', function () {
        assert.equal(etag('', { weak: true }), 'W/"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"')
        assert.equal(etag('beep boop', { weak: true }), 'W/"9~kOpojiddWAVnMlAySStZe8dyIcYkk-djMLhd3aGR73w"')
        assert.equal(etag(str5kb, { weak: true }), 'W/"500~5LnbD3U9_YHDcyuPVi5-ICAvez7H2P0q8c7w8MgyK1c"')
      })

      it('should generate a weak ETag for a Buffer', function () {
        assert.equal(etag(Buffer.alloc(0), { weak: true }), 'W/"0~47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"')
        assert.equal(etag(Buffer.from([1, 2, 3]), { weak: true }), 'W/"3~A5BYxvLAy0ksUzsKTRTvd8wPeKvMztUofYShogEc-4E"')
        assert.equal(etag(buf5kb, { weak: true }), 'W/"500~5LnbD3U9_YHDcyuPVi5-ICAvez7H2P0q8c7w8MgyK1c"')
      })

      it('should generate a weak ETag for fs.Stats', function () {
        assert.ok(isweak(etag(fs.statSync(__filename), { weak: true })))
      })

      it('should generate different ETags for different strings', function () {
        assert.notEqual(etag('plumless', { weak: true }), etag('buckeroo', { weak: true }))
      })
    })
  })
})

function isweak(etag) {
  const weak = /^(W\/|)"([^"]+)"/.exec(etag)

  if (weak === null) {
    throw new Error('invalid ETag: ' + etag)
  }

  return weak[1] === 'W/'
}
