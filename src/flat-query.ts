/*!
 * express
 * MIT Licensed
 */

/**
 * Parsing a flat `key=value&key=value` string without qs, with exactly the
 * result qs gives, for the extended query parser (src/utils.ts) and the
 * bodies of our body-parser's urlencoded().
 * @private
 */

/**
 * What makes qs read a string as more than flat `key=value` pairs, with the
 * options both callers give it: a "[" or "]" (qs nests keys on brackets, and
 * splits a pair at "]=" before its first "="), and "%5B" or "%5D" in either
 * case, which qs turns into brackets before it splits or decodes anything.
 * Dots only nest with `allowDots`, and commas with `comma`, which are both off.
 * @private
 */

const NESTING = /[[\]]|%5[bd]/i

/**
 * Parse a flat string the way qs.parse(str, { allowPrototypes: true,
 * parameterLimit, arrayLimit }) does for UTF-8, or return undefined when qs
 * has to: for a string that isn't flat, or when a key has more values than
 * `arrayLimit` (qs then gives an object with numeric keys, not an array).
 *
 * As in qs 6.17.2 (lib/parse.js): only the first `parameterLimit`
 * "&"-separated parts count, including empty ones; a pair splits at its first
 * "="; a part with no "=" has the value ""; keys and values are decoded the
 * same way; an empty key and a `__proto__` key are dropped; a repeated key
 * collects its values in an array; and the result is a plain object with keys
 * in qs's order.
 *
 * @param {String} str
 * @param {Number} parameterLimit
 * @param {Number} arrayLimit
 * @return {Object|undefined}
 * @private
 */

export function parseFlatQuery(
  str: string,
  parameterLimit: number,
  arrayLimit: number
): Record<string, string | string[]> | undefined {
  if (NESTING.test(str)) return undefined

  const result: Record<string, string | string[]> = {}
  const length = str.length
  // most strings have no escape or no "+" at all, and then no key or value
  // has to be searched for one
  const escapes = str.indexOf('%') !== -1
  const pluses = str.indexOf('+') !== -1
  let start = 0
  // the first "=" at or after `start`, or -1 when there is none; found again
  // only once a part has gone past it, so the whole string is scanned once
  let eq = str.indexOf('=')

  // what str.split('&', parameterLimit) gives, without making the parts
  for (let parts = 0; parts < parameterLimit; parts++) {
    let end = str.indexOf('&', start)
    if (end === -1) end = length
    if (eq !== -1 && eq < start) eq = str.indexOf('=', start)

    const pair = eq !== -1 && eq < end
    const key = decode(str.slice(start, pair ? eq : end), escapes, pluses)

    if (key !== '' && key !== '__proto__') {
      const value = pair ? decode(str.slice(eq + 1, end), escapes, pluses) : ''
      let existing = result[key]
      // a value that's there but not the result's own is Object.prototype's,
      // for a key such as "constructor"; a new key skips this second lookup
      if (existing !== undefined && !Object.hasOwn(result, key)) existing = undefined

      if (existing === undefined) {
        result[key] = value
      } else if (typeof existing === 'string') {
        result[key] = [existing, value]
      } else if (existing.length < arrayLimit) {
        existing.push(value)
      } else {
        return undefined
      }
    }

    if (end === length) break
    start = end + 1
  }

  return result
}

/**
 * Decode a key or value as qs's default decoder does for UTF-8: "+" is a
 * space, and the rest is decoded with `decodeURIComponent`, or left as it is
 * (with "+" still a space) if that throws on a malformed escape.
 *
 * @param {String} str
 * @param {Boolean} escapes whether the whole string has a "%"
 * @param {Boolean} pluses whether the whole string has a "+"
 * @return {String}
 * @private
 */

function decode(str: string, escapes: boolean, pluses: boolean): string {
  const spaced = pluses && str.indexOf('+') !== -1 ? str.replace(/\+/g, ' ') : str
  if (!escapes || spaced.indexOf('%') === -1) return spaced

  try {
    return decodeURIComponent(spaced)
  } catch {
    return spaced
  }
}
