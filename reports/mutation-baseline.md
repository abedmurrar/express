# Mutation testing baseline

From the mutation workflow's run 52020757043 on commit 1ddd4f46 (Stryker 10 with the Vitest runner), which ran every mutant in six parallel jobs, the longest 67 minutes. No mutant ran out of time: the 49 counted as timed out are endless loops, stopped by Stryker's hit counter. Earlier full runs: 51769265448 on dea387e4 scored 91.35 over 4,222 mutants, and 51795588161 on b7323202 92.04 over 4,436. Run 51934841821 on a40fd545 scored 95.22 over 4,473, but 136 of those it counted as detected had only run past a time limit that was too short. The workflow fails below a score of 94 (`stryker.config.js`). Written by `node scripts/mutation-report.js baseline` from the shards' JSON reports.

A mutant is one small change Stryker makes to the source, such as `<` to `<=`, a removed call or an emptied string. A mutant is killed when a test fails on it, and survives when none does: either a test is missing, or the change can't alter behaviour (an equivalent mutant). `mutation-reasons.md` has the reason for each one below that can't.

## Scores

| File | Score | Killed | Timed out | Survived | No test |
|---|---|---|---|---|---|
| `src/application.ts` | 97.77 | 348 | 3 | 8 | 0 |
| `src/charset.ts` | 92.79 | 103 | 0 | 8 | 0 |
| `src/error-code.ts` | 100.00 | 5 | 0 | 0 | 0 |
| `src/express.ts` | 100.00 | 40 | 0 | 0 | 0 |
| `src/request.ts` | 97.97 | 335 | 3 | 7 | 0 |
| `src/response.ts` | 97.05 | 757 | 0 | 22 | 1 |
| `src/router/index.ts` | 93.36 | 607 | 12 | 44 | 0 |
| `src/router/lib/layer.ts` | 96.73 | 265 | 1 | 9 | 0 |
| `src/router/lib/list-routes.ts` | 94.29 | 33 | 0 | 2 | 0 |
| `src/router/lib/original-route.ts` | 100.00 | 43 | 0 | 0 | 0 |
| `src/router/lib/path-index.ts` | 86.22 | 157 | 12 | 27 | 0 |
| `src/router/lib/route.ts` | 94.19 | 161 | 1 | 10 | 0 |
| `src/router/lib/tracing.ts` | 99.25 | 132 | 0 | 1 | 0 |
| `src/router/lib/warnings.ts` | 94.33 | 132 | 1 | 8 | 0 |
| `src/send/index.ts` | 94.35 | 642 | 9 | 39 | 0 |
| `src/utils.ts` | 82.60 | 274 | 6 | 59 | 0 |
| `src/view.ts` | 91.78 | 133 | 1 | 12 | 0 |
| All | 94.25 | 4167 | 49 | 256 | 1 |

## Surviving mutants

By file and line. "No test" means no test runs that line. The replacement is shortened to one line.

### `src/application.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 41 | StringLiteral | `""` | survived |
| 192 | StringLiteral | `""` | survived |
| 259 | StringLiteral | `""` | survived |
| 366 | ConditionalExpression | `true` | survived |
| 366 | StringLiteral | `""` | survived |
| 369 | ConditionalExpression | `true` | survived |
| 396 | StringLiteral | `""` | survived |
| 897 | LogicalOperator | `!Array.isArray(found) && !Array.isArray(root)` | survived |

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

### `src/request.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 190 | ConditionalExpression | `false` | survived |
| 190 | StringLiteral | `""` | survived |
| 416 | ConditionalExpression | `true` | survived |
| 538 | MethodExpression | `header` | survived |
| 671 | ConditionalExpression | `true` | survived |
| 699 | ConditionalExpression | `true` | survived |
| 761 | StringLiteral | `"Stryker was here!"` | survived |

### `src/response.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 97 | ConditionalExpression | `true` | survived |
| 105 | ConditionalExpression | `false` | survived |
| 105 | EqualityOperator | `setContentTypeCache.size > 100` | survived |
| 105 | ConditionalExpression | `true` | survived |
| 105 | EqualityOperator | `setContentTypeCache.size < 100` | survived |
| 105 | CallExpression | `;` | no test |
| 106 | CallExpression | `;` | survived |
| 412 | StringLiteral | `""` | survived |
| 422 | StringLiteral | `""` | survived |
| 432 | ConditionalExpression | `true` | survived |
| 440 | StringLiteral | `""` | survived |
| 466 | ConditionalExpression | `false` | survived |
| 469 | ConditionalExpression | `false` | survived |
| 469 | EqualityOperator | `(chunk as { length: number; }).length <= 1000` | survived |
| 469 | EqualityOperator | `(chunk as { length: number; }).length >= 1000` | survived |
| 610 | ConditionalExpression | `true` | survived |
| 1159 | ConditionalExpression | `true` | survived |
| 1246 | ConditionalExpression | `true` | survived |
| 1246 | EqualityOperator | `status <= 100` | survived |
| 1246 | EqualityOperator | `status >= 999` | survived |
| 1433 | ConditionalExpression | `false` | survived |
| 1442 | BooleanLiteral | `false` | survived |
| 1456 | StringLiteral | `""` | survived |

