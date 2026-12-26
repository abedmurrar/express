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

`master`, which is `@abedmurrar/express` 5.5.0 on npm (the run on #226, whose head is 5.5.0's code; the one PR after it changed only tests). Requests per second.

2026-12-25 · Node v24.24.0 · Intel Xeon Platinum 8573C, 4 CPUs on CI · median of 3 rounds of 5 s, 50 connections.

| Scenario | Express 5.3.0 | This fork | Change | Fastify | Fastify is |
|---|---|---|---|---|---|
| hello | 39,254 | 52,906 | +35% | 75,859 | 1.43× faster |
| json | 35,534 | 47,798 | +35% | 67,360 | 1.41× faster |
| params | 37,379 | 50,154 | +34% | 75,066 | 1.50× faster |
| mw10 | 34,946 | 44,381 | +27% | 74,755 | 1.68× faster |
| routes100 | 29,813 | 35,566 | +19% | 74,262 | 2.09× faster |
| post-json | 24,594 | 32,786 | +33% | 44,918 | 1.37× faster |
| not-found | 50,838 | 64,464 | +27% | 70,032 | 1.09× faster |
| query | 24,472 | 41,392 | +69% | 55,638 | 1.34× faster |

The fork is a fifth to a third faster than Express 5.3.0, and two thirds faster on query strings, with every response unchanged. Fastify is still 1.3 to 1.7 times faster on most scenarios, and about twice as fast with 100 routes, where the router tries each route in turn and Fastify looks the path up in a tree. Closing that gap is on the [roadmap](./roadmap).

### The `6.x` line

`6.x`, the breaking line (on npm's `next` tag as release candidates for 6.0.0), from the run on the master merge into it of the same day. This run had a faster CI machine (Intel Xeon 6975P-C), so its requests per second are higher across the board: compare its "Change" column with the table above, not its numbers.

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
| hello | 39,254 | 52,906 | 48,214 | 83,117 | 75,642 | 75,859 | 87,085 |
| json | 35,534 | 47,798 | 44,208 | 77,933 | 71,165 | 67,360 | 80,557 |
| params | 37,379 | 50,154 | 45,789 | 77,459 | 70,051 | 75,066 | 85,856 |
| mw10 | 34,946 | 44,381 | 43,504 | 71,715 | 53,533 | 74,755 | 84,550 |
| routes100 | 29,813 | 35,566 | 32,686 | 68,605 | 64,592 | 74,262 | 59,555 |
| post-json | 24,594 | 32,786 | 28,392 | 39,722 | 40,976 | 44,918 | 56,707 |
| not-found | 50,838 | 64,464 | 53,552 | 82,707 | 62,957 | 70,032 | 72,387 |
| query | 24,472 | 41,392 | 32,770 | 60,202 | 51,043 | 55,638 | 63,658 |

Framework versions: Express 5.3.0, Fastify 5.12.8, Koa 3.3.0, Hono 4.13.19, polka 0.5.2. Load generator: autocannon 9.0.0.

## Earlier runs

On 2026-11-21, before any speed work, the first three changes (vendoring `router` and `send`, the coverage gate, Biome) were measured on a laptop (Intel Core i5-1135G7): every scenario was within about 3% of Express 5.3.0, the noise between runs. Those runs are the `foundation-*` files in `benchmarks/results`.
