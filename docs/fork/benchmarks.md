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
| `api100` | `GET /repos/octo/hello/statuses/42` | 100 routes that all start with `/repos/:owner/:repo/` |
| `mounted` | `GET /users/7/friends/42` | 16 routes in a router mounted at `/users` |
| `post-json` | `POST /echo` | Parse a JSON body and send it back |
| `not-found` | `GET /nope` | No matching route: 404 |
| `query` | `GET /search?q=express+router&page=2&…` | Parse a query string with a repeated key and send it back as JSON |
| `mixed` | twelve kinds in turn | One API as real servers have it: lists, a JSON `POST` and `PUT`, a `DELETE`, an `async` handler with a query, a login check that fails and one that passes, a redirect, a 404 and an error |

## The fork compared with Express 5.3.0 and Fastify

`@abedmurrar/express` 5.5.17, measured on 2026-12-31 on four of GitHub's runners: two with an EPYC 9V45, one with an EPYC 9V74 and one with a Xeon Platinum 8573C. How much faster the fork is depends on the CPU, and so does Fastify's lead over it: it's smallest on the 9V45, the fastest of the three. None of the four had an EPYC 7763, an older CPU on which Fastify's lead over 5.5.14 was the largest, up to 1.59 times.

"Change" is the fork's requests per second against Express 5.3.0's on the same machine. "Fastify is" says how many times the fork's requests per second Fastify serves there. Express answers with an `ETag` and an `X-Powered-By` header, and Fastify with neither: the last column is the fork with [both turned off](/advanced/best-practice-performance), from the lowest to the highest of the four machines.

| Scenario | EPYC 9V45: change | Fastify is | EPYC 9V74: change | Fastify is | Xeon 8573C: change | Fastify is | With the same headers, Fastify is |
|---|---|---|---|---|---|---|---|
| hello | +33% and +41% | 1.14× and 1.11× | +57% | 1.20× | +54% | 1.30× | 1.04 to 1.07 |
| json | +37% and +39% | 1.16× and 1.12× | +67% | 1.22× | +68% | 1.25× | 1.04 to 1.08 |
| params | +36% and +42% | 1.14× and 1.11× | +59% | 1.19× | +56% | 1.26× | 1.06 to 1.09 |
| mw10 | +38% and +38% | 1.26× and 1.20× | +62% | 1.31× | +68% | 1.35× | 1.14 to 1.16 |
| routes100 | +77% and +80% | 1.16× and 1.11× | +143% | 1.23× | +93% | 1.27× | 1.05 to 1.09 |
| api100 | +75% and +74% | 1.11× and 1.16× | +151% | 1.23× | +95% | 1.31× | 1.03 to 1.12 |
| mounted | +38% and +40% | 1.22× and 1.21× | +62% | 1.31× | +49% | 1.41× | 1.11 to 1.20 |
| post-json | +49% and +49% | 1.11× and 1.08× | +92% | 1.25× | +59% | 1.21× | 1.00 to 1.08 |
| not-found | +29% and +31% | 1.05× and 1.03× | +29% | 1.04× | +35% | 1.05× | 0.97 to 1.02 |
| query | +64% and +69% | 1.16× and 1.15× | +148% | 1.20× | +98% | 1.22× | 1.05 to 1.08 |
| mixed | +38% and +38% | 1.25× and 1.27× | +58% | 1.38× | +56% | 1.32× | 1.16 to 1.20 |

