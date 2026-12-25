# Mutation testing baseline

From the mutation workflow's full run 51769265448, on commit dea387e4 (`npx stryker run --force`, Stryker 10 with the Vitest runner). The workflow fails below a score of 90 (`stryker.config.js`).

A mutant is one small change Stryker makes to the source, such as `<` to `<=`, a removed call or an emptied string. A mutant is killed when a test fails on it, and survives when none does: either a test is missing, or the change can't alter behaviour (an equivalent mutant). The ROADMAP row "Mutation testing: a test or a written reason for every surviving mutant" works through the list below.

## Scores

| File | Score | Killed | Timed out | Survived | No test |
|---|---|---|---|---|---|
| `src/application.ts` | 94.71 | 314 | 26 | 19 | 0 |
| `src/charset.ts` | 91.89 | 102 | 0 | 9 | 0 |
| `src/error-code.ts` | 100.00 | 5 | 0 | 0 | 0 |
| `src/express.ts` | 100.00 | 33 | 7 | 0 | 0 |
| `src/request.ts` | 81.66 | 271 | 5 | 54 | 8 |
| `src/response.ts` | 92.18 | 685 | 10 | 58 | 1 |
| `src/router/index.ts` | 94.89 | 569 | 44 | 33 | 0 |
| `src/router/lib/layer.ts` | 95.94 | 245 | 15 | 11 | 0 |
| `src/router/lib/list-routes.ts` | 94.29 | 33 | 0 | 2 | 0 |
| `src/router/lib/original-route.ts` | 100.00 | 43 | 0 | 0 | 0 |
| `src/router/lib/route.ts` | 97.09 | 152 | 15 | 5 | 0 |
| `src/router/lib/tracing.ts` | 92.48 | 123 | 0 | 10 | 0 |
| `src/router/lib/warnings.ts` | 94.33 | 118 | 15 | 8 | 0 |
| `src/send/index.ts` | 87.81 | 595 | 10 | 84 | 0 |
| `src/utils.ts` | 85.84 | 274 | 17 | 48 | 0 |
| `src/view.ts` | 89.73 | 130 | 1 | 15 | 0 |
| All | 91.35 | 3692 | 165 | 356 | 9 |

## Surviving mutants

By file and line. "No test" means no test runs that line. The replacement is shortened to one line.

### `src/application.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 219 | BooleanLiteral | `false` | survived |
| 573 | BlockStatement | `{}` | survived |
| 575 | StringLiteral | `""` | survived |
| 575 | StringLiteral | `""` | survived |
| 752 | ConditionalExpression | `true` | survived |
| 789 | ConditionalExpression | `true` | survived |
| 789 | EqualityOperator | `view.root.length >= 1` | survived |
| 790 | UnaryOperator | `+1` | survived |
| 790 | StringLiteral | `""` | survived |
| 807 | ConditionalExpression | `true` | survived |
| 807 | ConditionalExpression | `false` | survived |
| 807 | EqualityOperator | `opts._locals !== undefined` | survived |
| 807 | BlockStatement | `{}` | survived |
| 809 | StringLiteral | `""` | survived |
| 811 | BlockStatement | `{}` | survived |
| 812 | BooleanLiteral | `false` | survived |
| 897 | LogicalOperator | `!Array.isArray(found) && !Array.isArray(root)` | survived |
| 898 | ConditionalExpression | `true` | survived |
| 898 | MethodExpression | `found.some((dir, i) => dir === root[i])` | survived |

### `src/charset.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 68 | ConditionalExpression | `false` | survived |
| 136 | ConditionalExpression | `false` | survived |
| 136 | StringLiteral | `""` | survived |
| 136 | BlockStatement | `{}` | survived |
| 145 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 156 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 157 | ConditionalExpression | `false` | survived |
| 158 | ConditionalExpression | `false` | survived |
| 189 | ConditionalExpression | `true` | survived |

