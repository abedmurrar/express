# Mutation testing baseline

From the mutation workflow's run 52038951481 on commit eb1ff2d0 (Stryker 10 with the Vitest runner), which ran every mutant in six parallel jobs, the longest 61 minutes. No mutant ran out of time: the 47 counted as timed out are endless loops, stopped by Stryker's hit counter. Earlier full runs: 51769265448 on dea387e4 scored 91.35 over 4,222 mutants, 51795588161 on b7323202 92.04 over 4,436, and 52020757043 on 1ddd4f46 94.25 over 4,473. Run 51934841821 on a40fd545 scored 95.22 over 4,473, but 136 of those it counted as detected had only run past a time limit that was too short. The workflow fails below a score of 94 (`stryker.config.js`). Written by `node scripts/mutation-report.js baseline` from the shards' JSON reports.

A mutant is one small change Stryker makes to the source, such as `<` to `<=`, a removed call or an emptied string. A mutant is killed when a test fails on it, and survives when none does: either a test is missing, or the change can't alter behaviour (an equivalent mutant). `mutation-reasons.md` has the reason for each one below that can't.

## Scores

| File | Score | Killed | Timed out | Survived | No test |
|---|---|---|---|---|---|
| `src/application.ts` | 97.77 | 348 | 3 | 8 | 0 |
| `src/charset.ts` | 92.79 | 103 | 0 | 8 | 0 |
| `src/error-code.ts` | 100.00 | 5 | 0 | 0 | 0 |
| `src/express.ts` | 100.00 | 40 | 0 | 0 | 0 |
| `src/flat-query.ts` | 79.80 | 78 | 1 | 20 | 0 |
| `src/request.ts` | 97.54 | 354 | 3 | 9 | 0 |
| `src/response.ts` | 97.29 | 755 | 0 | 20 | 1 |
| `src/router/index.ts` | 93.78 | 606 | 12 | 41 | 0 |
| `src/router/lib/layer.ts` | 97.09 | 266 | 1 | 8 | 0 |
| `src/router/lib/list-routes.ts` | 94.29 | 33 | 0 | 2 | 0 |
| `src/router/lib/original-route.ts` | 100.00 | 43 | 0 | 0 | 0 |
| `src/router/lib/path-index.ts` | 86.22 | 157 | 12 | 27 | 0 |
| `src/router/lib/route.ts` | 94.19 | 161 | 1 | 10 | 0 |
| `src/router/lib/tracing.ts` | 99.25 | 132 | 0 | 1 | 0 |
| `src/router/lib/warnings.ts` | 94.33 | 132 | 1 | 8 | 0 |
| `src/send/index.ts` | 94.12 | 650 | 6 | 41 | 0 |
| `src/utils.ts` | 83.33 | 204 | 6 | 42 | 0 |
| `src/view.ts` | 91.78 | 133 | 1 | 12 | 0 |
| All | 94.27 | 4200 | 47 | 257 | 1 |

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

### `src/flat-query.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 55 | ConditionalExpression | `true` | survived |
| 55 | StringLiteral | `""` | survived |
| 56 | ConditionalExpression | `true` | survived |
| 56 | StringLiteral | `""` | survived |
| 66 | ConditionalExpression | `true` | survived |
| 66 | LogicalOperator | `eq !== -1 \|\| eq < start` | survived |
| 66 | ConditionalExpression | `true` | survived |
| 66 | ConditionalExpression | `true` | survived |
| 66 | EqualityOperator | `eq <= start` | survived |
| 68 | EqualityOperator | `eq <= end` | survived |
| 71 | ConditionalExpression | `true` | survived |
| 71 | StringLiteral | `""` | survived |
| 106 | LogicalOperator | `pluses \|\| str.indexOf('+') !== -1` | survived |
| 106 | ConditionalExpression | `true` | survived |
| 106 | ConditionalExpression | `true` | survived |
| 106 | StringLiteral | `""` | survived |
| 107 | ConditionalExpression | `false` | survived |
| 107 | LogicalOperator | `!escapes && spaced.indexOf('%') === -1` | survived |
| 107 | ConditionalExpression | `false` | survived |
| 107 | StringLiteral | `""` | survived |

