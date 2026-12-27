# Closing the gap to Fastify: where the instructions go, 2026-12-22

The plan behind the roadmap row "Close the gap to Fastify". It counts the CPU instructions each framework runs per request, on the same requests, and ranks what Express does that Fastify doesn't. Each item becomes its own pull request, proven by the instruction-count table CI already makes, and none may change a response.

## How this was measured

- **The requests** are the ones `benchmarks/count` sends: a real `http.IncomingMessage` and `http.ServerResponse` on an in-memory socket, with the same eight scenarios (`hello`, `json`, `params`, `mw10`, `routes100`, `post-json`, `not-found`, `query`).
- **The servers** are the same apps as in `benchmarks/compare/servers.ts`:
  - this fork's `master` at `5c2a2d71`;
  - Express 5.3.0 from npm;
  - Fastify 5.12.8;
  - plain `node:http`.

  [`speed/worker.mts`](speed/worker.mts) builds them all. Every framework's first response was checked for status and body: Fastify and `node:http` answer with the same bodies as Express.
- **The count:**
  - valgrind 3.19.0 `--tool=cachegrind --cache-sim=no` (the build CI pins);
  - CI's Node flags: `--single-threaded --predictable --hash-seed=1 --random-seed=1 --initial-old-space-size=512 --no-allocation-site-pretenuring`;
  - one process that sends 30,000 requests and one that sends 40,000. The difference divided by 10,000 is the count per request.
- **The machine:** Node.js 24.17.0, on a laptop. The absolute numbers differ a little from CI's (CI counts `hello` at about 72k on `master`), so compare within these tables only.
- **Where the time goes:** V8's sampling profiler (`--cpu-prof --cpu-prof-interval 50`) over 100,000 requests per scenario. That gives shares, not counts.

To repeat one count:

```sh
npm run build && npm --prefix benchmarks/compare install
valgrind --tool=cachegrind --cache-sim=no --cachegrind-out-file=/dev/null \
  node --single-threaded --predictable --hash-seed=1 --random-seed=1 \
  --initial-old-space-size=512 --no-allocation-site-pretenuring \
  research/speed/worker.mts fastify hello 40000
```

## Instructions per request

### Calling the app as `app(req, res)`

This is how `http.createServer(app)`, `https.createServer(options, app)` and supertest call it, and how `benchmarks/count` measures it.

| Scenario | `node:http` | Fastify 5.12.8 | Express 5.3.0 | Fork `master` | Fork ÷ Fastify | Fork vs 5.3.0 |
|---|---|---|---|---|---|---|
| hello | 22.1k | 25.1k | 86.2k | 79.2k | 3.15× | −8% |
| json | 26.6k | 30.1k | 99.3k | 87.8k | 2.92× | −11% |
| params | 22.6k | 25.9k | 87.9k | 81.2k | 3.13× | −8% |
| mw10 | 22.3k | 26.9k | 104.1k | 96.1k | 3.57× | −8% |
| routes100 | 48.3k | 26.5k | 127.6k | 121.0k | 4.57× | −5% |
| post-json | 47.4k | 55.7k | 137.1k | 123.2k | 2.21× | −10% |
| not-found | 24.2k | 29.2k | 100.5k | 100.2k | 3.43× | 0% |
| query | 41.7k | 40.9k | 142.0k | 104.4k | 2.55× | −26% |

Fastify adds 3k to 8k instructions to what `node:http` needs for the same answer. The fork adds 57k to 76k.

`routes100` is cheaper on Fastify than on `node:http`, because the `node:http` version tries 100 regular expressions one by one, which is what Express's router does too.

### On a server made by `app.listen()`

There, `req` and `res` are made with the app's prototypes, so `app.handle()` has nothing to swap. The `fork-listen` worker makes them the same way.

| Scenario | Fork, `app(req, res)` | Fork, `app.listen()` | The swap costs | Fastify | Fork ÷ Fastify on `app.listen()` |
|---|---|---|---|---|---|
| hello | 79.2k | 52.2k | 27.0k (34%) | 25.1k | 2.08× |
| json | 87.8k | 60.9k | 27.0k (31%) | 30.1k | 2.02× |
| params | 81.2k | 54.2k | 27.0k (33%) | 25.9k | 2.09× |
| mw10 | 96.1k | 68.9k | 27.1k (28%) | 26.9k | 2.56× |
| routes100 | 121.0k | 93.9k | 27.0k (22%) | 26.5k | 3.54× |
| post-json | 123.2k | 96.2k | 27.0k (22%) | 55.7k | 1.73× |
| not-found | 100.2k | 73.1k | 27.1k (27%) | 29.2k | 2.50× |
| query | 104.4k | not counted yet | | 40.9k | |