### `src/request.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 52 | BooleanLiteral | `true` | survived |
| 53 | BooleanLiteral | `true` | survived |
| 180 | ConditionalExpression | `true` | survived |
| 180 | CallExpression | `;` | survived |
| 410 | ConditionalExpression | `false` | survived |
| 410 | ConditionalExpression | `true` | survived |
| 410 | EqualityOperator | `querystring.length < 1000` | survived |
| 410 | EqualityOperator | `querystring.length > 1000` | survived |
| 410 | CallExpression | `;` | survived |
| 422 | BlockStatement | `{}` | survived |
| 423 | ConditionalExpression | `true` | survived |
| 423 | LogicalOperator | `(warnedReferrer \|\| !referer) && referrer === referer` | survived |
| 423 | ConditionalExpression | `false` | survived |
| 423 | ConditionalExpression | `false` | survived |
| 423 | LogicalOperator | `warnedReferrer && !referer` | survived |
| 423 | BooleanLiteral | `referer` | survived |
| 423 | ConditionalExpression | `false` | no test |
| 423 | EqualityOperator | `referrer !== referer` | no test |
| 424 | BooleanLiteral | `false` | no test |
| 426 | StringLiteral | `""` | no test |
| 428 | StringLiteral | `""` | no test |
| 440 | BlockStatement | `{}` | survived |
| 441 | ConditionalExpression | `true` | survived |
| 441 | ConditionalExpression | `false` | survived |
| 442 | StringLiteral | `""` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | ConditionalExpression | `false` | survived |
| 443 | LogicalOperator | `setting !== 'simple' && setting !== 'extended' \|\| setting !== true` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | LogicalOperator | `setting !== 'simple' \|\| setting !== 'extended'` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | EqualityOperator | `setting === 'simple'` | survived |
| 443 | StringLiteral | `""` | survived |
| 443 | EqualityOperator | `setting === 'extended'` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | StringLiteral | `""` | survived |
| 443 | ConditionalExpression | `true` | no test |
| 443 | EqualityOperator | `setting === true` | no test |
| 443 | BooleanLiteral | `false` | no test |
| 446 | StringLiteral | `""` | survived |
| 446 | ConditionalExpression | `false` | survived |
| 446 | EqualityOperator | `i === -1` | survived |
| 446 | UnaryOperator | `+1` | survived |
| 446 | StringLiteral | `""` | survived |
| 446 | ArithmeticOperator | `i - 1` | survived |
| 446 | BlockStatement | `{}` | survived |
| 447 | ConditionalExpression | `true` | survived |
| 447 | ConditionalExpression | `false` | survived |
| 447 | EqualityOperator | `++count !== 1000` | survived |
| 447 | UpdateOperator | `--count` | survived |
| 447 | BlockStatement | `{}` | survived |
| 448 | BooleanLiteral | `false` | survived |
| 450 | StringLiteral | `""` | survived |
| 532 | MethodExpression | `header.substring(0, index)` | survived |
| 532 | MethodExpression | `header` | survived |
| 665 | ConditionalExpression | `true` | survived |
| 665 | UnaryOperator | `+1` | survived |
| 669 | ConditionalExpression | `true` | survived |
| 669 | ArithmeticOperator | `val.indexOf(']') - 1` | survived |
| 693 | ConditionalExpression | `true` | survived |
| 693 | ArithmeticOperator | `host.indexOf(']') - 1` | survived |
| 755 | StringLiteral | `"Stryker was here!"` | survived |