### `src/router/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 296 | ConditionalExpression | `true` | survived |
| 317 | ConditionalExpression | `false` | survived |
| 317 | EqualityOperator | `stack.length <= pathIndex.MIN_GROUP` | survived |
| 329 | ConditionalExpression | `true` | survived |
| 335 | ConditionalExpression | `true` | survived |
| 368 | BooleanLiteral | `true` | survived |
| 397 | EqualityOperator | `++sync >= 100` | survived |
| 472 | ConditionalExpression | `true` | survived |
| 505 | ConditionalExpression | `true` | survived |
| 511 | ConditionalExpression | `true` | survived |
| 554 | ConditionalExpression | `true` | survived |
| 584 | ConditionalExpression | `true` | survived |
| 585 | BooleanLiteral | `true` | survived |
| 589 | ConditionalExpression | `true` | survived |
| 594 | BooleanLiteral | `true` | survived |
| 626 | ConditionalExpression | `true` | survived |
| 626 | StringLiteral | `""` | survived |
| 629 | ConditionalExpression | `true` | survived |
| 666 | StringLiteral | `""` | survived |
| 666 | ConditionalExpression | `true` | survived |
| 666 | ConditionalExpression | `false` | survived |
| 666 | LogicalOperator | `fn.name && '<anonymous>'` | survived |
| 666 | StringLiteral | `""` | survived |
| 833 | BlockStatement | `{}` | survived |
| 846 | ConditionalExpression | `false` | survived |
| 851 | ConditionalExpression | `false` | survived |
| 852 | MethodExpression | `url` | survived |
| 854 | ConditionalExpression | `true` | survived |
| 881 | LogicalOperator | `typeof parent !== 'object' && !parent` | survived |
| 881 | ConditionalExpression | `false` | survived |
| 889 | ConditionalExpression | `false` | survived |
| 889 | LogicalOperator | `!(0 in params) && !(0 in parent)` | survived |
| 889 | BlockStatement | `{}` | survived |
| 911 | ConditionalExpression | `true` | survived |
| 911 | EqualityOperator | `i <= o` | survived |
| 966 | ConditionalExpression | `false` | survived |
| 966 | LogicalOperator | `!keys && keys.length === 0` | survived |
| 966 | ConditionalExpression | `false` | survived |
| 966 | BlockStatement | `{}` | survived |
| 1007 | EqualityOperator | `i > keys.length` | survived |
| 1061 | BooleanLiteral | `true` | survived |
| 1133 | ArrayDeclaration | `new Array()` | survived |
| 1135 | EqualityOperator | `i <= props.length` | survived |
| 1160 | BooleanLiteral | `false` | survived |

### `src/router/lib/layer.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 20 | StringLiteral | `""` | survived |
| 107 | StringLiteral | `""` | survived |
| 173 | ConditionalExpression | `false` | survived |
| 460 | ConditionalExpression | `false` | survived |
| 460 | ArithmeticOperator | `i + 1` | survived |
| 460 | BlockStatement | `{}` | survived |
| 493 | ConditionalExpression | `false` | survived |
| 517 | ConditionalExpression | `false` | survived |
| 517 | StringLiteral | `""` | survived |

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
| 213 | BitwiseOperator | `low + high >> 1` | survived |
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
| 18 | StringLiteral | `""` | survived |
| 120 | StringLiteral | `""` | survived |
| 190 | ConditionalExpression | `false` | survived |
| 190 | BlockStatement | `{}` | survived |
| 221 | ConditionalExpression | `false` | survived |
| 221 | EqualityOperator | `idx > stack.length` | survived |
| 221 | BlockStatement | `{}` | survived |
| 299 | StringLiteral | `""` | survived |
| 327 | StringLiteral | `""` | survived |
| 329 | StringLiteral | `""` | survived |

### `src/router/lib/tracing.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 129 | ConditionalExpression | `true` | survived |

### `src/router/lib/warnings.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 42 | ConditionalExpression | `false` | survived |
| 42 | BlockStatement | `{}` | survived |
| 48 | EqualityOperator | `i <= paths.length` | survived |
| 68 | ConditionalExpression | `true` | survived |
| 91 | StringLiteral | `""` | survived |
| 127 | StringLiteral | `""` | survived |
| 130 | StringLiteral | `""` | survived |
| 190 | BlockStatement | `{}` | survived |