The swap costs a flat 27k instructions per request, whatever the route does. That is more than Fastify's whole request.

**Counted again on CI on 2026-12-27** (run 52035394419, Node 24.24.0), now that the instruction count has a `listen` scenario: `hello` takes 68.46k instructions on `app(req, res)` and 39.90k as `app.listen()` serves it, so the swap costs 28.56k, 42% of that count. In time (`measure.yml`, run 52037418097, the medians of 18 runs each): 7.84 µs against 5.33 µs, so 2.5 µs. An earlier timing on a busy laptop gave about 13% of the request, which was too low.

## Where the fork's instructions go

These are the sampling profiles on the `app.listen()` path, as shares of all samples.

- **Node's header functions:** `setHeader`, `getHeader`, `_storeHeader` and `writeHead` take about 15% in every scenario. One `res.send('Hello World!')` makes 4 `setHeader` and 5 `getHeader` calls:
  - `ETag` is read twice;
  - `req.fresh` reads `ETag` and `Last-Modified` even when the request has neither `If-None-Match` nor `If-Modified-Since`;
  - `res.json()` sets and reads `Content-Type` once more than `res.send()`.

  Fastify sends its headers in one `writeHead` call.
- **The ETag:** hashing the body takes 5–6% of every response that has a body. Fastify sends no ETag by default.
- **The router:**
  - In `routes100`, `next()` and path matching take 19% (13% and 6%). The 99 routes before the one that matches cost about 0.4k instructions each: 41.7k in all, against Fastify's 1.4k.
  - In `mw10`, ten middleware add 16.7k instructions, about 1.7k each. Fastify's ten `onRequest` hooks add 1.8k in all. Profiled on 2026-12-23 with 50 middleware, about 10% went to the `debug` package with DEBUG off, and `next()` made a `processParams()` callback for every layer, though a layer without params needs none. [#211](https://github.com/abedmurrar/express/pull/211) puts the router's three debug calls behind `debug.enabled`: CI's count, ten middleware -0.99%, every scenario down. Running a layer without params inline in `next()` saved 3.4% on ten middleware but added 1.0% to `params`, with or without `processParams()` split in two (each counted on CI from a branch), so it was left out. A narrower version, only a middleware without params going straight to `trimPrefix()`, counted worse: ten middleware -0.32%, `params` +1.18%. Any added branch in `next()` costs the param path about 1.2%, wherever it goes, which points at V8 treating the larger function differently rather than at the work added; a further attempt needs to leave `next()`'s size alone. What's left per middleware is `next()` itself, `trimPrefix()` and `handleRequest()`'s `try` and promise check.
- **The 404:** `not-found` costs 21k more than `hello`. The extra work is finalhandler building its HTML page and removing the headers already set. Fastify's 404 costs 4k more than its hello.
- **The body:** `post-json` costs 44k more than `hello`, against 31k more on Fastify and 25k on `node:http`. The extra work is in reading the body (raw-body), checking its type and decoding it.
- **Garbage collection:** 4–5% in every scenario.

## The plan, biggest saving first

Each item is one pull request. Each PR shows CI's instruction-count table, and must not change a response: the differential tests against Express 5.3.0 and the middleware suites decide that.