### `src/response.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 73 | BlockStatement | `{}` | survived |
| 74 | BooleanLiteral | `false` | survived |
| 75 | StringLiteral | `""` | survived |
| 75 | StringLiteral | `""` | survived |
| 75 | StringLiteral | `""` | survived |
| 99 | ConditionalExpression | `true` | survived |
| 99 | LogicalOperator | `type && !warnedSetTypeShorthand \|\| value.indexOf('/') === -1` | survived |
| 99 | ConditionalExpression | `false` | survived |
| 99 | ConditionalExpression | `true` | survived |
| 99 | LogicalOperator | `type \|\| !warnedSetTypeShorthand` | survived |
| 99 | BooleanLiteral | `warnedSetTypeShorthand` | survived |
| 99 | ConditionalExpression | `true` | survived |
| 99 | EqualityOperator | `value.indexOf('/') !== -1` | survived |
| 99 | StringLiteral | `""` | survived |
| 99 | UnaryOperator | `+1` | survived |
| 99 | BlockStatement | `{}` | survived |
| 100 | BooleanLiteral | `false` | survived |
| 101 | StringLiteral | `""` | survived |
| 101 | StringLiteral | `""` | survived |
| 101 | StringLiteral | `""` | survived |
| 104 | ConditionalExpression | `true` | survived |
| 104 | ConditionalExpression | `false` | survived |
| 104 | EqualityOperator | `setContentTypeCache.size > 100` | survived |
| 104 | EqualityOperator | `setContentTypeCache.size < 100` | survived |
| 104 | CallExpression | `;` | no test |
| 105 | CallExpression | `;` | survived |
| 264 | EqualityOperator | `code <= 100` | survived |
| 368 | StringLiteral | `""` | survived |
| 378 | ConditionalExpression | `true` | survived |
| 386 | StringLiteral | `""` | survived |
| 415 | EqualityOperator | `(chunk as { length: number; }).length <= 1000` | survived |
| 415 | EqualityOperator | `(chunk as { length: number; }).length >= 1000` | survived |
| 450 | StringLiteral | `"Stryker was here!"` | survived |
| 556 | ConditionalExpression | `true` | survived |
| 692 | ConditionalExpression | `true` | survived |
| 692 | StringLiteral | `""` | survived |
| 740 | ConditionalExpression | `true` | survived |
| 1101 | ArithmeticOperator | `opts.maxAge + 0` | survived |
| 1103 | ConditionalExpression | `true` | survived |
| 1175 | ConditionalExpression | `true` | survived |
| 1179 | ConditionalExpression | `true` | survived |
| 1179 | StringLiteral | `""` | survived |
| 1183 | ConditionalExpression | `true` | survived |
| 1183 | StringLiteral | `""` | survived |
| 1226 | ConditionalExpression | `false` | survived |
| 1226 | StringLiteral | `""` | survived |
| 1314 | ConditionalExpression | `true` | survived |
| 1314 | EqualityOperator | `(opts as Record<symbol, unknown>)[RENDER_CALLBACK_THREW] !== true` | survived |
| 1314 | ConditionalExpression | `false` | survived |
| 1314 | BooleanLiteral | `false` | survived |
| 1314 | BlockStatement | `{}` | survived |
| 1315 | StringLiteral | `""` | survived |
| 1329 | BooleanLiteral | `false` | survived |
| 1331 | StringLiteral | `""` | survived |
| 1341 | ConditionalExpression | `false` | survived |
| 1344 | StringLiteral | `""` | survived |
| 1372 | ConditionalExpression | `false` | survived |
| 1381 | BooleanLiteral | `false` | survived |
| 1395 | StringLiteral | `""` | survived |

