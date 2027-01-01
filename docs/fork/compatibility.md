---
title: Compatibility promise
description: The fork is a drop-in replacement for Express 5.3.0 on Node.js 22, 24 and 26, and community middleware keeps working. How that is checked.
---

# Compatibility promise

## The promise

- **Drop-in for Express 5.3.0.** On Node.js 22, 24 and 26, an app that runs on Express 5.3.0 runs on the fork's `master` branch unchanged, with the same responses byte for byte. The only exceptions are bug fixes, each listed in [History.md](https://github.com/abedmurrar/express/blob/master/History.md). Deprecation warnings may be added.
- **Community middleware keeps working.** `req` and `res` stay Node's `IncomingMessage` and `ServerResponse` with the Express helpers on them. The `(req, res, next)` and `(err, req, res, next)` signatures stay, `app.use`, `Router` and sub-app mounting behave the same, and the package still loads with `require('express')` and exposes the same properties.
- **Breaking changes go elsewhere.** They go to the separate `6.x` line, never to `master`. Even there, a change that breaks community middleware is dropped or made opt-in.

## How it's checked

Every pull request has to pass all of these before it merges:

| Check | What it does |
|---|---|
| Differential harness | Sends the same requests to Express 5.3.0 (installed from npm) and to the fork: more than 800 hand-written scenarios and more than 3,300 generated ones covering every `res` method and `req` property, combined with app settings, HTTP methods, paths and headers. Responses and error logs must be byte-identical, apart from differences listed on purpose. |
| Unusual values | Calls every request, response and app method, body parser and static option with 58 unusual values, such as `undefined`, `NaN`, `''`, a line break, a `Symbol` or an object with no prototype, on Express 5.3.0 and on the fork: about 8,000 calls over a real server. The response, the logged errors and any error that nothing catches must be the same, apart from differences listed on purpose. |
| Public methods | Wraps every method and getter of the app, request, response, router and route, on Express 5.3.0 and on the fork, and requires each of more than 1,100 apps and requests to call the same ones. So code that replaces one, such as `res.send` or `res.set`, keeps working. |
| Request fuzzing | Sends random requests to Express 5.3.0 and to the fork and requires the same answers: random route tables, paths, query strings and proxy headers; random bodies (JSON, forms, text and raw, compressed or cut short, in several charsets); and random `Accept*`, `Range` and conditional headers, many of them damaged. |
| Replaced parts | Runs 600 random apps with middleware that replaces or changes parts of `req` and `res` (a `res.end`, `res.writeHead`, `res.setHeader` or `res.send` of its own, other request headers, a type or status set in advance), as compression, sessions, loggers and method overrides do, before one of 33 ways of answering, on both, and requires the same answers. |
| Middleware together | Runs 300 random apps with one to five of 15 popular packages (`compression`, `express-session`, `cookie-session`, `helmet`, `cors`, `morgan`, `cookie-parser`, `method-override`, `multer`, `express-rate-limit`, `hpp`, `passport`, `vhost`, `body-parser` and `on-headers`) in any order and with several options, before 29 ways to answer, on both. Each app gets up to four requests that keep their cookies. Requires the same answers and the same lines in the log. |
| Requests and routes that change | Runs 300 random apps on both in which handlers change the request or the routes on the way: the URL, the method, the parameters or the base URL, or a layer of any router, which is added, removed, moved, copied or given another function. Requires the same calls of the same handlers, each with the same URL, base URL, path, parameters and route, and the same answers. |
| Settings, and apps inside apps | Random lists of steps that change settings, mount apps, add engines and locals, render views and send requests in between: after each step every app has the same settings as on Express 5.3.0, and each answer is the same |
| Several requests at once | Random apps with two to six requests in them at the same time, which go on in a random order each time their handlers wait: each request sees and answers only what is its own, exactly as it does alone. Once with a connection for each request, and once with all of them on one HTTP/2 connection |
| Body parser options | Gives 6,000 random requests to one to three of `express.json()`, `express.urlencoded()`, `express.text()` and `express.raw()` in a row, with usual and odd options, such as `limit: '20b'`, `verify` functions that throw, or a `type` function that changes a header, on both, and requires the same options to be refused, the same `req.body` and the same errors with their fields. |
| Files | Runs 300 random ways to send files with `express.static()`, `res.sendFile()` and `res.download()`, with random options, asks each for six files with random conditional and `Range` headers, and paths that try to leave the folder, and requires the same answers, the same error in the callback and the same one in the error handler. |
| Response methods | Runs 600 random apps under random settings, each asked five times for up to three calls such as `res.set()`, `res.type()`, `res.append()` or `res.cookie()`, with usual and odd values, before one that answers, on both, and requires the same answers with their headers in the same order, and the same results and errors of the calls. |
| Views | Runs 300 random apps with `res.render()` and `app.render()`: view folders, template engines, settings, locals, an app inside another and 45 view names, some missing or outside of the folder, on both, and requires the same answers, the same options for the engine and the same results in the callback. |
| Handlers that fail | Runs 300 random apps whose middleware, routes, error handlers and `app.param()` callbacks throw, reject or pass on 17 kinds of errors, at once or later, call `next()` twice, or go on after they have answered, on both, and requires the same handlers in the same order, with the same errors and the same answers. Another 300, with files, views, redirects and body parsers too, must not end the fork's process, as some do on Express 5.3.0. |
| What goes in comes back | Checks rules that need no other Express, for 300 random inputs each: a file with any name can be fetched, a form and a compressed JSON body arrive as they were sent, `HEAD` has the headers of `GET`, and parameters, queries, cookies, download names, redirects, links and JSONP give back what the app or the client passed. Whom `trust proxy` believes, the order of a file's conditional headers and the list that `OPTIONS` gives are checked against small models of the standards. A comparison can't find a bug that Express 5.3.0 has too. |
| Other random inputs every week | The random tests above use the same inputs on every run, so that a failure is always about the change that is tested. Every Monday they also run with 48 other seeds on 5.x and on 6.x. On 2027-01-01, other seeds found a request that ended the process, and an answer that got lost after an error |
| Shared state | Damages every object a handler can get from a request (`req.accepts*`, `req.range`, `req.query`, `req.params`, `req.body` and the like) and sends the same request again: the answer must not change, and no object may come back. |
| Ecosystem check | Runs body-parser, cors, helmet, morgan, cookie-parser, express-session, compression, multer, passport and express-rate-limit on both, including multi-request flows such as sessions, and requires byte-identical responses and log lines. |
| Middleware test suites | Runs the own test suites of cors, express-session, multer, express-rate-limit, http-proxy-middleware, express-openapi-validator, express-fileupload, express-basic-auth, hpp, express-mongo-sanitize, express-http-proxy, express-slow-down, express-list-endpoints, express-static-gzip, express-xss-sanitizer, express-mung and swagger-ui-express (2,080 tests that pass on 5.3.0) against both. Every test that passes on 5.3.0 must pass on the fork. |
| App test suites | Runs the own test suites of Google's functions-framework (120 tests), firebase-functions (1,000) and Parse Server (5,724) on both, once a week. Every test that passes on 5.3.0 must pass on the fork, and on 5.x all of them do. On 6.x, 5 of Parse Server's fail by two [breaking changes](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md): a hop count in `trustProxy` throws, and a JSON body with a `__proto__` key gets Express's 400 instead of Parse Server's. |
| Frameworks | Runs an app of each of NestJS, the MCP SDK, Apollo Server, tRPC and express-ws, one with Socket.IO on its server, and one behind the AWS Lambda adapters `serverless-http` and `@codegenie/serverless-express`, on Express 5.3.0 and on the fork's package, and requires the same status, headers and body for every request. |
| View engines | Renders a page with each of pug, ejs, hbs, express-handlebars, nunjucks, mustache-express, twig and liquidjs on both, by name, with its extension, from a callback, with `app.render()` and with an error in it, and requires the same answers. |
| More middleware | Runs 28 more packages, each in an app of its own, on both, and requires the same status, headers, body and log lines: apicache, better-sse, celebrate, cls-rtracer, connect-flash, connect-history-api-fallback, connect-timeout, cookie-session, express-http-context, express-interceptor, express-jwt, express-minify, express-prom-bundle, express-promise-router, express-urlrewrite, express-validator, express-winston, Feathers, graphql-http, i18next-http-middleware, method-override, pino-http, React Router's server, response-time, routing-controllers, serve-index, sirv and vhost. |
| Random apps over HTTP/2 | On 6.x, runs 600 random apps on an HTTP/1.1 server and on an HTTP/2 one, with handlers that set headers in every way or fail in every way, and requires the same status, headers and body, and the same handlers in the same order. |
| Middleware over HTTP/2 | On 6.x, runs express-session with a store that answers later, compression, passport, vhost, morgan, on-headers, multer and http-proxy-middleware on an HTTP/1.1 server and on an HTTP/2 one, and requires the same status, headers and body. So do 300 more of the random apps under "Middleware together", without `cookie-session`, which can't set a cookie over HTTP/2. |
| Express next to other frameworks | Runs Express's router, body parsers and static files on connect's and polka's servers and in Fastify (`@fastify/express`), Koa, Hono, h3 and connect inside an Express app, and an app given requests that no server made (node-mocks-http, light-my-request), on both, and requires the same answers. Next.js 16, Astro 7 and SvelteKit 3 behind an Express server were compared by hand on 2026-12-28, with the same result. |
| Jest | Tests an app with Jest on both, with faked timers, spies on Express and on Node's modules, and `express`, `fs` or `http` mocked, and requires the same answers and the same number of calls. |
| Bun, Deno and bundling | Runs an app under Bun, under Deno, and on Node.js as one file made by esbuild, on Express 5.3.0 and on the fork's package, and requires the same status, headers and body for every request. See [Bun, Deno and bundlers](#bun-deno-and-bundlers). |
| Monitoring tools | Runs an app under Sentry, Datadog, New Relic, Elastic and OpenTelemetry on Express 5.3.0 and on the fork's package, and requires them to record the same route names, middleware and errors, Datadog's Code Security to report the same weaknesses, and its App and API Protection and Aikido's firewall to block the same attacks. With npm's layout and with pnpm's. See [Monitoring tools](#monitoring-tools). |
| Security suite | Checks auth guards against path tricks, header injection, redirect targets, prototype pollution, path traversal and requests that claim another HTTP version. |
| Frozen `Object.prototype` | Runs an app that froze `Object.prototype` before it loaded Express, as some do against prototype pollution, and requires the same answers from both. |
| Advisories | Every day, looks up the npm versions our 30 copied packages follow, Express 5.3.0 and our dependencies in npm's security advisories. `npm audit` in your app can't match an advisory to one of our copies, so this check does. |
| Robustness suite | Talks to a real server over raw sockets: clients that leave in the middle of a body or a response or before the handler runs (no crash, no file or socket left open, `req.signal` aborted), also at random moments in random apps, next to Express 5.3.0, bodies sent one byte at a time, a slow reader of a large file (the server must hold back, not buffer the file), pipelined requests answered in order, nothing carried over between requests on a keep-alive connection, bodies at and over the parser limits, ranges of a large file, and 500 requests at once. |
| Memory check | Sends batches of requests for each benchmark scenario and checks that the heap, after a full garbage collection, does not grow from one batch to the next. It also checks that it fails when every request is kept on purpose. Another test sends the longest headers Node accepts, a different one each time, and checks that less than 5 MB stays in use. |
| Coverage gate | 100% of statements, branches, functions and lines of `lib/`. |
| Mutation testing | Stryker makes small changes to Express's own code (`src/*.ts`, the vendored `router` and `send`), one at a time, and runs the tests on each: a change no test notices is a gap in the tests. Pull requests that change the code or the tests test the changed mutants again, and a weekly run tests all of them. The score must stay at 94 or more; the full run of 2026-12-27 on the master line scored 94.27 over 4,473 mutants, and each one that survived has a written reason or a new test. |
| Instruction count | Counts the CPU instructions per request, with valgrind, in thirteen scenarios, on the pull request and on its base branch. A scenario more than 1% above the base fails the pull request (counted three times first). Unlike timings, instruction counts don't depend on the machine's load. |
| Test matrix | The full test suite on Node.js 24 and 26 on the 6.x line (22, 24 and 26 on master), on Linux and Windows. |
| Next Node.js | Every week, the test suite on the newest alpha of Node.js 27, which comes out in April 2027, on Linux and Windows and for both lines. The fork uses Node's HTTP server more directly than Express 5.3.0 does, so this shows a change in Node.js that would break it months before the release. |

