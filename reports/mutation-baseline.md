# Mutation testing baseline

From the mutation workflow's run 51795588161 on commit b7323202 (Stryker 10 with the Vitest runner), which ran every mutant, 4,436, in 288 minutes in one job. The first full run, 51769265448 on dea387e4, before master's path index arrived, scored 91.35 over 4,222. The workflow fails below a score of 90 (`stryker.config.js`). Written by `node scripts/mutation-report.js baseline` from the shards' JSON reports.

A mutant is one small change Stryker makes to the source, such as `<` to `<=`, a removed call or an emptied string. A mutant is killed when a test fails on it, and survives when none does: either a test is missing, or the change can't alter behaviour (an equivalent mutant). The ROADMAP row "Mutation testing: a test or a written reason for every surviving mutant" works through the list below.

## Scores

| File | Score | Killed | Timed out | Survived | No test |
|---|---|---|---|---|---|
| `src/application.ts` | 96.10 | 323 | 22 | 14 | 0 |
| `src/charset.ts` | 92.79 | 101 | 2 | 8 | 0 |
| `src/error-code.ts` | 100.00 | 5 | 0 | 0 | 0 |
| `src/express.ts` | 100.00 | 33 | 7 | 0 | 0 |
| `src/request.ts` | 83.14 | 274 | 7 | 49 | 8 |
| `src/response.ts` | 92.44 | 687 | 10 | 56 | 1 |
| `src/router/index.ts` | 94.98 | 585 | 39 | 33 | 0 |
| `src/router/lib/layer.ts` | 96.06 | 248 | 20 | 11 | 0 |
| `src/router/lib/list-routes.ts` | 94.29 | 33 | 0 | 2 | 0 |
| `src/router/lib/original-route.ts` | 100.00 | 43 | 0 | 0 | 0 |
| `src/router/lib/path-index.ts` | 86.67 | 157 | 12 | 26 | 0 |
| `src/router/lib/route.ts` | 97.09 | 154 | 13 | 5 | 0 |
| `src/router/lib/tracing.ts` | 92.48 | 123 | 0 | 10 | 0 |
| `src/router/lib/warnings.ts` | 94.33 | 127 | 6 | 8 | 0 |
| `src/send/index.ts` | 91.58 | 620 | 11 | 58 | 0 |
| `src/utils.ts` | 85.55 | 274 | 16 | 49 | 0 |
| `src/view.ts` | 89.73 | 130 | 1 | 15 | 0 |
| All | 92.04 | 3917 | 166 | 344 | 9 |

## Surviving mutants

By file and line. "No test" means no test runs that line. The replacement is shortened to one line.

