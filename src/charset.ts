/*!
 * express
 * MIT Licensed
 */

/**
 * Decoding request bodies by charset, for our body-parser and raw-body, with
 * Node.js's TextDecoder in place of iconv-lite.
 *
 * TextDecoder follows the WHATWG Encoding Standard, as browsers do. Where it
 * differs from iconv-lite 0.7 (labels like `iso-8859-1` read as
 * windows-1252, charsets it doesn't have such as `utf-32` and `utf-7`,
 * replacement of malformed bytes), see docs/fork/differences.md. Its
 * charsets come from Node.js's ICU data: Node.js 22 has no `iso-8859-16`, and
 * a Node.js built without full ICU has only Unicode ones.
 *
 * One label is decoded differently from TextDecoder's own reading: for
 * `utf-16`, TextDecoder always reads little-endian, so a big-endian
 * byte-order mark (FE FF) picks big-endian here, as iconv-lite does.
 * Without a mark, it is little-endian.
 *
 * A chunk that is already a string (a legacy stream can emit strings) is
 * returned as it is, for every charset. iconv-lite's utf-8 decoder did the
 * same (Node.js's StringDecoder returns a string unchanged); its decoders for
 * other charsets read a string as bytes and gave garbage.
 * @private
 */

import { Buffer } from 'node:buffer'
// the same class as the global TextDecoder, imported for its type as well
import { TextDecoder } from 'node:util'

/**
 * A decoder for one body: write() each chunk, then end().
 * @private
 */

export interface Decoder {
  write(chunk: Uint8Array | string): string
  end(): string
}

const STREAM = { stream: true }

/**
 * Get a decoder for a charset label. Throws a RangeError when TextDecoder
 * has no such charset.
 *
 * @param {string} label
 * @return {Decoder}
 * @private
 */

export function getDecoder(label: string): Decoder {
  if (label.trim().toLowerCase() === 'utf-16') {
    return new Utf16Decoder()
  }

  const decoder = new TextDecoder(label)

  return {
    write: (chunk) => (typeof chunk === 'string' ? chunk : decoder.decode(chunk, STREAM)),
    end: () => decoder.decode()
  }
}

/**
 * Whether TextDecoder has the charset.
 *
 * @param {string} label
 * @return {boolean}
 * @private
 */

export function encodingExists(label: string): boolean {
  try {
    getDecoder(label)
    return true
  } catch {
    return false
  }
}

/**
 * Decode a whole body.
 *
 * @param {Uint8Array} buf
 * @param {string} label
 * @return {string}
 * @private
 */

export function decode(buf: Uint8Array, label: string): string {
  const decoder = getDecoder(label)
  return decoder.write(buf) + decoder.end()
}

/**
 * `utf-16`: big-endian after a big-endian byte-order mark, little-endian
 * otherwise. The first two bytes are held until they have arrived.
 * @private
 */

class Utf16Decoder implements Decoder {
  private decoder: TextDecoder | null = null
  private head: Uint8Array | null = null

  write(chunk: Uint8Array | string): string {
    if (typeof chunk === 'string') {
      return chunk
    }

    if (this.decoder) {
      return this.decoder.decode(chunk, STREAM)
    }

    const bytes = this.head ? Buffer.concat([this.head, chunk]) : chunk

    if (bytes.length < 2) {
      this.head = bytes
      return ''
    }

    this.head = null
    this.decoder = new TextDecoder(bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-16le')
    return this.decoder.decode(bytes, STREAM)
  }

  end(): string {
    if (this.decoder) {
      return this.decoder.decode()
    }

    // fewer than two bytes in all
    const head = this.head
    this.head = null
    return head ? new TextDecoder('utf-16le').decode(head) : ''
  }
}