### `src/request.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 191 | ConditionalExpression | `false` | survived |
| 191 | StringLiteral | `""` | survived |
| 306 | StringLiteral | `"Stryker was here!"` | survived |
| 310 | ConditionalExpression | `false` | survived |
| 479 | ConditionalExpression | `true` | survived |
| 601 | MethodExpression | `header` | survived |
| 734 | ConditionalExpression | `true` | survived |
| 762 | ConditionalExpression | `true` | survived |
| 824 | StringLiteral | `"Stryker was here!"` | survived |

### `src/response.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 97 | ConditionalExpression | `true` | survived |
| 105 | ConditionalExpression | `false` | survived |
| 105 | ConditionalExpression | `true` | survived |
| 105 | EqualityOperator | `setContentTypeCache.size > 100` | survived |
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
| 1158 | ConditionalExpression | `true` | survived |
| 1245 | ConditionalExpression | `true` | survived |
| 1245 | EqualityOperator | `status <= 100` | survived |
| 1245 | EqualityOperator | `status >= 999` | survived |
| 1432 | ConditionalExpression | `false` | survived |
| 1441 | BooleanLiteral | `false` | survived |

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
| 515 | ConditionalExpression | `false` | survived |
| 515 | BlockStatement | `{}` | survived |
| 562 | ConditionalExpression | `true` | survived |
| 592 | ConditionalExpression | `true` | survived |
| 593 | BooleanLiteral | `true` | survived |
| 597 | ConditionalExpression | `true` | survived |
| 602 | BooleanLiteral | `true` | survived |
| 634 | ConditionalExpression | `true` | survived |
| 634 | StringLiteral | `""` | survived |
| 637 | ConditionalExpression | `true` | survived |
| 674 | StringLiteral | `""` | survived |
| 674 | ConditionalExpression | `true` | survived |
| 674 | ConditionalExpression | `false` | survived |
| 674 | LogicalOperator | `fn.name && '<anonymous>'` | survived |
| 674 | StringLiteral | `""` | survived |
| 841 | BlockStatement | `{}` | survived |
| 854 | ConditionalExpression | `false` | survived |
| 859 | ConditionalExpression | `false` | survived |
| 860 | MethodExpression | `url` | survived |
| 862 | ConditionalExpression | `true` | survived |
| 889 | LogicalOperator | `typeof parent !== 'object' && !parent` | survived |
| 889 | ConditionalExpression | `false` | survived |
| 897 | ConditionalExpression | `false` | survived |
| 897 | LogicalOperator | `!(0 in params) && !(0 in parent)` | survived |
| 897 | BlockStatement | `{}` | survived |
| 919 | ConditionalExpression | `true` | survived |
| 919 | EqualityOperator | `i <= o` | survived |
| 993 | EqualityOperator | `i > keys.length` | survived |
| 1047 | BooleanLiteral | `true` | survived |
| 1119 | ArrayDeclaration | `new Array()` | survived |
| 1121 | EqualityOperator | `i <= props.length` | survived |
| 1146 | BooleanLiteral | `false` | survived |