### `src/application.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 573 | BlockStatement | `{}` | survived |
| 575 | StringLiteral | `""` | survived |
| 575 | StringLiteral | `""` | survived |
| 752 | ConditionalExpression | `true` | survived |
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
| 180 | ConditionalExpression | `true` | survived |
| 180 | CallExpression | `;` | survived |
| 410 | ConditionalExpression | `false` | survived |
| 410 | ConditionalExpression | `true` | survived |
| 410 | EqualityOperator | `querystring.length > 1000` | survived |
| 410 | EqualityOperator | `querystring.length < 1000` | survived |
| 410 | CallExpression | `;` | survived |
| 422 | BlockStatement | `{}` | survived |
| 423 | ConditionalExpression | `true` | survived |
| 423 | ConditionalExpression | `false` | survived |
| 423 | LogicalOperator | `(warnedReferrer \|\| !referer) && referrer === referer` | survived |
| 423 | ConditionalExpression | `false` | survived |
| 423 | LogicalOperator | `warnedReferrer && !referer` | survived |
| 423 | BooleanLiteral | `referer` | survived |
| 423 | ConditionalExpression | `false` | no test |
| 423 | EqualityOperator | `referrer !== referer` | no test |
| 424 | BooleanLiteral | `false` | no test |
| 426 | StringLiteral | `""` | no test |
| 428 | StringLiteral | `""` | no test |
| 440 | BlockStatement | `{}` | survived |
| 441 | ConditionalExpression | `false` | survived |
| 441 | ConditionalExpression | `true` | survived |
| 442 | StringLiteral | `""` | survived |
| 443 | ConditionalExpression | `false` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | LogicalOperator | `setting !== 'simple' && setting !== 'extended' \|\| setting !== true` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | LogicalOperator | `setting !== 'simple' \|\| setting !== 'extended'` | survived |
| 443 | EqualityOperator | `setting === 'simple'` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | StringLiteral | `""` | survived |
| 443 | ConditionalExpression | `true` | survived |
| 443 | EqualityOperator | `setting === 'extended'` | survived |
| 443 | StringLiteral | `""` | survived |
| 443 | ConditionalExpression | `true` | no test |
| 443 | EqualityOperator | `setting === true` | no test |
| 443 | BooleanLiteral | `false` | no test |
| 446 | StringLiteral | `""` | survived |
| 446 | EqualityOperator | `i === -1` | survived |
| 446 | ConditionalExpression | `false` | survived |
| 446 | UnaryOperator | `+1` | survived |
| 446 | StringLiteral | `""` | survived |
| 446 | ArithmeticOperator | `i - 1` | survived |
| 446 | BlockStatement | `{}` | survived |
| 447 | ConditionalExpression | `true` | survived |
| 447 | ConditionalExpression | `false` | survived |
| 447 | UpdateOperator | `--count` | survived |
| 447 | EqualityOperator | `++count !== 1000` | survived |
| 447 | BlockStatement | `{}` | survived |
| 448 | BooleanLiteral | `false` | survived |
| 450 | StringLiteral | `""` | survived |
| 532 | MethodExpression | `header` | survived |
| 665 | ConditionalExpression | `true` | survived |
| 665 | UnaryOperator | `+1` | survived |
| 669 | ConditionalExpression | `true` | survived |
| 693 | ConditionalExpression | `true` | survived |
| 755 | StringLiteral | `"Stryker was here!"` | survived |

### `src/response.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 73 | BlockStatement | `{}` | survived |
| 74 | BooleanLiteral | `false` | survived |
| 75 | StringLiteral | `""` | survived |
| 75 | StringLiteral | `""` | survived |
| 75 | StringLiteral | `""` | survived |
| 99 | ConditionalExpression | `false` | survived |
| 99 | LogicalOperator | `type && !warnedSetTypeShorthand \|\| value.indexOf('/') === -1` | survived |
| 99 | ConditionalExpression | `true` | survived |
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
| 1314 | ConditionalExpression | `false` | survived |
| 1314 | EqualityOperator | `(opts as Record<symbol, unknown>)[RENDER_CALLBACK_THREW] !== true` | survived |
| 1314 | BooleanLiteral | `false` | survived |
| 1314 | BlockStatement | `{}` | survived |
| 1315 | StringLiteral | `""` | survived |
| 1329 | BooleanLiteral | `false` | survived |
| 1331 | StringLiteral | `""` | survived |
| 1341 | ConditionalExpression | `false` | survived |
| 1344 | StringLiteral | `""` | survived |
| 1372 | ConditionalExpression | `false` | survived |
| 1381 | BooleanLiteral | `false` | survived |

### `src/router/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 368 | BooleanLiteral | `true` | survived |
| 391 | BlockStatement | `{}` | survived |
| 404 | BlockStatement | `{}` | survived |
| 472 | ConditionalExpression | `true` | survived |
| 553 | ConditionalExpression | `true` | survived |
| 577 | ConditionalExpression | `true` | survived |
| 578 | BooleanLiteral | `true` | survived |
| 582 | ConditionalExpression | `true` | survived |
| 587 | BooleanLiteral | `true` | survived |
| 826 | BlockStatement | `{}` | survived |
| 844 | ConditionalExpression | `false` | survived |
| 845 | MethodExpression | `url` | survived |
| 847 | ConditionalExpression | `true` | survived |
| 847 | UnaryOperator | `+1` | survived |
| 874 | ConditionalExpression | `false` | survived |
| 874 | LogicalOperator | `typeof parent !== 'object' && !parent` | survived |
| 874 | ConditionalExpression | `false` | survived |
| 874 | BlockStatement | `{}` | survived |
| 882 | ConditionalExpression | `false` | survived |
| 882 | LogicalOperator | `!(0 in params) && !(0 in parent)` | survived |
| 882 | BlockStatement | `{}` | survived |
| 904 | ConditionalExpression | `true` | survived |
| 904 | EqualityOperator | `i <= o` | survived |
| 925 | BlockStatement | `{}` | survived |
| 1000 | EqualityOperator | `i > keys.length` | survived |
| 1010 | ConditionalExpression | `false` | survived |
| 1015 | ConditionalExpression | `false` | survived |
| 1054 | BooleanLiteral | `true` | survived |
| 1075 | ConditionalExpression | `true` | survived |
| 1126 | ArrayDeclaration | `new Array()` | survived |
| 1128 | EqualityOperator | `i <= props.length` | survived |
| 1134 | EqualityOperator | `i <= props.length` | survived |
| 1153 | BooleanLiteral | `false` | survived |