### `src/router/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 357 | BooleanLiteral | `true` | survived |
| 380 | BlockStatement | `{}` | survived |
| 393 | BlockStatement | `{}` | survived |
| 456 | ConditionalExpression | `true` | survived |
| 537 | ConditionalExpression | `true` | survived |
| 561 | ConditionalExpression | `true` | survived |
| 562 | BooleanLiteral | `true` | survived |
| 566 | ConditionalExpression | `true` | survived |
| 571 | BooleanLiteral | `true` | survived |
| 802 | BlockStatement | `{}` | survived |
| 820 | ConditionalExpression | `false` | survived |
| 821 | MethodExpression | `url` | survived |
| 823 | ConditionalExpression | `true` | survived |
| 823 | UnaryOperator | `+1` | survived |
| 850 | ConditionalExpression | `false` | survived |
| 850 | LogicalOperator | `typeof parent !== 'object' && !parent` | survived |
| 850 | ConditionalExpression | `false` | survived |
| 850 | BlockStatement | `{}` | survived |
| 858 | ConditionalExpression | `false` | survived |
| 858 | LogicalOperator | `!(0 in params) && !(0 in parent)` | survived |
| 858 | BlockStatement | `{}` | survived |
| 880 | ConditionalExpression | `true` | survived |
| 880 | EqualityOperator | `i <= o` | survived |
| 901 | BlockStatement | `{}` | survived |
| 976 | EqualityOperator | `i > keys.length` | survived |
| 986 | ConditionalExpression | `false` | survived |
| 991 | ConditionalExpression | `false` | survived |
| 1030 | BooleanLiteral | `true` | survived |
| 1051 | ConditionalExpression | `true` | survived |
| 1102 | ArrayDeclaration | `new Array()` | survived |
| 1104 | EqualityOperator | `i <= props.length` | survived |
| 1110 | EqualityOperator | `i <= props.length` | survived |
| 1129 | BooleanLiteral | `false` | survived |

### `src/router/lib/layer.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 138 | ConditionalExpression | `true` | survived |
| 231 | ConditionalExpression | `true` | survived |
| 267 | ConditionalExpression | `true` | survived |
| 361 | BooleanLiteral | `ret instanceof Promise` | survived |
| 361 | ConditionalExpression | `true` | survived |
| 361 | ConditionalExpression | `false` | survived |
| 361 | BlockStatement | `{}` | survived |
| 362 | StringLiteral | `""` | survived |
| 378 | ConditionalExpression | `true` | survived |
| 393 | StringLiteral | `""` | survived |
| 475 | ConditionalExpression | `false` | survived |

### `src/router/lib/list-routes.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 45 | OptionalChaining | `Object.getOwnPropertyDescriptor(app, 'router').get` | survived |
| 47 | ConditionalExpression | `false` | survived |

### `src/router/lib/route.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 190 | BlockStatement | `{}` | survived |
| 221 | BlockStatement | `{}` | survived |
| 226 | BlockStatement | `{}` | survived |
| 289 | StringLiteral | `""` | survived |
| 296 | StringLiteral | `""` | survived |

### `src/router/lib/tracing.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 114 | ConditionalExpression | `true` | survived |
| 114 | StringLiteral | `""` | survived |
| 129 | ConditionalExpression | `true` | survived |
| 205 | ConditionalExpression | `false` | survived |
| 249 | BooleanLiteral | `ret instanceof Promise` | survived |
| 249 | ConditionalExpression | `true` | survived |
| 249 | ConditionalExpression | `false` | survived |
| 249 | BlockStatement | `{}` | survived |
| 250 | StringLiteral | `""` | survived |
| 255 | StringLiteral | `""` | survived |

### `src/router/lib/warnings.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 48 | EqualityOperator | `i <= paths.length` | survived |
| 91 | StringLiteral | `""` | survived |
| 123 | StringLiteral | `""` | survived |
| 126 | ConditionalExpression | `true` | survived |
| 127 | StringLiteral | `""` | survived |
| 130 | StringLiteral | `""` | survived |
| 147 | StringLiteral | `""` | survived |
| 190 | BlockStatement | `{}` | survived |

