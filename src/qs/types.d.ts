// The types the files of src/ share. A .d.ts, so tsc emits nothing for it:
// each file loads it with `import type`, which compiles away, and has a
// single `export =`, so the compiled file has no `__esModule` marker and
// `import` lists the names it lists in qs 6.17.2. The public types are
// lib/index.d.ts (test/types.ts checks the two agree).

/** A `format` option: which characters a key or value keeps unencoded, and how a space is written. */
export type FormatName = 'RFC1738' | 'RFC3986' | 'WHATWG'

/**
 * Applied to every encoded key and value. A custom encoder can return
 * anything, so a formatter takes any value and coerces it to a string.
 */
export type Formatter = (value: unknown) => string

/** An object qs builds or reads by key: a plain object (maybe with a null prototype), or an array read by key. */
export type QsRecord = Record<PropertyKey, unknown>

/** The options `merge`, `arrayToObject` and `limitedPair` read (parse's normalized options, or a subset). */
export interface MergeOptions {
  allowPrototypes?: boolean | undefined
  arrayLimit?: number | undefined
  plainObjects?: boolean | undefined
  strictMerge?: boolean | undefined
  throwOnLimitExceeded?: boolean | undefined
}

/**
 * The pairs `merge` is merging for one `parse()` of object input, by target:
 * cyclic input can bring a pair back while it is still being merged
 * (`side-channel` in qs 6.17.2; every key is an object).
 */
export type MergeChannel = WeakMap<object, unknown[]>

/** The default encoder's signature, which custom encoders share. */
export type EncodeFunction = (
  str: unknown,
  defaultEncoder?: unknown,
  charset?: string,
  kind?: 'key' | 'value',
  format?: FormatName
) => unknown

/** The default decoder's signature, which custom decoders share. */
export type DecodeFunction = (
  str: string,
  defaultDecoder?: unknown,
  charset?: string,
  kind?: 'key' | 'value'
) => unknown

/** What `parse()` returns: an object whose values are strings, arrays and nested objects (or what a custom decoder returns). */
export type ParsedQs = QsRecord

/** A custom decoder, called for every key and value with the default decoder, the charset and which of the two it is. */
export type Decoder = (str: string, defaultDecoder: Decoder, charset: string, type: 'key' | 'value') => unknown

/** `parse()` options. */
export interface ParseOptions {
  allowDots?: boolean | undefined
  allowEmptyArrays?: boolean | undefined
  allowPrototypes?: boolean | undefined
  allowSparse?: boolean | undefined
  arrayLimit?: number | undefined
  charset?: 'utf-8' | 'iso-8859-1' | undefined
  charsetSentinel?: boolean | undefined
  comma?: boolean | undefined
  decodeDotInKeys?: boolean | undefined
  decoder?: Decoder | null | undefined
  delimiter?: string | RegExp | undefined
  depth?: number | false | undefined
  duplicates?: 'combine' | 'first' | 'last' | undefined
  ignoreQueryPrefix?: boolean | undefined
  interpretNumericEntities?: boolean | undefined
  parameterLimit?: number | undefined
  parseArrays?: boolean | undefined
  plainObjects?: boolean | undefined
  strictDepth?: boolean | undefined
  strictMerge?: boolean | undefined
  strictNullHandling?: boolean | undefined
  throwOnLimitExceeded?: boolean | undefined
}

/** A custom encoder, called for every key and value with the default encoder, the charset, which of the two it is and the format. */
export type Encoder = (
  str: unknown,
  defaultEncoder: Encoder,
  charset: string,
  type: 'key' | 'value',
  format: FormatName
) => unknown

/** How arrays are written: `a[]=b`, `a=b,c`, `a[0]=b` or `a=b&a=c`. */
export type ArrayFormat = 'brackets' | 'comma' | 'indices' | 'repeat'

/** A `filter` function: called with each key prefix and value, it returns the value to stringify (`undefined` leaves it out). */
export type FilterFunction = (prefix: string, value: unknown) => unknown

export type SortFunction = (a: string, b: string) => number

/** `stringify()` options. */
export interface StringifyOptions {
  addQueryPrefix?: boolean | undefined
  allowDots?: boolean | undefined
  allowEmptyArrays?: boolean | undefined
  arrayFormat?: ArrayFormat | undefined
  charset?: 'utf-8' | 'iso-8859-1' | undefined
  charsetSentinel?: boolean | undefined
  commaRoundTrip?: boolean | undefined
  delimiter?: string | undefined
  depth?: number | undefined
  encode?: boolean | undefined
  encodeDotInKeys?: boolean | undefined
  encoder?: Encoder | null | undefined
  encodeValuesOnly?: boolean | undefined
  filter?: FilterFunction | Array<string | number> | undefined
  format?: FormatName | undefined
  /** deprecated: `arrayFormat` */
  indices?: boolean | undefined
  serializeDate?: ((date: Date) => unknown) | undefined
  skipNulls?: boolean | undefined
  sort?: SortFunction | null | undefined
  strictNullHandling?: boolean | undefined
}