Node v24.24.0 · 4 CPUs on CI · median of 3 rounds of 5 s, 50 connections. The files of the four runs start with [`5.5.17`](https://github.com/abedmurrar/express/tree/master/benchmarks/results).

Over the four machines, the fork serves 33% to 151% more requests per second than Express 5.3.0, and 29% to 35% more 404s, with every response unchanged. The largest gains are with 100 routes and on query strings. Fastify is still 1.08 to 1.41 times faster, most of all with a mounted router, with ten middleware and with `mixed`. With the same headers it's 1.00 to 1.20 times faster. On 404s it's 1.03 to 1.05 times faster, and level with the same headers.

The ranges are smaller than those of 5.5.14 were, because the CPUs are others. Side by side on six machines, 5.5.17 was level with 5.5.14 on `json`, and 0.8% to 1.6% slower on `mounted`, `mw10` and `mixed`, where two identical copies of one version came out up to 1% apart. What became faster since 5.5.14 are apps with many routers, long URLs, nested query strings and redirects (see the [changelog](./changelog)).

`mixed` is the closest to a real API. V8, the JavaScript engine of Node.js, fits its fastest code to the requests a server has had, so a server that gets one kind of request all day could look faster than yours. It didn't when 5.5.14 was measured for this: on six runners, Fastify's lead over the fork was no larger for the twelve kinds in turn (1.25 times, 1.20 to 1.32) than for the API's small JSON `GET` alone (1.31 times, 1.17 to 1.46). Two headers that Fastify doesn't send are more than half of that lead. On six runners, Fastify was 1.26 to 1.52 times faster for that `GET`, and 1.10 to 1.21 times [with `ETag` and `X-Powered-By` turned off](/advanced/best-practice-performance#turn-off-the-headers-you-dont-use). Closing the rest of the gap is on the [roadmap](./roadmap).

### The `6.x` line

`6.x` is the breaking line, on npm's `next` tag as release candidates for 6.0.0. These numbers are 6.0.0-rc.9's, from 2026-12-31, on four of GitHub's runners with three kinds of CPU. The ranges go from the lowest to the highest of the four machines.

| Scenario | Change from Express 5.3.0 | Fastify is, on EPYC 9V45 | Xeon 6975P-C | EPYC 7763 | With the same headers, Fastify is |
|---|---|---|---|---|---|
| hello | +42% to +89% | 1.06× | 1.12× | 1.23× and 1.25× | 0.98 to 1.04 |
| json | +45% to +89% | 1.07× | 1.11× | 1.19× and 1.25× | 0.95 to 1.03 |
| params | +44% to +92% | 1.09× | 1.10× | 1.22× and 1.19× | 0.96 to 1.03 |
| mw10 | +45% to +81% | 1.15× | 1.18× | 1.31× and 1.33× | 1.08 to 1.11 |
| routes100 | +86% to +156% | 1.10× | 1.08× | 1.23× and 1.20× | 0.97 to 1.04 |
| api100 | +80% to +145% | 1.10× | 1.12× | 1.25× and 1.25× | 1.01 to 1.06 |
| mounted | +45% to +73% | 1.17× | 1.20× | 1.40× and 1.41× | 1.09 to 1.19 |
| post-json | +63% to +91% | 1.06× | 0.99× | 0.98× and 0.96× | 0.97 to 1.03 |
| not-found | +34% to +54% | 1.01× | 1.02× | 0.68× and 0.71× | 0.69 to 1.01 |
| query | +78% to +127% | 1.07× | 1.11× | 1.16× and 1.19× | 0.98 to 1.05 |
| mixed | +54% to +73% | 1.13× | 1.14× | 1.17× and 1.18× | 1.08 to 1.10 |

**With the same headers, `6.x` is about as fast as Fastify**: on everything but `mw10`, `mounted` and `mixed`, Fastify is 0.95 to 1.06 times as fast, and on those three 1.08 to 1.19 times. On 404s it's level or slower. The same headers means `ETag` and `X-Powered-By` turned off; `6.x` never sends the second, and makes an `ETag` only for a `GET`.

With its defaults, `6.x` serves 42% to 156% more requests per second than Express 5.3.0, and 34% to 54% more 404s, and Fastify is 0.96 to 1.41 times as fast. [The files](https://github.com/abedmurrar/express/tree/master/benchmarks/results) of the four runs start with `6.0.0-rc.9`.

### What the `ETag` costs on the `6.x` line

Measured on 2027-01-02 with 6.0.0-rc.17 on six of GitHub's runners with four kinds of CPU (EPYC 9V45 and 9V74, Xeon 6973P-C and 6975P-C), 9 rounds each, 50 connections. Here the numbers are CPU time per request, divided by Fastify's, from the lowest to the highest of the six: below 1, Express needs less.

| App | With its defaults | With `ETag` turned off |
|---|---|---|
| One route, a short text | 1.07 to 1.13 | 1.00 to 1.03 |
| One route, a small JSON answer | 1.06 to 1.13 | 1.00 to 1.03 |
| One route with a parameter | 1.07 to 1.13 | 0.99 to 1.03 |
| helmet, cors, a JSON parser and a router | 0.88 to 0.95 | 0.81 to 0.85 |
| Six routers with five routes each | 1.10 to 1.19 | 1.04 to 1.08 |
| An API with many kinds of requests at once | 1.10 to 1.18 | 1.08 to 1.11 |
| 16 routes in a mounted router | 1.14 to 1.24 | 1.07 to 1.13 |
| A router inside a mounted router | 1.16 to 1.28 | 1.10 to 1.14 |

So without the `ETag`, one route costs what it costs in Fastify. What is left is the way into a mounted router, 4% to 14%: Express enters each router while it handles the request, and Fastify puts the mount path in front of the routes when they are added. The `ETag` is what lets a browser or a cache get a `304 Not Modified` in place of an answer it already has, so it stays on by default. An API whose clients never ask that way can [turn it off](/advanced/best-practice-performance).

### HTTP/2 on the `6.x` line

Measured on 2026-12-31 with the code of 6.0.0-rc.12, on twelve of GitHub's runners with four kinds of CPU (EPYC 9V74, 9V45 and 7763, Xeon 8573C), 7 rounds each: small answers over HTTP/2 without TLS, 10 connections with 10 requests at a time. The middle result, and the range:

| Request | Gain with `app.serverOptions()` | Fastify was | Fastify is | With the same headers, Fastify is |
|---|---|---|---|---|
| `hello` | +15% (12% to 22%) | 1.32× | 1.14× (1.11 to 1.25) | 1.02 (1.00 to 1.05) |
| `json`, 0.7 KB | +10% (-1% to 19%) | 1.33× | 1.21× (1.12 to 1.31) | 1.09 (0.96 to 1.15) |
| `mounted`, with 7 routes | +12% (2% to 26%) | 1.42× | 1.28× (1.19 to 1.36) | 1.14 (1.04 to 1.23) |
| `mw10` | +12% (-3% to 20%) | 1.33× | 1.18× (1.05 to 1.33) | 1.05 (0.93 to 1.18) |
| A route of an app inside another | +27% (14% to 34%) | 1.65× | 1.31× (1.23 to 1.39) | 1.13 (1.08 to 1.27) |

The gain is against 6.0.0-rc.10's way, which changes the prototypes of every request. An HTTP/2 server needs [`app.serverOptions()`](/api/application#appserveroptions) for the new one, as Node.js looks at its options once, before the first request. On 5.x it has classes for HTTP/1 only. The same headers means `ETag` turned off, in the inner app too.

Other requests, with `app.serverOptions()`, on six more runners with four kinds of CPU (Xeon 6975P-C and 8573C, EPYC 9V74 and 7763), 7 rounds each:

| Request | Fastify is | With `ETag` turned off, Fastify is |
|---|---|---|
| A small JSON body, read and sent back | 1.01× (1.01 to 1.07) | 1.01 (1.00 to 1.07) |
| A 404, with each framework's own page | 1.00× (0.94 to 1.17) | 1.00 (0.90 to 1.15) |
| A text of 106 KB | 1.08× (1.02 to 1.18) | 0.63 (0.61 to 0.72) (slower) |
| `express.static()`, a file of 4 bytes | 0.66× (0.64 to 0.71) (slower) | 0.68 (0.66 to 0.71) (slower) |

## Apps with many routes

The router tries routes in order, as Express always has, where Fastify looks a route up in a tree. Since 5.5.12 the fork looks in a tree too, only to skip the routes that can't match, so the order stays. Measured on 2026-12-28, each app on six of GitHub's runners, 9 rounds each, one server after the other; the middle result, and the range:

| App | Request | Change from 5.5.11 | Fastify was | Fastify is |
|---|---|---|---|---|
| 100 routes, `/r0/:id` to `/r99/:id` | `GET /r99/abc` | +3.0% (1.8% to 4.7%) | 1.26× | 1.22× |
| 500 routes, `/r0/:id` to `/r499/:id` | `GET /r499/abc` | +16.6% (13.6% to 23.4%) | 1.44× | 1.23× |
| 100 routes that start with `/repos/:owner/:repo/` | `GET /repos/octo/hello/statuses/42` | +47.4% (37.9% to 58.5%) | 2.08× | 1.38× |
| the same, on newer CPUs | the same | +31.3% (30.0% to 41.9%) | 1.51× | 1.15× |
| 16 routes in a router mounted at `/users`, on newer CPUs | `GET /users/7/friends/42` | +3.3% (0.7% to 6.2%) | 1.22× | 1.20× |

"Newer CPUs" are five runners with an EPYC 9V45 and one with a Xeon 6975P-C; the other rows are from runners with three or four kinds, among them the EPYC 9V74 and 7763. The more code a request runs, the more an older CPU loses, so those gain the most here and have the most left to gain: on six runners with those, Fastify is still 1.40 times faster with the mounted router (1.30 to 1.54).

A small app has few routes, but often a few routers. With six, `/api/auth` to `/api/reviews`, with five routes each, `GET /api/reviews/7` gets 63% more requests per second than on Express 5.3.0 (39% to 67%, six runners with four kinds of CPU), and Fastify is 1.26 times faster (1.16 to 1.43).

With 500 routes the fork now serves as many requests per second as with 100, and with the paths that start the same, 1.7 to 2.5 times as many as Express 5.3.0. The numbers for 100 and 500 routes hold until something outside the router reads `router.stack`, as Datadog, New Relic and Elastic do: from then on the router checks that each route it skips is still the same, as 5.5.11 always does.

## An app with the usual middleware

Each scenario above does one thing. This app has what many have: [helmet](https://helmet.js.org/) and [cors](https://github.com/expressjs/cors) with their defaults, a JSON body parser, and a router mounted at `/api/users` that answers `GET /api/users/7` and `POST /api/users` with a small JSON object. Fastify has the same, with its own plugins for helmet and cors, and sends the same headers without the `ETag` and `X-Powered-By`. Measured on 2026-12-28 on six of GitHub's runners with three kinds of CPU, 7 rounds each, one server after the other; the middle result, and the range:

| App | Request | 5.x: change from Express 5.3.0 | Fastify is | 6.x: change from Express 5.3.0 | Fastify is |
|---|---|---|---|---|---|
| helmet and cors | `GET` | +54% (39% to 76%) | 1.04× | +78% (53% to 101%) | 0.91× (slower) |
| helmet and cors | `POST` | +47% (36% to 57%) | 1.04× | +86% (58% to 109%) | 0.83× (slower) |
| cors alone | `GET` | +73% (52% to 94%) | 1.35× | +77% (53% to 101%) | 1.31× |

"5.x" is 5.5.12, and "6.x" is 6.0.0-rc.6. With helmet, most of a request's work is helmet's, which sets 12 headers; Fastify's plugin for it also builds the `Content-Security-Policy` again for each request.

With helmet, one line makes 5.x faster than Fastify too: with [`app.disable('x-powered-by')`](/advanced/best-practice-performance#turn-off-the-headers-you-dont-use), which changes nothing in the response because helmet removes that header, the first row gets another 12% (7% to 14%), and Fastify is 0.89 times as fast (0.88 to 0.94, six more runners).

With more packages, less of the time is Express's. This is the same app with [morgan](https://github.com/expressjs/morgan), [compression](https://github.com/expressjs/compression), [cookie-parser](https://github.com/expressjs/cookie-parser), [express-session](https://github.com/expressjs/session) and [express-rate-limit](https://express-rate-limit.github.io/) too, on six runners with three kinds of CPU, 9 rounds each. On the same kinds of CPU, a `GET` takes three to four and a half times as long as with helmet and cors alone:

| Request | 5.x: change from Express 5.3.0 | 6.x: change from Express 5.3.0 |
|---|---|---|
| `GET` | +12% (9% to 15%) | +20% (14% to 22%) |
| `POST` | +13% (11% to 15%) | +21% (13% to 26%) |

No popular middleware makes the fork slower than Express 5.3.0. With each of these alone before a route that answers `GET /users/7` with a small JSON object, the fork runs fewer CPU instructions per request (counted on 2027-01-01 with the code of 5.5.22 on Node.js 24, where 19% fewer is the result without any of them):

| Middleware | Fewer instructions | Middleware | Fewer instructions |
|---|---|---|---|
| express-session | 12% | cookie-parser | 19% |
| express.static | 13% | vhost | 19% |
| helmet | 15% | body-parser | 20% |
| express-rate-limit | 15% | hpp | 20% |
| morgan | 16% | multer | 20% |
| cookie-session | 16% | express.json | 20% |
| compression | 17% | method-override | 20% |
| cors | 19% | passport | 21% |

## Larger answers

The answers above are small. The larger they are, the more of the difference is the `ETag`, a hash of the whole body that Fastify doesn't make. JSON lists on 5.5.12, on six of GitHub's runners with three kinds of CPU, 5 rounds each:

| Answer | Fastify is | Fastify is, with `ETag` and `X-Powered-By` off |
|---|---|---|
| 1 KB | 1.17× (1.13 to 1.24) | 1.10× |
| 10 KB | 1.18× (1.17 to 1.20) | 1.04× |
| 10 KB, with letters outside ASCII | 1.24× (1.23 to 1.27) | 1.05× |
| 100 KB | 1.21× (1.20 to 1.24) | 1.00× |
| 1 KB, sent as the body of a `POST` first | 1.09× (1.08 to 1.18) | 1.05× |
| 10 KB, sent as the body of a `POST` first | 1.06× (1.05 to 1.08) | 0.99× |

The last column is from before 5.5.20. Since then an answer in plain ASCII, without an `ETag`, leaves in one piece with its headers, which gives 4% to 8% more requests per second. Measured on 2026-12-31 on three runners with two kinds of CPU, 9 rounds each, Fastify is then 1.01 to 1.02 times as fast with 10 KB, and 0.96 to 0.97 times with 90 KB sent as the body of a `POST` first.

On `6.x`, which makes no `ETag` for a `POST`, Fastify is as fast on those (0.99 to 1.01, six other runners). On the `GET` requests it's 1.16 to 1.21 times faster there, and 0.97 to 0.99 with the `ETag` off.

## Larger request bodies

A `POST` that is read with `express.json()` or `express.urlencoded()` and answered with a number. On 5.5.12, on six of GitHub's runners with four kinds of CPU, 9 rounds each, one server after the other; the middle result, and the range:

| Body | Change from Express 5.3.0 | Fastify is |
|---|---|---|
| JSON, 1 KB | +41% (36% to 67%) | 1.10× (1.07 to 1.18) |
| JSON, 10 KB | +19% (15% to 31%) | 0.99× (0.98 to 1.05) |
| JSON, 10 KB, with letters outside ASCII | +36% (30% to 47%) | 0.99× (0.97 to 1.04) |
| JSON, 100 KB | +7% (6% to 7%) | 0.94× (slower) |
| A form with six fields | +70% (65% to 107%) | 1.15× (1.12 to 1.22) |
| JSON, 1 KB, compressed with gzip | +41% (32% to 53%) | 1.06× (1.04 to 1.13) |
| JSON, 10 KB, compressed with gzip | +43% (38% to 46%) | 1.01× (0.97 to 1.02) |

The larger the JSON, the more of the time is `JSON.parse()`, which is the same for all three.

## On Node.js 22

The gap is much larger on Node.js 20 to 23. Express 5.3.0 changes the prototypes of every request's `req` and `res`, and in those versions V8 then makes a new hidden class for each property that's added to the object, so none of its caches fit the next request. Node.js 24 and 26 don't do that. The fork avoids it by letting the server make `req` and `res` [with the app's prototypes](/api/application#appserveroptions). Measured on 2026-12-28 and 29 with Node.js 22.24.0, twice on six of GitHub's runners with four and five kinds of CPU, 7 rounds each; the middle result, and the range:

| App | Server | Change from Express 5.3.0 | Fastify was | Fastify is |
|---|---|---|---|---|
| hello | `app.listen()` | +276% (209% to 309%) | 4.5× | 1.23× |
| json | `app.listen()` | +278% (192% to 310%) | 4.5× | 1.24× |
| post-json | `app.listen()` | +254% (171% to 276%) | 4.3× | 1.23× |
| helmet and cors | `app.listen()` | +241% (164% to 264%) | 2.9× | 0.89× (slower) |
| hello | `http.createServer(app)` | +258% (205% to 307%) | 4.6× | 1.29× |
| post-json | `http.createServer(app)` | +242% (169% to 260%) | 4.2× | 1.24× |
| helmet and cors | `http.createServer(app)` | +216% (170% to 245%) | 2.9× | 0.91× (slower) |

"Fastify was" is how many times Express 5.3.0's requests per second Fastify serves there, and "Fastify is" the fork's. `http.createServer(app)` is this fast since 5.5.12. Without that change the same version was 4% to 14% faster than Express 5.3.0, and Fastify 2.8 to 4.5 times faster than the fork.

Three other ways to start an app change something on every request. With `hello` and the app with helmet and cors, on six more runners, 5 rounds each, against Express 5.3.0 started the same way; the middle result, and the range:

| Server | hello | helmet and cors |
|---|---|---|
| `http.createServer(app)` with an `upgrade` listener, as for WebSockets | +224% (196% to 309%) | +182% (156% to 250%) |
| `http.createServer((req, res) => app(req, res))` | +139% (118% to 182%) | +127% (111% to 154%) |
| The app mounted in another `express()` app | +149% (125% to 196%) | +131% (114% to 163%) |

With the last two, about one start of the app in 64 gains less, until the next start: `hello` +59% (48% to 68%) where the others had +184%, and with helmet and cors +57% (53% to 66%) where the others had +166%, measured on six runners with a function that calls the app. V8 finds the class of the last request's `req` and `res` in a cache with 64 places, at places it picks at random when the app starts. When both get the same place, each takes it from the other. Nothing else in these tables depends on that, nor does Node.js 24.

For the second one, pass [`app.serverOptions()`](/api/application#appserveroptions) first, and the server makes `req` and `res` for the app. For a mounted app, `express.Router()` does the same without the cost, unless it needs settings of its own. 
The same three with Node.js 24.24.0, on six runners with four kinds of CPU:

| Server | hello | helmet and cors |
|---|---|---|
| `http.createServer(app)` with an `upgrade` listener, as for WebSockets | +54% (50% to 62%) | +42% (35% to 58%) |
| `http.createServer((req, res) => app(req, res))` | +30% (18% to 40%) | +32% (23% to 44%) |
| The app mounted in another `express()` app | +42% (34% to 47%) | +37% (30% to 48%) |

There, a function that calls the app costs `hello` 16% of the requests per second, and a mounted app 22% ([how to avoid it](/advanced/best-practice-performance#let-the-server-make-the-apps-requests)).

## On Node.js 26

Measured on 2026-12-29 with Node.js 26.15.0 and `app.listen()`, on six of GitHub's runners with three kinds of CPU, 5 rounds each; the middle result, and the range:

| App | Change from Express 5.3.0 | Fastify is |
|---|---|---|
| hello | +54% (31% to 57%) | 1.17× (1.13 to 1.26) |
| json | +63% (38% to 66%) | 1.20× (1.11 to 1.28) |
| mw10 | +62% (39% to 63%) | 1.25× (1.18 to 1.42) |
| post-json | +69% (44% to 86%) | 1.20× (1.09 to 1.21) |
| Six routers of five routes each | +73% (37% to 79%) | 1.23× (1.16 to 1.37) |
| helmet and cors | +61% (40% to 79%) | 1.00× (0.95 to 1.01) |
| A small file, with `express.static()` | +8% (4% to 12%) | 0.77× (slower) |

## Other kinds of request

What an app also answers, on 5.5.12. Each app gives the same answer in Express and in Fastify, apart from the headers that only Express sends, and the short text that Express puts in a redirect. Measured on 2026-12-29 on six of GitHub's runners with three kinds of CPU, 5 rounds each, one server after the other; the middle result, and the range:

| Request | Change from Express 5.3.0 | Fastify is |
|---|---|---|
| A handler that throws, and an error handler that answers with JSON | +44% (39% to 64%) | 1.24× (1.16 to 1.27) |
| The same, from an `async` handler | +42% (39% to 60%) | 1.21× (1.12 to 1.24) |
| A 404 with JSON, in an app with five routes | +69% (52% to 75%) | 1.21× (1.14 to 1.31) |
| `res.redirect()` | +32% (23% to 35%) | 1.30× (1.20 to 1.40) |
| A query string with six values, sent back as JSON | +58% (47% to 75%) | 1.25× (1.23 to 1.32) |
| A `Buffer` of 1 KB | +33% (29% to 34%) | 1.25× (1.20 to 1.35) |
| A stream piped to the response | +20% (19% to 23%) | 0.72× (slower) |
| `req.ip`, `req.protocol` and `req.hostname` behind a proxy, sent back as JSON | +82% (69% to 101%) | 0.95× (0.89 to 1.05) |
| `DELETE`, answered with a 204 | +34% (27% to 38%) | 1.10× (1.04 to 1.13) |
| A small JSON answer to a request with a browser's 13 headers | +61% (43% to 67%) | 1.20× (1.14 to 1.21) |

## Answer times below full load

The requests per second on this page are of servers that get as many requests as they can answer. Most servers get far fewer, and then the time an answer takes matters more.

Here requests come at random moments, at a set average rate, over 100 kept connections. Each time is counted from the moment the request was due, so a pause of the server counts for every request that waits for it. A small JSON answer at 15,000 requests a second:

| | Half of the answers within | 99 of 100 within | The server's CPU time for each |
|---|---|---|---|
| Express 5.3.0 | 47 µs | 278 µs | 27.8 µs |
| This fork, 5.x | 34 µs | 108 µs | 20.4 µs |
| This fork, `6.x` | 32 µs | 99 µs | 18.9 µs |
| Fastify | 30 µs | 88 µs | 17.7 µs |
| `node:http` | 28 µs | 84 µs | 16.6 µs |

The time that 99 of 100 answers take at most, for other rates and apps:

| App | Requests a second | Express 5.3.0 | 5.x | `6.x` | Fastify |
|---|---|---|---|---|---|
| A small JSON answer | 5,000 | 140 µs | 88 µs | 84 µs | 87 µs |
| | 25,000 | 486 µs | 141 µs | 130 µs | 108 µs |
| An API in six routers | 5,000 | 129 µs | 93 µs | 87 µs | 83 µs |
| | 15,000 | 266 µs | 116 µs | 98 µs | 86 µs |
| A small JSON answer with helmet and cors | 3,000 | 168 µs | 123 µs | 116 µs | 130 µs |
| | 10,000 | 302 µs | 144 µs | 131 µs | 149 µs |

Measured on 2027-01-01 with 5.5.22 and 6.0.0-rc.13, on six of GitHub's runners with five kinds of CPU, 7 rounds of 5 seconds each; the middle of all 42 rounds. Every framework has its default headers. 5.5.22 was in each run twice, and the two came out up to 11 µs apart in the second table, so smaller differences there say nothing.

- **Against Express 5.3.0**, the slowest answers gain the most: at 25,000 requests a second, 99 of 100 come within 141 µs in place of 486.
- **Against Fastify**, half of the answers are 3 to 5 µs later on 5.x and 1 to 3 µs later on `6.x`. With helmet and cors, 5.x is level with it, and `6.x` ahead.
- **CPU time.** 5.x uses 1.15 to 1.20 times as much as Fastify for the two small apps and 1.01 to 1.02 times with helmet and cors; `6.x` 1.07 to 1.11 and 0.95 to 0.96 times. For the small JSON answer that's about Fastify's lead at full load: 1.17 to 1.21 times here and 1.18 to 1.21 there on an EPYC 9V74, and 1.06 to 1.10 here and 1.11 to 1.15 there on a 9V45. Every server needs more time for a request when fewer come: `node:http` 19.9 µs at 5,000 a second, and 15.1 µs at 25,000.

## Answers that wait

Most handlers wait for something before they answer, such as a database. Here the handler waits 20 ms and then sends a small JSON answer. A client with 50 connections can't get more than 2,500 answers a second then, whatever the framework:

| | 50 connections: answers a second | CPU time, next to Fastify's | 1,000 connections: answers a second | CPU time, next to Fastify's |
|---|---|---|---|---|
| Express 5.3.0 | 2,382 | 1.44× (1.39 to 1.46) | 34,116 | 1.70× (1.56 to 2.01) |
| This fork, 5.x | 2,391 | 1.15× (1.10 to 1.18) | 41,604 | 1.16× (1.13 to 1.22) |
| This fork, `6.x` | 2,394 | 1.10× (1.08 to 1.18) | 41,293 | 1.10× (1.06 to 1.14) |
| Fastify | 2,399 | 1 | 42,065 | 1 |

With 1,000 connections the server is close to its limit, and there 5.x serves 24% more answers than Express 5.3.0 (15% to 63%), and about as many as Fastify (9% fewer to 1% more). What a framework saves in such an app is CPU time, not waiting time.

Memory isn't different either. On Node.js 24, an open connection without a request takes 2.6 KB in every one of them, and a request that waits 6.3 KB on 5.x, 5.9 KB on `6.x`, 6.2 KB on Express 5.3.0, 5.4 KB on Fastify and 4.6 KB on `node:http`.

The times are from 2027-01-01, with 5.5.22 and 6.0.0-rc.13, on six of GitHub's runners for each column, 7 rounds each: the middle result, and the range.

## Fastify with a response schema

Fastify's guide says that a schema for the response makes its JSON 2 to 3 times faster. The other numbers on this page are without one, as Express has no such schema. With one, for three sizes of answer:

| JSON answer | Fastify with a schema, against Fastify without | This fork on 5.x, against Fastify with a schema |
|---|---|---|
| 67 bytes | 2% more requests per second (0% to 8% more) | 22% fewer requests per second (19% to 32% fewer) |
| 20 users, 2 KB | 11% fewer (2% to 16% fewer) | 10% fewer (3% to 22% fewer) |
| 200 users, 21 KB | 25% fewer (15% to 31% fewer) | 10% more (1% fewer to 18% more) |

So on Node.js 24 a schema doesn't make Fastify faster, except a little for the smallest answer: `JSON.stringify()` is faster now than the code that Fastify makes from the schema. A schema still has its other use: a field that isn't in it stays out of the answer.

Measured on 2027-01-01 with Fastify 5.12.8 and Node.js 24.24.0, on six of GitHub's runners with three kinds of CPU, 7 rounds each: the middle result, and the range.

## A new connection for each request

The other speeds on this page are for connections that stay open and carry one request after the other. Some clients and proxies open a new one for each request instead. nginx did so by default before version 1.29.7.

A small JSON answer, on 5.5.22 and 6.0.0-rc.12 with 5.5.22's fixes. Measured on 2027-01-01 on six of GitHub's runners with three kinds of CPU, 5 rounds each, both kinds of connection in the same run. The time is the server's CPU time for one request; the middle result, and the range:

| | On a kept connection | On a new connection | That is |
|---|---|---|---|
| Express 5.3.0 | 41 µs (18 to 69) | 124 µs (47 to 150) | 2.6× (2.2 to 3.3) |
| This fork, 5.x | 23 µs (13 to 40) | 88 µs (40 to 117) | 3.0× (2.8 to 3.8) |
| This fork, `6.x` | 22 µs (12 to 36) | 86 µs (39 to 112) | 3.1× (3.1 to 4.0) |
| Fastify | 19 µs (12 to 30) | 76 µs (38 to 103) | 3.4× (3.2 to 4.1) |

Opening and closing a connection is work for Node.js and the operating system, whatever the framework. So the frameworks are closer together than on kept connections: 5.x serves 24% (12% to 35%) more requests per second than Express 5.3.0, in place of 69% (37% to 76%), and Fastify is 1.06 times faster than 5.x (1.03 to 1.09), in place of 1.19 (1.11 to 1.36).

Keeping the connections saves more than any choice of framework here. [Express behind proxies](/guide/behind-proxies#keep-the-connections-between-the-proxy-and-the-app) has the settings for it.

## Files

`express.static()` and `res.sendFile()` next to Fastify's `@fastify/static`, on 5.5.12. Express is ahead here, and most of all for a file the browser already has, which it asks for with the `ETag` and gets a `304 Not Modified` for. Measured on 2026-12-28 on six of GitHub's runners with three or four kinds of CPU, 9 rounds each, one server after the other; the middle result, and the range:

| Request | Change from Express 5.3.0 | Fastify is |
|---|---|---|
| `express.static()`, a file of 12 bytes | +10% (9% to 15%) | 0.75× (slower) |
| `express.static()`, a file of 100 KB | +6% (3% to 10%) | 0.81× (slower) |
| `express.static()`, a `304` for the file of 100 KB | +29% (24% to 36%) | 0.53× (slower) |
| `res.sendFile(file)`, 12 bytes | +7% (5% to 10%) | 0.94× (slower) |
| `res.sendFile(name, { root, maxAge })`, 12 bytes | +9% (8% to 11%) | 0.92× (slower) |

## Other frameworks

Requests per second from the run on the EPYC 9V74 above, the middle one of the three CPUs:

| Scenario | Express 5.3.0 | This fork | Koa | polka | Hono | Fastify | `node:http` |
|---|---|---|---|---|---|---|---|
| hello | 36,643 | 56,387 | 45,110 | 70,166 | 65,008 | 66,141 | 71,421 |
| json | 31,955 | 53,981 | 41,565 | 67,526 | 61,846 | 64,605 | 69,834 |
| params | 34,158 | 56,099 | 40,746 | 66,109 | 61,488 | 68,566 | 70,250 |
| mw10 | 33,771 | 54,250 | 42,570 | 64,230 | 51,254 | 68,218 | 71,766 |
| routes100 | 22,997 | 53,219 | 26,626 | 61,309 | 55,357 | 65,181 | 50,141 |
| post-json | 18,626 | 34,680 | 21,624 | 36,438 | 36,773 | 44,874 | 51,114 |
| not-found | 46,134 | 60,266 | 48,803 | 67,997 | 56,285 | 63,418 | 62,262 |
| query | 18,770 | 47,350 | 26,677 | 55,696 | 45,731 | 57,731 | 58,544 |

Framework versions: Express 5.3.0, Fastify 5.12.8, Koa 3.3.0, Hono 4.13.19, polka 0.5.2. Load generator: autocannon 9.0.0.

## Starting

What a serverless cold start or a restart waits for after Node.js itself has started: a new process loads the framework, makes a "Hello World" app, listens, and answers its first request. The middle of 41 processes each, on one of GitHub's runners (AMD EPYC 9V45, Node.js 24.24.0), on 2026-12-28:

| Server | Files loaded | Time | With Node's [compile cache](../advanced/best-practice-performance.md#keep-the-compiled-code-between-starts) |
|---|---|---|---|
| Express 5.3.0 | 126 | 60.0 ms | 53.0 ms |
| This fork | 80 | 50.0 ms | 43.9 ms |
| Fastify | 247 | 82.8 ms | 66.8 ms |
| Koa with `@koa/router` | 62 | 50.3 ms | 45.7 ms |
| Hono | 29 | 42.0 ms | 38.5 ms |
| `node:http` | 0 | 13.9 ms | 14.0 ms |

"This fork" is the version after 5.5.10, which took 51.2 ms. To run it, start the Measure workflow with the task `start`: see [`benchmarks/compare`](https://github.com/abedmurrar/express/tree/master/benchmarks/compare#starting).

### The first requests

A new process also answers its first requests slowly, because V8 has yet to compile the code, and to find out what to optimize. This is the CPU time of a small API with two middleware and `express.json()`, which gets one request after the other:

| | Express 5.3.0 | This fork, 5.x | This fork, `6.x` | Fastify |
|---|---|---|---|---|
| From the start of the process until it listens | 105 ms | 90 ms | 80 ms | 164 ms |
| The first request | 6.8 ms | 6.4 ms | 7.3 ms | 5.6 ms |
| Each of requests 11 to 100 | 312 µs | 248 µs | 235 µs | 200 µs |
| Each of requests 1,001 to 10,000 | 85 µs | 61 µs | 59 µs | 51 µs |
| The first 10,000 requests, without the start | 985 ms | 715 ms | 705 ms | 602 ms |

Fastify answers with less CPU time from the first request on, but starts later. It has made up for that after 3,700 to 6,900 requests next to 5.x, and after 4,600 to 8,600 next to `6.x`, depending on the CPU. So a process that ends sooner, as many serverless ones do, takes less CPU time on this fork.

The first request takes longer on `6.x` than on 5.x mostly because it does what 5.x has done before: the `debug` package, which 5.x loads, opens `stderr`, and with that Node.js sets up its code for sockets and streams. From the start of the process to the first answer, `6.x` takes 8% less CPU time than 5.x.

Measured on 2027-01-01 with 5.5.22 and 6.0.0-rc.13 on Node.js 24.24.0: the first two rows on six of GitHub's runners, the others on six more, with the middle of 41 processes on each. The table has the middle of the six. The time includes what Node.js itself needs to start, and its other threads.

## Earlier runs

On 2026-11-21, before any speed work, the first three changes (vendoring `router` and `send`, the coverage gate, Biome) were measured on a laptop (Intel Core i5-1135G7): every scenario was within about 3% of Express 5.3.0, the noise between runs. Those runs are the `foundation-*` files in `benchmarks/results`.