### `src/router/lib/layer.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 20 | StringLiteral | `""` | survived |
| 107 | StringLiteral | `""` | survived |
| 173 | ConditionalExpression | `false` | survived |
| 460 | ConditionalExpression | `false` | survived |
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
| 277 | ConditionalExpression | `false` | survived |
| 280 | ConditionalExpression | `false` | survived |
| 354 | ConditionalExpression | `true` | survived |
| 425 | StringLiteral | `""` | survived |
| 439 | StringLiteral | `""` | survived |
| 453 | ConditionalExpression | `true` | survived |
| 585 | StringLiteral | `""` | survived |
| 598 | StringLiteral | `""` | survived |
| 612 | StringLiteral | `""` | survived |
| 619 | StringLiteral | `""` | survived |
| 672 | StringLiteral | `""` | survived |
| 690 | ConditionalExpression | `true` | survived |
| 704 | ConditionalExpression | `true` | survived |
| 706 | EqualityOperator | `len >= bytes` | survived |
| 719 | StringLiteral | `""` | survived |
| 720 | UnaryOperator | `+2` | survived |
| 725 | StringLiteral | `""` | survived |
| 741 | ConditionalExpression | `true` | survived |
| 741 | UnaryOperator | `+2` | survived |
| 742 | StringLiteral | `""` | survived |
| 792 | StringLiteral | `""` | survived |
| 813 | StringLiteral | `""` | survived |
| 841 | StringLiteral | `""` | survived |
| 881 | CallExpression | `;` | survived |
| 909 | StringLiteral | `""` | survived |
| 928 | StringLiteral | `""` | survived |
| 939 | StringLiteral | `""` | survived |
| 945 | StringLiteral | `""` | survived |
| 951 | StringLiteral | `""` | survived |
| 977 | EqualityOperator | `i <= str.length` | survived |
| 983 | EqualityOperator | `i >= 1` | survived |
| 1089 | BooleanLiteral | `true` | survived |
| 1158 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 1162 | EqualityOperator | `i <= len` | survived |
| 1170 | ConditionalExpression | `true` | survived |
| 1182 | ConditionalExpression | `true` | survived |

### `src/utils.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 63 | ObjectLiteral | `{}` | survived |
| 123 | UnaryOperator | `+1` | survived |
| 125 | EqualityOperator | `index <= length` | survived |
| 129 | ConditionalExpression | `true` | survived |
| 129 | EqualityOperator | `splitIndex <= start` | survived |
| 132 | EqualityOperator | `splitIndex >= index` | survived |
| 162 | EqualityOperator | `i <= str.length` | survived |
| 306 | ConditionalExpression | `true` | survived |
| 306 | ConditionalExpression | `false` | survived |
| 306 | EqualityOperator | `subnets.length >= 0` | survived |
| 306 | EqualityOperator | `subnets.length <= 0` | survived |
| 329 | ConditionalExpression | `true` | survived |
| 331 | ConditionalExpression | `true` | survived |
| 331 | ConditionalExpression | `false` | survived |
| 331 | EqualityOperator | `decisions.size > TRUST_CACHE_LIMIT` | survived |
| 331 | EqualityOperator | `decisions.size < TRUST_CACHE_LIMIT` | survived |
| 334 | CallExpression | `;` | survived |
| 370 | ConditionalExpression | `true` | survived |
| 372 | CallExpression | `;` | survived |
| 374 | CallExpression | `;` | survived |
| 393 | ConditionalExpression | `true` | survived |
| 414 | EqualityOperator | `cache.size > CACHE_LIMIT` | survived |
| 414 | ConditionalExpression | `false` | survived |
| 414 | BlockStatement | `{}` | survived |
| 415 | CallExpression | `;` | survived |
| 437 | ConditionalExpression | `false` | survived |
| 437 | ConditionalExpression | `true` | survived |
| 437 | EqualityOperator | `typeof body !== 'string'` | survived |
| 437 | StringLiteral | `""` | survived |
| 437 | LogicalOperator | `(encoding === undefined \|\| encoding === 'utf8') && encoding === 'ut...` | survived |
| 437 | ConditionalExpression | `false` | survived |
| 437 | LogicalOperator | `encoding === undefined && encoding === 'utf8'` | survived |
| 437 | ConditionalExpression | `false` | survived |
| 437 | ConditionalExpression | `false` | survived |
| 437 | StringLiteral | `""` | survived |
| 437 | ConditionalExpression | `false` | survived |
| 437 | StringLiteral | `""` | survived |
| 437 | BlockStatement | `{}` | survived |
| 438 | StringLiteral | `""` | survived |
| 459 | ConditionalExpression | `false` | survived |
| 459 | BlockStatement | `{}` | survived |
| 485 | ConditionalExpression | `true` | survived |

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
