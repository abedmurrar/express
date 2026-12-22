'use strict'

import type { FormatName, Formatter } from './types'

const replace = String.prototype.replace as (this: unknown, searchValue: RegExp, replaceValue: string) => string
const percentTwenties = /%20/g

const Format = {
  RFC1738: 'RFC1738',
  RFC3986: 'RFC3986',
  WHATWG: 'WHATWG'
} as const

/** What `require('./formats')` returns. */
interface Formats {
  default: 'RFC3986'
  formatters: Record<FormatName, Formatter>
  RFC1738: 'RFC1738'
  RFC3986: 'RFC3986'
  WHATWG: 'WHATWG'
}

export = {
  default: Format.RFC3986,
  formatters: {
    RFC1738: function (value: unknown): string {
      return replace.call(value, percentTwenties, '+')
    },
    RFC3986: function (value: unknown): string {
      return String(value)
    },
    WHATWG: function (value: unknown): string {
      return replace.call(value, percentTwenties, '+')
    }
  },
  RFC1738: Format.RFC1738,
  RFC3986: Format.RFC3986,
  WHATWG: Format.WHATWG
} satisfies Formats
