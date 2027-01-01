// Not from upstream. lib/charset decodes request bodies for our body-parser
// and raw-body with Node.js's TextDecoder, in place of iconv-lite. It must
// give exactly TextDecoder's result for every label TextDecoder has, whole
// or in any number of chunks, except for the `utf-16` label, where a
// big-endian byte-order mark picks big-endian (TextDecoder always reads it
// little-endian). docs/fork/differences.md lists how this differs from
// iconv-lite. Where the two agree, it is also compared with iconv-lite
// itself (a dev dependency, for qs's tests).

import assert from 'node:assert'
import { Buffer } from 'node:buffer'
import fc from 'fast-check'
import iconv from 'iconv-lite'
import charset from '../lib/charset'
import { check } from './property/support'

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
  const points = [...new Set<number>(cuts.map((c) => c % (buf.length + 1)))].sort((a, b) => a - b)
  const out = []
  let start = 0
  for (const p of points) {
    out.push(buf.subarray(start, p))
    start = p
  }
  out.push(buf.subarray(start))
  return out
}

function streamed(label, parts, decoder = charset.getDecoder(label)) {
  let str = ''
  for (const part of parts) str += decoder.write(part)
  // iconv-lite's end() can return undefined, as raw-body allows for
  return str + (decoder.end() || '')
}

// the charsets where TextDecoder and iconv-lite 0.7 gave the same result on
// every input measured (docs/fork/differences.md), that this Node.js has:
// Node.js 22's TextDecoder has no iso-8859-16 (Node.js 24 has), and on
// Node.js 22 ibm866 maps bytes 0x1A, 0x1C and 0x7F differently
const SAME_AS_ICONV = [
  'utf-8',
  'iso-8859-2',
  'iso-8859-3',
  'iso-8859-4',
  'iso-8859-5',
  'iso-8859-6',
  'iso-8859-7',
  'iso-8859-8',
  'iso-8859-10',
  'iso-8859-13',
  'iso-8859-14',
  'iso-8859-15',
  'iso-8859-16',
  'windows-1256',
  'koi8-r',
  ...(process.versions.node.split('.')[0] === '22' ? [] : ['ibm866'])
].filter((label) => charset.encodingExists(label))