Bug fixes are the one intended difference. Each fix comes with a regression test that fails before the change and passes after, and is listed in the changelog.

## If something breaks

**`Cannot find module 'router/lib/layer'`, or another package Express 5.3.0 installs?** Some package loads it without listing it as its own dependency. It worked because npm puts Express's dependencies where every package finds them, and the fork has its own copies inside instead. Install the missing one next to it. Parse Server 9 needs this:

```sh
npm install router@2.2.0
```

The version matters here: `router` 2.3.0 no longer sets `layer.params`, which Parse Server 9 reads for every batch request, so saving several objects at once fails with it, on Express 5.3.0 as well.

If your app or a middleware package behaves differently on the fork than on Express 5.3.0 in any other way, that's a bug in the fork. Please [open an issue](https://github.com/abedmurrar/express/issues) with a small example.

## Monitoring tools

Tools such as Sentry, Datadog, New Relic, Elastic, OpenTelemetry and Aikido patch Express while it loads, to record route names, middleware and errors, or to block attacks. They work on the fork as on Express 5.3.0, with nothing to configure, whether the app loads it with `require` or `import`. Install the fork under the name `express` ([Install](./install)), because the tools look for a package of that name.

- **If you rely on Datadog's protection or Aikido's firewall, use 5.5.11 or later, or 6.0.0-rc.6 or later.** Before that they missed attacks in request bodies: [GHSA-7j43-f6hg-7x5w](https://github.com/abedmurrar/express/security/advisories/GHSA-7j43-f6hg-7x5w). The points below say what each tool missed.
- **Datadog's App and API Protection: update from 5.4.0 to 5.5.9.** In those versions it doesn't see the bodies that `express.json()`, `express.urlencoded()`, `express.text()` and `express.raw()` read, so it neither reports nor blocks an attack in one. Attacks in the URL, the query and the parameters are found. If you can't update, use the npm `body-parser` package in place of `express.json()` and the others: Datadog sees what that one reads.
- **Datadog's Code Security: update from 5.4.0 to 5.5.9.** In those versions it doesn't follow input from a body, so it misses a weakness such as a file name taken from `req.body`. It also reports a weak hash in `express/lib/utils.js` for every response with an `ETag`. That one is a false alarm: the hash only tells whether a page changed, and Datadog ignores it on Express 5.3.0.
- **Aikido's firewall (Zen), started with `--require @aikidosec/firewall/instrument`: update from 5.4.0 to 5.5.9.** In those versions a handler added with `app.use()` isn't protected against an attack in the body. Handlers of routes are, and with `require('@aikidosec/firewall')` all are.
- **Elastic: update from 5.4.0 to 5.5.9.** In those versions its agent doesn't report an error that no error handler of the app took. Everything else is recorded.
- **With pnpm, update from 5.4.0 to 5.5.10**, or set `nodeLinker: hoisted` in `pnpm-workspace.yaml`. By default pnpm keeps the fork in a folder with its own name, `@abedmurrar/express`, and in those versions most tools don't find it there. Aikido's firewall doesn't block an attack in a body or a route parameter. Datadog's Code Security finds no weakness, and Datadog and OpenTelemetry record the requests without their routes. Elastic names a route in a router without the path the router is mounted at, `/users/:id` for `/api/users/:id`, and New Relic doesn't time `res.render()`. Sentry records everything, and Datadog's App and API Protection finds the same attacks.
- **Update from 5.4.0 to 5.5.4.** In those versions Sentry and Datadog didn't find the router: no route names and no middleware, and Sentry didn't report the errors that handlers threw. On a version you can't update, `Sentry.setupExpressErrorHandler(app)`, after your routes, brings the error reports back.
- **New Relic stops some versions of Node.js.** With its agent 14.16.0, Node.js 24.15 to 24.19, 25.8 and later, and 26.0 to 26.6 end at start with `Assertion failed: (next_channel_index_) < (kMaxChannels)`. That happens without Express too, and on 24.17 with agent 14.13.0 as well. Use Node.js 22, 24.20 or later, or 26.7 or later.
- **New Relic on 6.x.** The time of a `res.render()` that has to look for the template's file is named `Truncated/View/…`, because 6.x looks for it without blocking. In production that's the first render of each template. The rest is the same.
- **Aikido's firewall doesn't protect an app on 6.x.** It supports Express 4 and 5 only. On the fork's 6.x it finds an attack in the URL's query, but not one in a body or a route parameter. Stay on 5.x if you rely on it. Datadog's App and API Protection works on both.
- **Elastic and OpenTelemetry on 6.x.** Both support Express 4 and 5 only. On the fork's 6.x, Elastic names a route in a router without the path the router is mounted at, and OpenTelemetry records the HTTP request without a route. The [diagnostics channels](/api/diagnostics) work on both lines.

## Bun, Deno and bundlers

The fork is made for Node.js, and its speed is measured there. It also answers as Express 5.3.0 does on Bun 1.5 and Deno 2.9, and in an app that a bundler turned into one file. An automatic check compares the two on Bun, on Deno and bundled with esbuild. These were compared by hand on 2026-12-28, with the same result: webpack, Rollup, Rolldown, Bun's bundler, ncc, Vercel's file tracer (`@vercel/nft`), Node.js single executable applications and Yarn's Plug'n'Play.

The fork also makes a bundle smaller. The app of that check, minified by esbuild:

| | Size | Compressed with gzip |
|---|---|---|
| Express 5.3.0 | 833 kB | 279 kB |
| The fork, 5.x | 359 kB | 85 kB |
| The fork, 6.x | 348 kB | 80 kB |

- **On Bun, update from 5.5.9.** In that version `req` had no URL and no method on Bun, so every request got a 404. Node.js and Deno weren't affected.

## Electron apps

An app packaged with `electron-builder` or `@electron/packager` works as on Express 5.3.0, except on **version 5.5.5**: there it stops at start with `Cannot find module './node_modules/router'`. The router is in a folder named `node_modules` inside the package, where the monitoring tools look for it, and both packagers leave out such a folder. Later versions have a second copy of the router outside that folder, which Express loads when the first one is missing.

An app whose main process is bundled (with esbuild, webpack, Rollup or another bundler) isn't affected, and neither are servers.
