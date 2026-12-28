---
title: Benchmarks
description: Requests per second for abedmurrar/express compared with Express 5.3.0, Fastify, Koa, Hono, polka and plain node:http.
---

# Benchmarks

Every pull request that changes code runs the benchmark comparison in [`benchmarks/compare`](https://github.com/abedmurrar/express/tree/master/benchmarks/compare) on CI. It measures the fork at the branch head and at its base against Express 5.3.0 from npm, Fastify, Koa, Hono, polka and plain `node:http`, all on the same machine in the same run. Before measuring, it checks that every server returns the same response, so every number compares the same work.

The tables below are copied from [`benchmarks/results`](https://github.com/abedmurrar/express/tree/master/benchmarks/results), which has every run in full. Compare numbers within one run: CI machines differ from run to run, so the requests per second of two runs don't compare, but each run's "Change" against Express 5.3.0 does.

## Scenarios

| Scenario | Request | Work |
|---|---|---|
| `hello` | `GET /` | Send a short text body |
| `json` | `GET /` | Send a small JSON object |
| `params` | `GET /user/abc` | Read a route parameter |
| `mw10` | `GET /` | 10 middleware, each updating per-request state, then text |
| `routes100` | `GET /r99/abc` | 100 parameter routes, hitting the last one |
| `post-json` | `POST /echo` | Parse a JSON body and send it back |
| `not-found` | `GET /nope` | No matching route: 404 |
| `query` | `GET /search?q=express+router&page=2&…` | Parse a query string with a repeated key and send it back as JSON |

## The fork compared with Express 5.3.0 and Fastify

`master` on 2026-12-28, which is `@abedmurrar/express` 5.5.7 and the speed changes since (see the [changelog](./changelog)). Requests per second.

2026-12-28 · Node v24.24.0 · AMD EPYC 9V45, 4 CPUs on CI · median of 3 rounds of 5 s, 50 connections.

| Scenario | Express 5.3.0 | This fork | Change | Fastify | Fastify is |
|---|---|---|---|---|---|
| hello | 59,779 | 80,339 | +34% | 91,885 | 1.14× faster |
| json | 56,720 | 76,947 | +36% | 88,160 | 1.15× faster |
| params | 58,070 | 78,739 | +36% | 91,936 | 1.17× faster |
| mw10 | 54,166 | 74,490 | +38% | 91,642 | 1.23× faster |
| routes100 | 44,093 | 75,949 | +72% | 91,360 | 1.20× faster |
| post-json | 42,416 | 62,090 | +46% | 69,370 | 1.12× faster |
| not-found | 65,142 | 82,042 | +26% | 86,432 | 1.05× faster |
| query | 44,099 | 72,429 | +64% | 81,056 | 1.12× faster |

The fork serves 26% to 46% more requests per second than Express 5.3.0 on most scenarios, 64% more on query strings and 72% more with 100 routes, with every response unchanged. Fastify is still 1.05 to 1.23 times faster.

Part of that is what each sends: Express answers with an `ETag` and an `X-Powered-By` header, and Fastify with neither. With [both turned off](/advanced/best-practice-performance), Fastify is 1.01 to 1.11 times faster in this run. Closing the rest of the gap is on the [roadmap](./roadmap).

The gap depends on the CPU. GitHub's runners have several kinds, and of those we measured on, the gap is smallest on this one. On the slowest, an AMD EPYC 7763, Fastify was 1.4 times faster on `hello` the same day.

### The `6.x` line

`6.x`, the breaking line (on npm's `next` tag as release candidates for 6.0.0), from the run on the master merge into it of 2026-12-25, before the speed changes above. It ran on another CPU (Intel Xeon 6975P-C), so its numbers don't compare with the table above.

| Scenario | Express 5.3.0 | `6.x` | Change | Fastify | Fastify is |
|---|---|---|---|---|---|
| hello | 61,264 | 84,294 | +38% | 115,386 | 1.37× faster |
| json | 56,682 | 79,264 | +40% | 108,499 | 1.37× faster |
| params | 60,989 | 85,421 | +40% | 111,904 | 1.31× faster |
| mw10 | 56,330 | 76,179 | +35% | 112,237 | 1.47× faster |
| routes100 | 49,565 | 69,830 | +41% | 111,827 | 1.60× faster |
| post-json | 41,258 | 57,078 | +38% | 74,310 | 1.30× faster |
| not-found | 70,198 | 98,669 | +41% | 107,782 | 1.09× faster |
| query | 41,162 | 72,288 | +76% | 93,485 | 1.29× faster |

## Other frameworks

From the `master` run above, requests per second:

| Scenario | Express 5.3.0 | This fork | Koa | polka | Hono | Fastify | `node:http` |
|---|---|---|---|---|---|---|---|
| hello | 59,779 | 80,339 | 71,034 | 94,522 | 89,235 | 91,885 | 96,800 |
| json | 56,720 | 76,947 | 67,126 | 91,885 | 86,842 | 88,160 | 91,194 |
| params | 58,070 | 78,739 | 70,384 | 90,989 | 86,650 | 91,936 | 94,496 |
| mw10 | 54,166 | 74,490 | 67,421 | 86,982 | 72,250 | 91,642 | 97,286 |
| routes100 | 44,093 | 75,949 | 48,675 | 84,589 | 81,120 | 91,360 | 75,706 |
| post-json | 42,416 | 62,090 | 49,430 | 66,467 | 67,798 | 69,370 | 79,098 |
| not-found | 65,142 | 82,042 | 75,565 | 94,138 | 84,051 | 86,432 | 87,699 |
| query | 44,099 | 72,429 | 55,158 | 81,632 | 73,133 | 81,056 | 83,386 |

Framework versions: Express 5.3.0, Fastify 5.12.8, Koa 3.3.0, Hono 4.13.19, polka 0.5.2. Load generator: autocannon 9.0.0.

## Earlier runs

On 2026-11-21, before any speed work, the first three changes (vendoring `router` and `send`, the coverage gate, Biome) were measured on a laptop (Intel Core i5-1135G7): every scenario was within about 3% of Express 5.3.0, the noise between runs. Those runs are the `foundation-*` files in `benchmarks/results`.
