# Mutation testing baseline

From the mutation workflow's run 51934841821 on commit a40fd545 (Stryker 10 with the Vitest runner), which ran every mutant in three parallel jobs, the longest 102 minutes. The first full run, 51769265448 on dea387e4, scored 91.35 over 4,222 mutants, and the second, 51795588161 on b7323202, 92.04 over 4,436. The workflow fails below a score of 95 (`stryker.config.js`). Written by `node scripts/mutation-report.js baseline` from the shards' JSON reports.

A mutant is one small change Stryker makes to the source, such as `<` to `<=`, a removed call or an emptied string. A mutant is killed when a test fails on it, and survives when none does: either a test is missing, or the change can't alter behaviour (an equivalent mutant). `mutation-reasons.md` has the reason for each one below that can't.

## Scores

| File | Score | Killed | Timed out | Survived | No test |
|---|---|---|---|---|---|
| `src/application.ts` | 99.72 | 322 | 36 | 1 | 0 |
| `src/charset.ts` | 93.69 | 103 | 1 | 7 | 0 |
| `src/error-code.ts` | 100.00 | 5 | 0 | 0 | 0 |
| `src/express.ts` | 100.00 | 33 | 7 | 0 | 0 |
| `src/request.ts` | 97.97 | 333 | 5 | 7 | 0 |
| `src/response.ts` | 96.41 | 745 | 7 | 27 | 1 |
| `src/router/index.ts` | 96.53 | 596 | 44 | 23 | 0 |
| `src/router/lib/layer.ts` | 99.27 | 257 | 16 | 2 | 0 |
| `src/router/lib/list-routes.ts` | 94.29 | 33 | 0 | 2 | 0 |
| `src/router/lib/original-route.ts` | 100.00 | 43 | 0 | 0 | 0 |
| `src/router/lib/path-index.ts` | 86.22 | 157 | 12 | 27 | 0 |
| `src/router/lib/route.ts` | 98.26 | 154 | 15 | 3 | 0 |
| `src/router/lib/tracing.ts` | 99.25 | 132 | 0 | 1 | 0 |
| `src/router/lib/warnings.ts` | 95.04 | 121 | 13 | 7 | 0 |
| `src/send/index.ts` | 93.33 | 636 | 8 | 46 | 0 |
| `src/utils.ts` | 85.84 | 273 | 18 | 48 | 0 |
| `src/view.ts` | 91.78 | 133 | 1 | 12 | 0 |
| All | 95.22 | 4076 | 183 | 213 | 1 |

## Surviving mutants

By file and line. "No test" means no test runs that line. The replacement is shortened to one line.

### `src/application.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 897 | LogicalOperator | `!Array.isArray(found) && !Array.isArray(root)` | survived |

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
| 105 | ConditionalExpression | `true` | survived |
| 105 | ConditionalExpression | `false` | survived |
| 105 | EqualityOperator | `setContentTypeCache.size > 100` | survived |
| 105 | EqualityOperator | `setContentTypeCache.size < 100` | survived |
| 105 | CallExpression | `;` | no test |
| 106 | CallExpression | `;` | survived |
| 422 | StringLiteral | `""` | survived |
| 432 | ConditionalExpression | `true` | survived |
| 440 | StringLiteral | `""` | survived |
| 469 | EqualityOperator | `(chunk as { length: number; }).length <= 1000` | survived |
| 469 | EqualityOperator | `(chunk as { length: number; }).length >= 1000` | survived |
| 504 | StringLiteral | `"Stryker was here!"` | survived |
| 610 | ConditionalExpression | `true` | survived |
| 746 | ConditionalExpression | `true` | survived |
| 746 | StringLiteral | `""` | survived |
| 794 | ConditionalExpression | `true` | survived |
| 1159 | ConditionalExpression | `true` | survived |
| 1246 | ConditionalExpression | `true` | survived |
| 1246 | ConditionalExpression | `false` | survived |
| 1246 | EqualityOperator | `status <= 100` | survived |
| 1246 | EqualityOperator | `status >= 100` | survived |
| 1246 | EqualityOperator | `status >= 999` | survived |
| 1287 | ConditionalExpression | `false` | survived |
| 1287 | StringLiteral | `""` | survived |
| 1390 | BooleanLiteral | `false` | survived |
| 1402 | ConditionalExpression | `false` | survived |
| 1433 | ConditionalExpression | `false` | survived |
| 1442 | BooleanLiteral | `false` | survived |

### `src/router/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 368 | BooleanLiteral | `true` | survived |
| 472 | ConditionalExpression | `true` | survived |
| 554 | ConditionalExpression | `true` | survived |
| 585 | BooleanLiteral | `true` | survived |
| 589 | ConditionalExpression | `true` | survived |
| 594 | BooleanLiteral | `true` | survived |
| 833 | BlockStatement | `{}` | survived |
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
| 932 | BlockStatement | `{}` | survived |
| 1007 | EqualityOperator | `i > keys.length` | survived |
| 1061 | BooleanLiteral | `true` | survived |
| 1133 | ArrayDeclaration | `new Array()` | survived |
| 1135 | EqualityOperator | `i <= props.length` | survived |
| 1160 | BooleanLiteral | `false` | survived |

### `src/router/lib/layer.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 139 | ConditionalExpression | `true` | survived |
| 493 | ConditionalExpression | `false` | survived |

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
| 190 | BlockStatement | `{}` | survived |
| 221 | BlockStatement | `{}` | survived |
| 226 | BlockStatement | `{}` | survived |

### `src/router/lib/tracing.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 129 | ConditionalExpression | `true` | survived |

### `src/router/lib/warnings.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 48 | EqualityOperator | `i <= paths.length` | survived |
| 80 | ConditionalExpression | `false` | survived |
| 91 | StringLiteral | `""` | survived |
| 127 | StringLiteral | `""` | survived |
| 130 | StringLiteral | `""` | survived |
| 147 | StringLiteral | `""` | survived |
| 190 | BlockStatement | `{}` | survived |

### `src/send/index.ts`

| Line | Mutator | Replacement | Status |
|---|---|---|---|
| 20 | StringLiteral | `""` | survived |
| 172 | Regex | `/ *bytes=/` | survived |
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
| 753 | ConditionalExpression | `false` | survived |
| 753 | StringLiteral | `""` | survived |
| 753 | BlockStatement | `{}` | survived |
| 771 | StringLiteral | `""` | survived |
| 774 | ConditionalExpression | `true` | survived |
| 792 | StringLiteral | `""` | survived |
| 820 | StringLiteral | `""` | survived |
| 860 | CallExpression | `;` | survived |
| 888 | StringLiteral | `""` | survived |
| 907 | StringLiteral | `""` | survived |
| 918 | StringLiteral | `""` | survived |
| 924 | StringLiteral | `""` | survived |
| 930 | StringLiteral | `""` | survived |
| 956 | EqualityOperator | `i <= str.length` | survived |
| 962 | ConditionalExpression | `true` | survived |
| 962 | EqualityOperator | `i >= 1` | survived |
| 1068 | BooleanLiteral | `true` | survived |
| 1137 | ArrayDeclaration | `["Stryker was here"]` | survived |
| 1141 | EqualityOperator | `i <= len` | survived |
| 1143 | ConditionalExpression | `case 0x20 /* */:` | survived |
| 1149 | ConditionalExpression | `true` | survived |
| 1161 | ConditionalExpression | `true` | survived |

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
| 413 | EqualityOperator | `cache.size > CACHE_LIMIT` | survived |
| 413 | ConditionalExpression | `false` | survived |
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