// any bytes, and bytes from UTF-8's byte-order mark and its multibyte and
// malformed sequences
const body = fc.oneof(
  fc.uint8Array({ maxLength: 24 }),
  fc
    .array(
      fc.oneof(
        fc.constantFrom(
          0xef,
          0xbb,
          0xbf,
          0xc3,
          0xa9,
          0xe2,
          0x82,
          0xac,
          0xf0,
          0x9f,
          0x98,
          0x80,
          0xff,
          0xed,
          0xa0,
          0xc0,
          0xf4,
          0x90
        ),
        fc.integer({ min: 0, max: 255 })
      ),
      { maxLength: 24 }
    )
    .map((a) => Buffer.from(a))
)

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

    // fed these in pieces, Node's TextDecoder throws, where it gives replacement characters
    // for the whole
    it('gives the same result for malformed bytes that arrive one at a time', function () {
      const malformed: Record<string, number[]> = {
        gb18030: [0x22, 0x81, 0x30, 0x00, 0x22],
        gbk: [0x22, 0x81, 0x30, 0x00, 0x22],
        'euc-jp': [0x22, 0x8f, 0xd8, 0x4a, 0x22],
        'iso-2022-jp': [0x22, 0x1b, 0x24, 0xa3, 0x40, 0x22]
      }
      for (const [label, list] of Object.entries(malformed)) {
        const buf = Uint8Array.from(list)
        const whole = new TextDecoder(label).decode(buf)
        assert.match(whole, /^".*\ufffd.*"$/s, label)
        assert.strictEqual(
          streamed(
            label,
            list.map((byte) => Uint8Array.of(byte))
          ),
          whole,
          label
        )
      }
    })

    it('takes strings and ArrayBuffers between the bytes', function () {
      const buffer = Uint8Array.of(0xc4, 0xe3).buffer
      assert.strictEqual(streamed('gbk', [Uint8Array.of(0xc4), Uint8Array.of(0xe3), 'ü', buffer, 'x']), '你ü你x')
      assert.throws(() => streamed('gbk', [42]), TypeError)
    })

    it('throws a RangeError for a charset TextDecoder has not', function () {
      for (const label of UNSUPPORTED) {
        assert.throws(() => charset.decode(Buffer.from('x'), label), RangeError)
      }
    })
  })

  describe('compared with iconv-lite', function () {
    it('gives the same result where the two agree, in any chunks', function () {
      check(
        fc.property(
          fc.constantFrom(...SAME_AS_ICONV),
          body,
          fc.array(fc.nat(), { maxLength: 6 }),
          function (label, buf, cuts) {
            const parts = chunks(buf, cuts)
            assert.strictEqual(streamed(label, parts), streamed(label, parts, iconv.getDecoder(label)))
            assert.strictEqual(charset.decode(buf, label), iconv.decode(Buffer.from(buf), label))
          }
        )
      )
    })

    it('returns string chunks as they are, as iconv-lite does for utf-8', function () {
      check(
        fc.property(
          fc.array(
            fc.oneof(
              fc.string({ unit: 'binary', maxLength: 8 }),
              // whole characters, in UTF-8
              body.map((b) => Buffer.from(new TextDecoder().decode(b)))
            ),
            { maxLength: 6 }
          ),
          function (parts) {
            // no U+FEFF: see below
            fc.pre(parts.every((p) => !String(p).includes('\ufeff')))
            assert.strictEqual(streamed('utf-8', parts), streamed('utf-8', parts, iconv.getDecoder('utf-8')))
          }
        )
      )
    })

    it('returns string chunks as they are for every charset', function () {
      for (const label of [...LABELS, 'utf-16']) {
        assert.strictEqual(streamed(label, ['foobar,', 'é€']), 'foobar,é€', label)
      }
    })

    // Not as iconv-lite, which dropped a U+FEFF that started the body's text
    // (from a string or from bytes) and kept a byte-order mark in bytes after
    // a string, where TextDecoder drops a mark only at the start of the bytes;
    // and flushed a character cut in two by a string as two replacement
    // characters
    it('handles a U+FEFF and a cut character around string chunks as documented', function () {
      assert.strictEqual(streamed('utf-8', ['\ufeffhi']), '\ufeffhi')
      assert.strictEqual(streamed('utf-8', ['a', Buffer.from([0xef, 0xbb, 0xbf, 0x41])]), 'aA')
      assert.strictEqual(streamed('utf-8', [Buffer.from([0xc3]), 'x', Buffer.from([0xa9])]), 'xé')
    })
  })

  // `utf-8` and `utf8` keep the bytes and decode them once at the end; a
  // string after bytes, or a chunk that isn't a Uint8Array, switches to a
  // streaming TextDecoder, which every chunk is compared with here
  describe('utf-8 and utf8', function () {
    const part = fc.oneof(
      body,
      fc.string({ maxLength: 6 }),
      body.map((b) => new Uint8Array(b).buffer),
      body.map((b) => new DataView(new Uint8Array(b).buffer)),
      body.map((b) => new Uint8Array(b))
    )

    function reference(parts) {
      const decoder = new TextDecoder('utf-8')
      let str = ''
      for (const p of parts) str += typeof p === 'string' ? p : decoder.decode(p, { stream: true })
      return str + decoder.decode()
    }

    it("gives a streaming TextDecoder's text for bytes, strings, ArrayBuffers and views in any order", function () {
      check(
        fc.property(fc.constantFrom('utf-8', 'utf8'), fc.array(part, { maxLength: 6 }), function (label, parts) {
          assert.strictEqual(streamed(label, parts), reference(parts))
        })
      )
    })

    it('decodes kept bytes once, at the end', function () {
      const decoder = charset.getDecoder('utf-8')
      assert.strictEqual(decoder.write(Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0xc3])), '')
      assert.strictEqual(decoder.write(Buffer.from([0xa9, 0x7d])), '')
      assert.strictEqual(decoder.end(), '{é}')
    })

    it('throws in write() for a chunk TextDecoder refuses, as before', function () {
      const decoder = charset.getDecoder('utf8')
      decoder.write(Buffer.from('ok'))
      assert.throws(() => decoder.write(42 as unknown as string), TypeError)
    })

    it('ends with nothing for no bytes', function () {
      assert.strictEqual(charset.getDecoder('utf-8').end(), '')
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
