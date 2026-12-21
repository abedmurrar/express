'use strict'

// Not from upstream. lib/charset decodes request bodies for our body-parser
// and raw-body with Node.js's TextDecoder, in place of iconv-lite. It must
// give exactly TextDecoder's result for every label TextDecoder has, whole
// or in any number of chunks, except for the `utf-16` label, where a
// big-endian byte-order mark picks big-endian (TextDecoder always reads it
// little-endian). docs/fork/differences.md lists how this differs from
// iconv-lite.

const assert = require('node:assert')
const { Buffer } = require('node:buffer')
const fc = require('fast-check')
const charset = require('../lib/charset')
const { check } = require('./property/support')

// labels as they come in Content-Type headers, in any case and with spaces
const LABELS = [
  'utf-8',
  'UTF-8',
  ' utf8 ',
  'utf-16le',
  'utf-16be',
  'ucs-2',
  'iso-8859-1',
  'latin1',
  'us-ascii',
  'iso-8859-2',
  'iso-8859-15',
  'windows-1250',
  'windows-1251',
  'windows-1252',
  'koi8-r',
  'koi8-u',
  'macintosh',
  'shift_jis',
  'euc-jp',
  'iso-2022-jp',
  'gbk',
  'gb18030',
  'big5',
  'euc-kr'
]

const UNSUPPORTED = [
  'utf-32',
  'utf-7',
  'cp437',
  'binary',
  'hex',
  'base64',
  'x-bogus',
  '',
  'utf16',
  'iso-2022-kr',
  'replacement'
]

const bytes = fc.uint8Array({ maxLength: 64 })

// cut points: the body in that many chunks, split at those offsets
function chunks(buf, cuts) {
  const points = [...new Set(cuts.map((c) => c % (buf.length + 1)))].sort((a, b) => a - b)
  const out = []
  let start = 0
  for (const p of points) {
    out.push(buf.subarray(start, p))
    start = p
  }
  out.push(buf.subarray(start))
  return out
}

function streamed(label, parts) {
  const decoder = charset.getDecoder(label)
  let str = ''
  for (const part of parts) str += decoder.write(part)
  return str + decoder.end()
}

describe('charset', function () {
  describe('decode(buf, label)', function () {
    it("gives TextDecoder's result for every label it has", function () {
      check(
        fc.property(fc.constantFrom(...LABELS), bytes, function (label, buf) {
          assert.strictEqual(charset.decode(buf, label), new TextDecoder(label).decode(buf))
        })
      )
    })

    it('gives the same result streamed in any chunks', function () {
      check(
        fc.property(
          fc.constantFrom(...LABELS, 'utf-16', 'UTF-16 '),
          bytes,
          fc.array(fc.nat(), { maxLength: 6 }),
          function (label, buf, cuts) {
            assert.strictEqual(streamed(label, chunks(buf, cuts)), charset.decode(buf, label))
          }
        )
      )
    })

    it('throws a RangeError for a charset TextDecoder has not', function () {
      for (const label of UNSUPPORTED) {
        assert.throws(() => charset.decode(Buffer.from('x'), label), RangeError)
      }
    })
  })

  describe('utf-16', function () {
    const LE = Buffer.from('fffebf004300f3006d006f00', 'hex')
    const BE = Buffer.from('feff00bf004300f3006d006f', 'hex')
    const NO_BOM = Buffer.from('bf004300f3006d006f00', 'hex')

    it("gives TextDecoder's result for the byte order its first two bytes pick", function () {
      check(
        fc.property(
          fc.constantFrom('utf-16', 'UTF-16', ' utf-16 ', 'Utf-16\t'),
          // most bodies start with a byte-order mark, or only its first byte
          fc.oneof(
            bytes,
            ...[[0xfe, 0xff], [0xff, 0xfe], [0xfe]].map((mark) =>
              bytes.map((b) => Buffer.concat([Buffer.from(mark), b]))
            )
          ),
          function (label, buf) {
            const big = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff
            assert.strictEqual(charset.decode(buf, label), new TextDecoder(big ? 'utf-16be' : 'utf-16le').decode(buf))
          }
        )
      )
    })

    it('reads big-endian after a big-endian byte-order mark', function () {
      assert.strictEqual(charset.decode(BE, 'utf-16'), '¿Cómo')
      assert.strictEqual(charset.decode(BE, 'UTF-16'), '¿Cómo')
    })

    it('reads little-endian after a little-endian mark, or none', function () {
      assert.strictEqual(charset.decode(LE, 'utf-16'), '¿Cómo')
      assert.strictEqual(charset.decode(NO_BOM, 'utf-16'), '¿Cómo')
      assert.strictEqual(charset.decode(NO_BOM, 'utf-16'), new TextDecoder('utf-16le').decode(NO_BOM))
    })

    it('waits for two bytes before choosing', function () {
      for (const body of [LE, BE, NO_BOM]) {
        const parts = Array.from(body, (b) => Buffer.from([b]))
        assert.strictEqual(streamed('utf-16', parts), charset.decode(body, 'utf-16'))
        assert.strictEqual(streamed('utf-16', [Buffer.alloc(0), ...parts]), charset.decode(body, 'utf-16'))
      }
    })

    it('reads FE followed by anything but FF as little-endian', function () {
      assert.strictEqual(charset.decode(Buffer.from([0xfe, 0x00, 0x41, 0x00]), 'utf-16'), '\u00feA')
    })

    it('ends an odd number of bytes with a replacement character', function () {
      assert.strictEqual(charset.decode(Buffer.from([0x41, 0x00, 0x42]), 'utf-16'), 'A\ufffd')
      assert.strictEqual(charset.decode(Buffer.from([0xfe, 0xff, 0x00, 0x41, 0x42]), 'utf-16'), 'A\ufffd')
    })

    it('decodes fewer than two bytes as little-endian', function () {
      assert.strictEqual(charset.decode(Buffer.alloc(0), 'utf-16'), '')
      assert.strictEqual(charset.decode(Buffer.from([0x41]), 'utf-16'), '\ufffd')
      assert.strictEqual(streamed('utf-16', []), '')
      assert.strictEqual(streamed('utf-16', [Buffer.from([0xfe])]), '\ufffd')
    })

    it('reads utf-16le and utf-16be as TextDecoder does, with no sniffing', function () {
      assert.strictEqual(charset.decode(BE, 'utf-16le'), new TextDecoder('utf-16le').decode(BE))
      assert.strictEqual(charset.decode(LE, 'utf-16be'), new TextDecoder('utf-16be').decode(LE))
    })
  })

  describe('encodingExists(label)', function () {
    it('is true for the labels TextDecoder has, and utf-16', function () {
      for (const label of [...LABELS, 'utf-16']) {
        assert.strictEqual(charset.encodingExists(label), true, label)
      }
    })

    it('is false for the others', function () {
      for (const label of UNSUPPORTED) {
        assert.strictEqual(charset.encodingExists(label), false, label)
      }
    })
  })
})