### `src/send/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 186 | Regex | `/(?:^\|[\\/])\.\.(?:[\\/])/` | survived |
| 219 | CallExpression | `;` | survived |
| 243 | ConditionalExpression | `true` | survived |
| 245 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 247 | ConditionalExpression | `true` | survived |
| 294 | StringLiteral | `""` | survived |
| 306 | StringLiteral | `""` | survived |
| 309 | StringLiteral | `""` | survived |
| 333 | ConditionalExpression | `true` | survived |
| 359 | ConditionalExpression | `true` | survived |
| 359 | StringLiteral | `""` | survived |
| 359 | ConditionalExpression | `true` | survived |
| 359 | StringLiteral | `""` | survived |
| 383 | StringLiteral | `""` | survived |
| 385 | StringLiteral | `""` | survived |
| 386 | StringLiteral | `""` | survived |
| 398 | StringLiteral | `""` | survived |
| 412 | StringLiteral | `""` | survived |
| 426 | ConditionalExpression | `true` | survived |
| 426 | EqualityOperator | `statusCode <= 300` | survived |
| 426 | ConditionalExpression | `false` | survived |
| 509 | StringLiteral | `""` | survived |
| 516 | StringLiteral | `""` | survived |
| 558 | StringLiteral | `""` | survived |
| 571 | StringLiteral | `""` | survived |
| 585 | StringLiteral | `""` | survived |
| 592 | StringLiteral | `""` | survived |
| 645 | StringLiteral | `""` | survived |
| 663 | ConditionalExpression | `true` | survived |
| 677 | ConditionalExpression | `true` | survived |
| 679 | EqualityOperator | `len >= bytes` | survived |
| 692 | StringLiteral | `""` | survived |
| 693 | UnaryOperator | `+2` | survived |
| 698 | StringLiteral | `""` | survived |
| 714 | ConditionalExpression | `true` | survived |
| 714 | UnaryOperator | `+2` | survived |
| 715 | StringLiteral | `""` | survived |
| 747 | ConditionalExpression | `false` | survived |
| 747 | StringLiteral | `""` | survived |
| 747 | BlockStatement | `{}` | survived |
| 765 | StringLiteral | `""` | survived |
| 768 | ConditionalExpression | `true` | survived |
| 786 | StringLiteral | `""` | survived |
| 790 | StringLiteral | `""` | survived |
| 814 | StringLiteral | `""` | survived |
| 818 | StringLiteral | `""` | survived |
| 854 | CallExpression | `;` | survived |
| 882 | StringLiteral | `""` | survived |
| 900 | StringLiteral | `""` | survived |
| 901 | StringLiteral | `""` | survived |
| 912 | StringLiteral | `""` | survived |
| 916 | StringLiteral | `""` | survived |
| 918 | StringLiteral | `""` | survived |
| 924 | StringLiteral | `""` | survived |
| 950 | EqualityOperator | `i <= str.length` | survived |
| 956 | ConditionalExpression | `true` | survived |
| 956 | EqualityOperator | `i >= 1` | survived |
| 998 | StringLiteral | `""` | survived |
| 999 | StringLiteral | `""` | survived |
| 1000 | StringLiteral | `""` | survived |
| 1001 | StringLiteral | `""` | survived |
| 1002 | StringLiteral | `""` | survived |
| 1004 | StringLiteral | `""` | survived |
| 1005 | StringLiteral | `""` | survived |
| 1006 | StringLiteral | `""` | survived |
| 1009 | StringLiteral | `""` | survived |
| 1010 | StringLiteral | `""` | survived |
| 1011 | StringLiteral | `""` | survived |
| 1025 | ConditionalExpression | `false` | survived |
| 1025 | BlockStatement | `{}` | survived |
| 1026 | ObjectLiteral | `{}` | survived |
| 1062 | BooleanLiteral | `true` | survived |
| 1119 | ConditionalExpression | `true` | survived |
| 1131 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 1135 | EqualityOperator | `i <= len` | survived |
| 1137 | ConditionalExpression | `case 0x20 /* */:` | survived |
| 1138 | ConditionalExpression | `true` | survived |
| 1143 | ConditionalExpression | `true` | survived |
| 1143 | ConditionalExpression | `false` | survived |
| 1143 | EqualityOperator | `start === end` | survived |
| 1143 | BlockStatement | `{}` | survived |
| 1144 | MethodExpression | `str` | survived |
| 1146 | ArithmeticOperator | `i - 1` | survived |
| 1155 | ConditionalExpression | `true` | survived |

