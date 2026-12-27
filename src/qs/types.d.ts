// The types the files of src/ share. A .d.ts, so tsc emits nothing for it:
// each file loads it with `import type`, which compiles away, and has a
// single `export =`, so the compiled file has no `__esModule` marker and
// `import` lists the names it lists in qs 6.17.2. The public types are
// lib/index.d.ts (test/types.ts checks the two agree).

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