### `src/router/lib/layer.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 139 | ConditionalExpression | `true` | survived |
| 238 | ConditionalExpression | `true` | survived |
| 274 | ConditionalExpression | `true` | survived |
| 368 | BooleanLiteral | `ret instanceof Promise` | survived |
| 368 | ConditionalExpression | `true` | survived |
| 368 | ConditionalExpression | `false` | survived |
| 368 | BlockStatement | `{}` | survived |
| 369 | StringLiteral | `""` | survived |
| 385 | ConditionalExpression | `true` | survived |
| 400 | StringLiteral | `""` | survived |
| 482 | ConditionalExpression | `false` | survived |

### `src/router/lib/list-routes.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 45 | OptionalChaining | `Object.getOwnPropertyDescriptor(app, 'router').get` | survived |
| 47 | ConditionalExpression | `false` | survived |

### `src/router/lib/path-index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 144 | BooleanLiteral | `true` | survived |
| 148 | ArithmeticOperator | `group.end + group.start` | survived |
| 150 | ConditionalExpression | `true` | survived |
| 150 | LogicalOperator | `size >= MIN_GROUP \|\| group.largest * 2 <= size` | survived |
| 150 | ConditionalExpression | `true` | survived |
| 150 | ConditionalExpression | `true` | survived |
| 150 | EqualityOperator | `group.largest * 2 < size` | survived |
| 150 | ArithmeticOperator | `group.largest / 2` | survived |
| 182 | MethodExpression | `Math.min(group.largest, bucket.length)` | survived |
| 199 | ConditionalExpression | `true` | survived |
| 199 | LogicalOperator | `text.length > 1 \|\| text.endsWith('/')` | survived |
| 199 | ConditionalExpression | `true` | survived |
| 199 | EqualityOperator | `text.length >= 1` | survived |
| 199 | MethodExpression | `text.startsWith('/')` | survived |
| 199 | StringLiteral | `""` | survived |
| 202 | StringLiteral | `""` | survived |
| 217 | ConditionalExpression | `true` | survived |
| 217 | EqualityOperator | `low <= bucket.length` | survived |
| 217 | EqualityOperator | `bucket[low] as number <= best` | survived |
| 232 | ConditionalExpression | `true` | survived |
| 234 | CallExpression | `;` | survived |
| 245 | StringLiteral | `"Stryker was here!"` | survived |
| 266 | ConditionalExpression | `true` | survived |
| 275 | EqualityOperator | `i <= exact.length` | survived |
| 276 | EqualityOperator | `i <= prefix.length` | survived |
| 281 | ConditionalExpression | `false` | survived |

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
| 219 | CallExpression | `;` | survived |
| 243 | ConditionalExpression | `true` | survived |
| 245 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 247 | ConditionalExpression | `true` | survived |
| 333 | ConditionalExpression | `true` | survived |
| 398 | StringLiteral | `""` | survived |
| 412 | StringLiteral | `""` | survived |
| 426 | ConditionalExpression | `true` | survived |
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
| 62 | ObjectLiteral | `{}` | survived |
| 122 | UnaryOperator | `+1` | survived |
| 124 | EqualityOperator | `index <= length` | survived |
| 128 | ConditionalExpression | `true` | survived |
| 128 | EqualityOperator | `splitIndex <= start` | survived |
| 131 | EqualityOperator | `splitIndex >= index` | survived |
| 161 | EqualityOperator | `i <= str.length` | survived |
| 328 | ConditionalExpression | `true` | survived |
| 330 | ConditionalExpression | `false` | survived |
| 330 | ConditionalExpression | `true` | survived |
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
| 436 | LogicalOperator | `(encoding === undefined \|\| encoding === 'utf8') && encoding === 'ut...` | survived |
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