### `src/utils.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 122 | UnaryOperator | `+1` | survived |
| 124 | EqualityOperator | `index <= length` | survived |
| 128 | ConditionalExpression | `true` | survived |
| 128 | EqualityOperator | `splitIndex <= start` | survived |
| 131 | EqualityOperator | `splitIndex >= index` | survived |
| 161 | EqualityOperator | `i <= str.length` | survived |
| 328 | ConditionalExpression | `true` | survived |
| 330 | ConditionalExpression | `true` | survived |
| 330 | ConditionalExpression | `false` | survived |
| 330 | EqualityOperator | `decisions.size > TRUST_CACHE_LIMIT` | survived |
| 330 | EqualityOperator | `decisions.size < TRUST_CACHE_LIMIT` | survived |
| 333 | CallExpression | `;` | survived |
| 369 | ConditionalExpression | `true` | survived |
| 371 | CallExpression | `;` | survived |
| 373 | CallExpression | `;` | survived |
| 413 | ConditionalExpression | `true` | survived |
| 413 | ConditionalExpression | `false` | survived |
| 413 | EqualityOperator | `cache.size > CACHE_LIMIT` | survived |
| 413 | EqualityOperator | `cache.size < CACHE_LIMIT` | survived |
| 413 | BlockStatement | `{}` | survived |
| 414 | CallExpression | `;` | survived |
| 416 | CallExpression | `;` | survived |
| 436 | LogicalOperator | `(encoding === undefined \|\| encoding === 'utf8') && encoding === '...` | survived |
| 436 | ConditionalExpression | `false` | survived |
| 436 | LogicalOperator | `encoding === undefined && encoding === 'utf8'` | survived |
| 436 | ConditionalExpression | `false` | survived |
| 436 | ConditionalExpression | `false` | survived |
| 436 | StringLiteral | `""` | survived |
| 436 | ConditionalExpression | `false` | survived |
| 436 | StringLiteral | `""` | survived |
| 436 | BlockStatement | `{}` | survived |
| 437 | StringLiteral | `""` | survived |
| 458 | BlockStatement | `{}` | survived |
| 484 | ConditionalExpression | `true` | survived |
| 536 | ConditionalExpression | `true` | survived |
| 536 | LogicalOperator | `eq !== -1 \|\| eq < start` | survived |
| 536 | ConditionalExpression | `true` | survived |
| 536 | ConditionalExpression | `true` | survived |
| 536 | EqualityOperator | `eq <= start` | survived |
| 538 | EqualityOperator | `eq <= end` | survived |
| 541 | ConditionalExpression | `true` | survived |
| 541 | StringLiteral | `""` | survived |
| 556 | ConditionalExpression | `false` | survived |
| 574 | ConditionalExpression | `false` | survived |
| 574 | StringLiteral | `""` | survived |
| 574 | BlockStatement | `{}` | survived |
| 575 | ConditionalExpression | `false` | survived |
| 575 | StringLiteral | `""` | survived |

### `src/view.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 19 | StringLiteral | `""` | survived |
| 171 | StringLiteral | `""` | survived |
| 197 | BooleanLiteral | `false` | survived |
| 199 | StringLiteral | `""` | survived |
| 203 | BooleanLiteral | `sync` | survived |
| 203 | ConditionalExpression | `true` | survived |
| 203 | ConditionalExpression | `false` | survived |
| 203 | BlockStatement | `{}` | survived |
| 216 | BooleanLiteral | `true` | survived |
| 272 | EqualityOperator | `i <= extensions.length` | survived |
| 307 | StringLiteral | `""` | survived |
| 367 | ConditionalExpression | `false` | survived |
| 367 | BlockStatement | `{}` | survived |
| 416 | StringLiteral | `""` | survived |
| 420 | BlockStatement | `{}` | survived |