1. **Make the prototype swap cheap, or unnecessary.** It saves up to 27k per request (22–34%) for apps that call `http.createServer(app)` themselves, and in every supertest suite.
   - **First, find out why it costs so much:** `Object.setPrototypeOf` on two objects shouldn't cost 27k instructions. The likely cause is that V8 can't keep its fast paths (inline caches) in Node's HTTP code for objects whose prototype changed. Check it with `--trace-deopt` and a micro-count of the swap on its own.
   - **Then choose:** a cheaper swap; a server helper that gives `http.createServer` the same constructors `app.listen()` passes (opt-in, so it changes nothing for existing apps); or both.
   - **Constraint:** `req` and `res` must still have the app's prototypes, because middleware relies on them.
   - **Done ([#203](https://github.com/abedmurrar/express/pull/203)):** the swap itself is the cost, not what follows it. Timed on its own (Node 24.17.0), making a `req` and `res` pair takes about 0.8 µs and swapping both adds about 1.9 µs: 0.75 µs for `req` and 1.15 µs for `res`, the same ratio as their own properties (27 and 42), and the same whatever prototype they're swapped to. The objects keep fast properties, objects swapped to the same prototype share a map, and a server's deopts and inline-cache transitions are the same with and without the swap (`--trace-deopt`, `--log-ic`). So V8 moves every property on each swap, and no cheaper swap exists. `app.serverOptions()` gives a server made with `http.createServer()` the classes `app.listen()` uses, which removes the swap there; `http.createServer(app)` and supertest suites that pass the app keep it.
2. **Cut the router's per-layer cost.** It saves up to 41k with 100 routes, and about 1.7k per middleware.
   - A fast path for middleware mounted at `/`, which matches every path without running a regular expression. **Already there:** router 2.2.0's `layer.slash`, which the fork keeps.
   - An index of static path prefixes that narrows down which layers to try. It must keep the order layers were added in, which decides which handler runs. See the static-route index of the fork described in [forks.md](forks.md). **Done on 6.x** ([#166](https://github.com/abedmurrar/express/pull/166)), on path-to-regexp 9: 100 routes -27.3% instructions.
   - **Measured on 2026-12-23** (Node 24.17.0, `layer.match()` timed on its own, each case in a fresh process): a layer that doesn't match costs about 16 ns, nearly all of it the regular expression. One that matches costs about 94 ns for a static path and 197 ns with a param. Of those, `Object.keys(match.params)` takes about 70 ns, because path-to-regexp's params object has a null prototype, which V8 keeps in dictionary mode (`%HasFastProperties` is false). A static path or a mount path has no params, so [#205](https://github.com/abedmurrar/express/pull/205) skips the call for them. **Merged on 2026-12-25**, through #209, which contains it: CI's count before merging was hello -0.57%, 10 middleware -0.56%, 100 routes -0.21%.
   - **A literal-prefix check before each expression, again:** removed in #59 because the instruction counts went up (100 routes +12%). Timed per request with this version (`String.prototype.startsWith`, then a case-folding loop only when that fails), 100 routes went from about 13.7 µs to 11.4 µs a request. Timing and the instruction count disagreed, so CI counted it in a draft, [#206](https://github.com/abedmurrar/express/pull/206): 100 routes +4.09%, the other scenarios within 0.5%. Closed. The benchmark's routes are `/r0/:id` to `/r99/:id` and the request is `/r99/abc`, so in a case-insensitive router (the default) the `startsWith` fails for almost every layer and the folding loop runs after it: two checks, then the expression anyway. My timing used routes with distinct first letters, where `startsWith` alone rejects them.
3. **Fewer header calls in `res.send` and `res.json`.**
   - `req.fresh` checks the request's conditional headers first, and reads the response's headers only when there are some.
   - Read `ETag` once.
   - `res.json` stops setting and reading `Content-Type` twice.

   That's three to five header calls fewer per response.

   **Done for the first bullet** ([#207](https://github.com/abedmurrar/express/pull/207)): `req.fresh` takes about 3 ns instead of 94 ns for a request without a conditional header. **Merged on 2026-12-25**; CI's count before merging: hello -2.85%, `json` -2.51%, 100 routes -1.63%, `not-found` and `post-json` within 0.4%. The other two would drop calls an app's override of `res.get` or `res.set` sees, as upstream PR 7516 did, which the roadmap declines: `res.json`'s first `res.set` is in Express 5.3.0, and `req.fresh` asks `res.get` for the `ETag` whenever the request is conditional.
4. **A cheaper 404.** Build finalhandler's page with less work, and look at the header removal. The status, headers and body must stay byte for byte the same.

   **Measured on 2026-12-23** (Node 24.17.0, in process, each piece timed on its own): a 404 takes about 10.2 µs a request against 8.3 µs for a 200.
   - The four `setHeader` calls the page needs take about 820 ns, most of it Node checking each name and value; the three `removeHeader` calls take about 55 ns. Both stay.
   - The two `replaceAll()` calls on the message take about 70 ns each when they find nothing, which is almost always: `includes()` first takes about 10 ns. Merged from our finalhandler fork ([#213](https://github.com/abedmurrar/express/pull/213)).
   - `encodeUrl()` of the path takes about 135 ns: two replacements that find nothing. A test that the URL has nothing to encode first brings it to about 26 ns, with the same results on every UTF-16 code unit and 300,000 random URLs. Merged from our encodeurl fork ([#213](https://github.com/abedmurrar/express/pull/213)). It also speeds up `res.location` and `res.redirect`.
   - The rest is the wait: a request with no body is still readable when finalhandler runs, so every 404 is written in the request's `'end'` event, after `onFinished()` attaches its listeners. Writing at once saves about 1.3 µs, but it changes the order of events, so it is a 6.x row in the roadmap.
5. **The body path in `express.json()`.** Profile `post-json` on its own, and compare raw-body and type-is with Fastify's content-type parser for a small JSON body.

   **Measured on 2026-12-23**, a 39-byte JSON body, in process: about 9.6 µs a request without a body parser, 12.5 µs with a minimal one (`'data'` and `'end'` listeners, `Buffer.concat`, `JSON.parse`), and 14.5 µs with `express.json()`. So reading the stream costs about 2.9 µs whatever parses it, and body-parser adds about 2.3 µs. Its profile is spread out: `JSON.parse` in `json.js`, type-is and content-type parsing the `Content-Type`, raw-body's listeners, `TextDecoder`, and `debug()` calls. body-parser is vendored from npm, not from a fork, so the work starts with forking it (decided on 2026-12-22: fork all 7 of the packages not yet vendored from a fork).

   **Profiled on 2026-12-25** (Node 24.17.0, `express.json()` with a 32-byte body on one keep-alive connection, `--cpu-prof` over 50,000 requests): Express's own code is about 20% of the samples, spread over body-parser (3.5%), raw-body (2.7%), type-is (2.2%), content-type (0.4%) and the charset decoder (0.4%); the rest is Node.
   - type-is's `mimeMatch()` alone was 1.3%: it splits the expected and the actual type on `/` on every call, and with `express.json()`'s default type they are the same string. `typeis()` now takes an equal type as a match first (abedmurrar/type-is#3): `typeis('application/json', ['application/json'])` went from about 234 to 103 ns, and with `; charset=utf-8` from about 419 to 158 ns. `mimeMatch()` itself is public as `typeis.match()`, which takes any two strings, so it keeps 2.1.0's checks. Merged as [#218](https://github.com/abedmurrar/express/pull/218): `post-json` -1.23% instructions.
   - Each request with a `utf-8` body made its own `TextDecoder` and fed it every chunk in streaming mode: about 276 ns for a small body. `src/charset.ts` now keeps the chunks and decodes them once at the end with one shared decoder, which TextDecoder defines to give the same text: about 97 ns. Merged as [#219](https://github.com/abedmurrar/express/pull/219): `post-json` -1.93% instructions, the other scenarios within 0.05%.
   - The five `debug()` calls a JSON request makes cost about 7 ns each with debugging off, timed, and about the same behind `if (debug.enabled)`. Timing undersells it: CI's count for the router's three guarded calls (#211) is ten middleware -0.99%, so the same guards were counted on CI in body-parser, `send` and finalhandler on 2026-12-26, against master and next to the same branch without them: `post-json` +0.14% (without them -0.02%), `not-found` -0.27% (-0.20%), `static` -8.17% (-7.23%). Not taken: under 1% on `static`, for 31 edited lines in three packages, and nothing for a JSON body. On the 6.x line the opposite holds: `util.debuglog`'s `enabled` is a getter that runs a function each time, which costs more than the disabled call it would skip, and CI counted the guards there at ten middleware +2.79% and `post-json` +1.24% (#223), so 6.x keeps plain calls.
6. **The ETag.** It must keep its value, so the only options are hashing less often (a cache for a repeated body) or hashing faster. Measure whether either is worth it; it may not be.

   **Measured on 2026-12-23: not worth it.** The ETag is 7.4% of a hello request's profile on a server made with `app.serverOptions()`. The SHA-1 is already Node's one-shot `crypto.hash()`. A cache would be keyed by the body's bytes, since `res.send` hands the ETag function a Buffer: a hit saves 145 to 215 ns and a miss costs as much more, so it helps only when most bodies repeat. A won't-do row in the roadmap has the numbers.
7. **Allocations.** Look at what each request allocates once the items above are done; garbage collection is 4–5% today.

   **Measured on 2026-12-23** with V8's sampling heap profiler, counting objects already collected (`HeapProfiler.startSampling` with `includeObjectsCollectedByMinorGC` and `includeObjectsCollectedByMajorGC`, every 256 bytes), over 20,000 hello requests on a server made with `app.serverOptions()`: about 8.9 KB a request. About 2.6 KB of that is Express's own code:
   - the router's `handle`, `handleRequest` and `next`: about 1.6 KB, the closures and their contexts that one request through the router makes;
   - `res.set`: about 590 B;
   - `generateETag`: about 220 B, the tag's strings;
   - `app.set` (through `app.get`), parseurl and `res.send`: about 340 B.

   The rest is Node: making `req` and `res`, `_storeHeader`, `setHeader` and the socket's writes. [#209](https://github.com/abedmurrar/express/pull/209) takes about 240 bytes off the router's part: `restore()`'s two arrays, and the `router.param()` record a request without params never reads. **Merged on 2026-12-25**; CI's count before merging: hello -4.36%, `json` -3.81%, 10 middleware -3.85%, `not-found` -2.94%, 100 routes -2.57%. The router's closures are the one large piece Express owns, and cutting them means moving the request's state into one object, a rewrite of the router's `handle`. A smaller idea doesn't pay: comparing the field's length before `toLowerCase()` in `res.set`, so `Content-Length` and `ETag` skip the lower-cased copy, takes 13.7 ns against 14.7 ns.
8. **Content negotiation in `res.format()`.** Profiled on 2026-12-26 (Node.js 24.17.0, `--cpu-prof` on the count worker, the `format` scenario: a browser's Accept header and a route with `json` and `html`): Express's own code was 41% of the samples, and `req.accepts()` about 25%. On every request it handed the Accept header to negotiator, which parsed it and ranked each type against each of its entries (content-type's `parse()` alone was 4.1%, from negotiator's `specify()`).

   **Done:** `req.accepts()` remembers its answer for an Accept header and a list of types, in one map of lists per header (as `setCharset` keeps one map per charset), each map at most 100 entries, headers up to 1,024 characters. On CI: `format` -32.50% instructions, the other scenarios within 0.05%, and 10.44 µs a request against 14.66 µs, 28.8% less ([#265](https://github.com/abedmurrar/express/pull/265)).
9. **Form bodies.** `express.urlencoded()` put every body through qs, though the extended query parser has read flat strings without it since 5.4.0.

   **Done** ([#268](https://github.com/abedmurrar/express/pull/268)): both use one flat parser, `src/flat-query.ts`, which looks for `%` and `+` in each key and value only when the whole string has one. CI's count: a contact form with six fields (`post-form`) -23.75%, `query` -1.19%, the others within 0.05%. Reading each key before calling `Object.hasOwn` was counted too, and was slower (`post-form` 121.11k instructions against 120.47k).
10. **`express.static` for a small file.** A `static` scenario came first ([#271](https://github.com/abedmurrar/express/pull/271)). It reads the file on the main thread, because Node's thread pool moved the count by 4.45% between two runs of the same build; now it moves by 0.06%. In the profile of 2026-12-26, the file calls (`open`, `stat`, `read`, `close`) are about a third of the samples and Express's own code 26%.

   **Done** ([#273](https://github.com/abedmurrar/express/pull/273)): `send` resolves a root that resolves to itself once, joins the path without normalizing it a second time, and `express.static` parses the original URL only for the path `/`. CI's count: `static` -7.4%, the others within 0.2%.

   **Not taken:** `stat.mtimeMs` in place of `stat.mtime`, whose getter builds a Date and defines a property on the first read (2.6% of the samples). A `setHeaders` function is handed the same `stat` and can change `mtime`, which `Last-Modified` and the ETag then follow.

11. **What is left on `app.listen()`.** Profiled on a CI runner on 2026-12-27 (`measure.yml`, at 5.5.2 and the docs merged after it), the `listen` scenario: Node's own code 50.7% of the samples (8.1% is the ETag's hash), Express's 23.6%, native code 15.2%, the harness 5.2%, garbage collection 4.0%. So if Express's code cost nothing, a "Hello World!" would be about 1.3 times as fast. No function stands out: making `req` and `res` with the app's prototypes 3.7%, the router's `handleRequest` 2.9% and `next` 2.5%, `res.send` 2.8%, `app.handle` 2.5%, `res.header` 2.4%, `_handlesMethod` 1.3%.

   **Done:** the method is looked up in lower case, where `_handlesMethod()` and `dispatch()` each lower-cased it. CI's count: `listen` -1.47%, the scenarios that reach a route -0.47% to -0.81%, the others within 0.25%.

   **Not taken:** building the final handler only when a request reaches it. Every scenario moved by at most 0.25%.

## Still to measure (run later)

- The `query` scenario on the `app.listen()` path. Its run was stopped part way.
- The same tables for `6.x`, after its own changes.
- Requests per second on a quiet machine, with `benchmarks/compare`: CI's benchmark workflow, not a laptop. Item 1 should show there only for `http.createServer(app)` servers, because the benchmark uses `app.listen()`.