### `src/send/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 20 | StringLiteral | `""` | survived |
| 219 | CallExpression | `;` | survived |
| 243 | ConditionalExpression | `true` | survived |
| 245 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 247 | ConditionalExpression | `true` | survived |
| 333 | ConditionalExpression | `true` | survived |
| 404 | StringLiteral | `""` | survived |
| 418 | StringLiteral | `""` | survived |
| 432 | ConditionalExpression | `true` | survived |
| 564 | StringLiteral | `""` | survived |
| 577 | StringLiteral | `""` | survived |
| 591 | StringLiteral | `""` | survived |
| 598 | StringLiteral | `""` | survived |
| 651 | StringLiteral | `""` | survived |
| 669 | ConditionalExpression | `true` | survived |
| 683 | ConditionalExpression | `true` | survived |
| 685 | EqualityOperator | `len >= bytes` | survived |
| 698 | StringLiteral | `""` | survived |
| 699 | UnaryOperator | `+2` | survived |
| 704 | StringLiteral | `""` | survived |
| 720 | ConditionalExpression | `true` | survived |
| 720 | UnaryOperator | `+2` | survived |
| 721 | StringLiteral | `""` | survived |
| 771 | StringLiteral | `""` | survived |
| 792 | StringLiteral | `""` | survived |
| 820 | StringLiteral | `""` | survived |
| 860 | CallExpression | `;` | survived |
| 888 | StringLiteral | `""` | survived |
| 907 | StringLiteral | `""` | survived |
| 918 | StringLiteral | `""` | survived |
| 924 | StringLiteral | `""` | survived |
| 930 | StringLiteral | `""` | survived |
| 956 | EqualityOperator | `i <= str.length` | survived |
| 962 | EqualityOperator | `i >= 1` | survived |
| 1068 | BooleanLiteral | `true` | survived |
| 1137 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 1141 | EqualityOperator | `i <= len` | survived |
| 1149 | ConditionalExpression | `true` | survived |
| 1161 | ConditionalExpression | `true` | survived |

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
| 305 | ConditionalExpression | `true` | survived |
| 305 | ConditionalExpression | `false` | survived |
| 305 | EqualityOperator | `subnets.length >= 0` | survived |
| 305 | EqualityOperator | `subnets.length <= 0` | survived |
| 328 | ConditionalExpression | `true` | survived |
| 330 | ConditionalExpression | `true` | survived |
| 330 | ConditionalExpression | `false` | survived |
| 330 | EqualityOperator | `decisions.size > TRUST_CACHE_LIMIT` | survived |
| 330 | EqualityOperator | `decisions.size < TRUST_CACHE_LIMIT` | survived |
| 333 | CallExpression | `;` | survived |
| 369 | ConditionalExpression | `true` | survived |
| 371 | CallExpression | `;` | survived |
| 373 | CallExpression | `;` | survived |
| 392 | ConditionalExpression | `true` | survived |
| 413 | ConditionalExpression | `true` | survived |
| 413 | ConditionalExpression | `false` | survived |
| 413 | EqualityOperator | `cache.size > CACHE_LIMIT` | survived |
| 413 | EqualityOperator | `cache.size < CACHE_LIMIT` | survived |
| 413 | BlockStatement | `{}` | survived |
| 414 | CallExpression | `;` | survived |
| 416 | CallExpression | `;` | survived |
| 436 | ConditionalExpression | `false` | survived |
| 436 | ConditionalExpression | `true` | survived |
| 436 | EqualityOperator | `typeof body !== 'string'` | survived |
| 436 | StringLiteral | `""` | survived |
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
| 458 | ConditionalExpression | `false` | survived |
| 458 | BlockStatement | `{}` | survived |
| 484 | ConditionalExpression | `true` | survived |
| 536 | ConditionalExpression | `true` | survived |
| 536 | ConditionalExpression | `true` | survived |
| 536 | LogicalOperator | `eq !== -1 \|\| eq < start` | survived |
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
| 199 | StringLiteral | `""` | survived |
| 203 | ConditionalExpression | `false` | survived |
| 203 | BlockStatement | `{}` | survived |
| 216 | BooleanLiteral | `true` | survived |
| 272 | EqualityOperator | `i <= extensions.length` | survived |
| 307 | StringLiteral | `""` | survived |
| 367 | ConditionalExpression | `false` | survived |
| 367 | BlockStatement | `{}` | survived |
| 416 | StringLiteral | `""` | survived |
| 420 | BlockStatement | `{}` | survived |
