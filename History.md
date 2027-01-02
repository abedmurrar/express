Unreleased (fork)
=================

## ⚡ Performance

* After an error, a router goes past the routers and apps in it at once, as it does without one, when none of them has anything for the request (6.x). It still leaves on the same turn of the event loop as Express 5.3.0.

## 🧪 Tests

* Body parsers, static files, `res.sendFile()`, `res.render()`, routers and apps call back inside the call or on a later turn of the event loop, whichever they do on Express 5.3.0: `test/fork-callback-turns.ts`. The bug that 5.5.24 fixed was one of that kind, and no comparison of answers showed it.
* `test/property/failing-handlers.ts` knows that a slash which Express 5.3.0 cuts off a `req.url` stays on the fork, also when a second call of `next()` brings the request back to it.

## 📝 Docs

* MIGRATING-6.md, after running about 110 of its claims on Express 5.3.0 and on 6.x: which of Express's errors were instances of the npm `http-errors` classes on Express 5, when a `req.on('end')` listener still runs before a 404 or error page, and what `app.get('x-powered-by')` returns once the app has set it.

6.0.0-rc.17 / 2027-01-02
========================

## 🐞 Bug fixes

* Over HTTP/2, `Object.keys(req)` no longer lists `headersDistinct` and `trailersDistinct` after they were read, as over HTTP/1.1 (6.x).
* A request leaves a router on the next turn of the event loop when the last thing in it is a router or an app with nothing for the request, as on Express 5.3.0 (since 6.0.0-rc.8). With two or more of them mounted at the same path it left at once, so a handler after that router ran before the code that a middleware has after its `next()`, such as `next(); req.late = true`.

## 🧪 Tests

* `test/property/changing.ts` also compares what runs inside `next()` and what on a later turn with Express 5.3.0. It no longer makes apps that Express 5.3.0 itself fails on, and `test/property/leaving.ts` has more tries for the two orders in which a file and a leaving client can come.

6.0.0-rc.16 / 2027-01-02
========================

## 🐞 Bug fixes

* A second answer to a client that has left does nothing, as on Express 5.3.0 and 5.x (6.x). After `res.send()`, `res.json()`, `res.sendStatus()` or `res.redirect()` to such a client, `res.headersSent` was `true`, and the next answer or header threw `ERR_HTTP_HEADERS_SENT`. Found by the random apps of `test/property/leaving.ts`.
* A `GET` that a middleware turns into an `OPTIONS` request gets the automatic answer with the methods from the same router as on Express 5.3.0. With four or more routers at one path that have middleware of their own, and a middleware that rewrote `req.url` on the way too, the request went on into the routers after it, since 5.5.17. Found by the random apps of `test/property/changing.ts`.

6.0.0-rc.15 / 2027-01-01
========================

## ⚡ Performance

* Answers to `HEAD` requests from `res.send()`, `res.json()`, `res.sendStatus()` and `res.redirect()` leave with all their headers in one `writeHead()` call, as those to `GET` do: 3% to 10% less CPU for a small one. A `HEAD` cost more than the same `GET`.

## 🐞 Bug fixes

* Over HTTP/2, `res.setHeaders()` works, such as with the headers of a `fetch()` answer. So do `res.getRawHeaderNames()`, `req.headersDistinct`, `req.trailersDistinct`, and `res.addTrailers()` with a list of pairs. Node.js has them over HTTP/1.1 only, so a handler that used one answered with a 500, got `undefined`, or sent a trailer named `0`.

## 🧪 Tests

* Clients that leave at a random moment, in random apps: `test/property/leaving.ts`. Handlers, callbacks and error handlers get what they get on Express 5.3.0, every file is closed, and nothing ends the process, also with `compression`, `express-session`, `morgan` and `multer`. No difference in 2,100 such apps on 5.x, apart from what already depends on the moment in Express 5.3.0. On 6.x the clients also leave over HTTP/2, by canceling the request or with the connection.
* The comparisons with Express 5.3.0 know that `req.query` is kept for the request on 6.x, so a package that changes it, such as `hpp`, is compared too. It does nothing on Express 5.3.0.
* A random test that fails says what differed, not only which random app it was. And `test/property/changing.ts` leaves out the documented difference for a rewritten `req.url` also when a parameter's handler had changed it before.

6.0.0-rc.14 / 2027-01-01
========================

## 🐞 Bug fixes

* Security: over HTTP/2, `res.sendFile()`, `res.download()` and `express.static()` close the file when the client has left before it was opened (6.x). It stayed open until the process ended, and enough canceled requests could use up the files a process may open. Node.js takes `res.socket` away then, so the response looked like one that is still to be sent. It now stays, and isn't writable, as over HTTP/1.1, which also helps packages from npm that serve files with `send` or `serve-static`. HTTP/1.1, 5.x and Express 5.3.0 don't have this bug. See [GHSA-8452-x8v7-vv63](https://github.com/abedmurrar/express/security/advisories/GHSA-8452-x8v7-vv63).

## 🧪 Tests

* Several requests at once in random apps don't get in each other's way: `test/property/interleaved.ts`. Two to six requests are in an app at the same time and go on in a random order, from one wait of their handlers to the next. Each must see and answer exactly what it does alone, down to its URL, parameters, body, `res.locals` and headers: on 5.x what it does alone on Express 5.3.0, and on 6.x what it does alone on 6.x, also with all requests on one HTTP/2 connection.
* Random tests that keep a line for each call of a handler stop at 1,000 lines. The mutation run plants mistakes that send a request round without end, and two of these tests then filled the memory of the machine.

## 📝 Docs

* A new part of [Express behind proxies](https://abedmurrar.github.io/express/guide/behind-proxies#keep-the-connections-between-the-proxy-and-the-app) is about keeping the connections between a proxy and the app: how an nginx before 1.29.7 does it, and why `server.keepAliveTimeout` has to be longer than the proxy's limit, which is 60 seconds for nginx and 5 for Node.js.
* The benchmarks page has the work of a request that comes on a new connection, next to one on a kept connection, on Express 5.3.0, this fork and Fastify.
* The benchmarks page has the time an answer takes when a server gets fewer requests than it could answer, on Express 5.3.0, this fork, Fastify and `node:http`. At 15,000 small JSON answers a second, 99 of 100 come within 108 µs on 5.x, 99 µs on `6.x`, 88 µs on Fastify and 278 µs on Express 5.3.0.
* The benchmarks page has answers that wait 20 ms, as for a database, and the memory that connections take: with 1,000 connections 5.x serves 24% more of them than Express 5.3.0 and about as many as Fastify. It also has Fastify with a response schema, which on Node.js 24 makes its JSON slower for all but the smallest answer.
* The benchmarks page has the CPU time of a new process until it listens and for its first 10,000 requests, which matters for serverless functions: Fastify has made up for its slower start after 3,700 to 6,900 requests.

6.0.0-rc.13 / 2027-01-01
========================

## 🐞 Bug fixes

* Everything in 5.5.22 (its section is further down): an error that a `res.end()` of middleware throws for a 304 of `res.sendFile()` or `express.static()` reaches the app's error handler. The rest of it is in 6.0.0-rc.12 already.

## 🧪 Tests

* Random apps with several of 14 popular packages from npm, in any order, give the same answers over HTTP/2 as over HTTP/1.1 (6.x). `cookie-session` is left out, because it can't set a cookie over HTTP/2.
* Random apps whose handlers change the request or the routes on the way call the same handlers as on Express 5.3.0: `test/property/changing.ts`. They rewrite the URL, the method, the parameters or the base URL, and add, remove, move, copy or wrap a layer of any router. In 15,000 such apps the only difference was the documented one, a `req.url` rewritten at the mount path itself.
* Settings, and apps inside apps, are the same as on Express 5.3.0 after each step of random lists of steps: `test/property/settings.ts`. They change settings, mount apps, add engines and locals, give every request or response of an app something of its own, render views, and send requests in between. The only differences were four documented ones: a refused value isn't kept, `app.path()` has one slash between two mount paths, a router gives the request back to the outer app, and a cached view follows its settings. On `6.x` also those of the [migration guide](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md): no `X-Powered-By`, no hop count in `trust proxy`, an inner app that follows the outer one's routing settings, a missing view that reaches the callback, and no slash at the end of `app.path()`.
* Each test file runs in a process of its own (`pool: 'forks'` in `vitest.config.js`), not in a thread. On Windows a process that a test started could inherit the output of one that another test started at the same moment, which then waited for both to end: `test/fork-frozen-prototypes.ts` ran out of time for that twice.

## 📝 Docs

* The [benchmarks page](https://abedmurrar.github.io/express/fork/benchmarks) has the speed over HTTP/2 on `6.x`, next to Fastify's, and how much less work a request is than on Express 5.3.0 with each of 16 popular middleware.

6.0.0-rc.12 / 2027-01-01
========================

## ⚡ Performance

* An HTTP/2 server with `app.serverOptions()` serves 10% to 15% more small answers per second, and 27% more from an app inside another (6.x; the middle of twelve machines, from 3% fewer to 34% more). The options now have `Http2ServerRequest` and `Http2ServerResponse` classes with the app's prototypes, so none is changed for each request: `http2.createSecureServer({ key, cert, allowHTTP1: true, ...app.serverOptions() }, app)`. And the names of common headers are no longer made lower-case again for each answer. Fastify was 1.32 to 1.65 times as fast over HTTP/2 and is 1.14 to 1.31 times; with the same headers it's 1.02 to 1.14 times. A 404 asks once whether a header is set, where it removed ten, and gets 5% more requests per second (from 4% fewer to 11% more), as many as Fastify's. See the [benchmarks](https://github.com/abedmurrar/express/blob/6.x/docs/fork/benchmarks.md#http2-on-the-6x-line).

## 🐞 Bug fixes

* Security: over HTTP/2, a header with several values that has one, such as `Location`, `ETag` or `Content-Language`, no longer ends the process (6.x). They're joined with commas, where HTTP/1.1 sends a line for each. Node.js throws for them when the answer is sent, and then for the error page too, as the header was still there. With `res.set('Location', req.query.to).send('ok')` a request with `?to=/a&to=/b` was enough, and with an array of the app's own, a 404 behind it. The error page takes `Content-Language` away, so with that one it took an answer from a callback, such as a database's. The security notice: [GHSA-mx52-vjvx-cwpg](https://github.com/abedmurrar/express/security/advisories/GHSA-mx52-vjvx-cwpg).
* Over HTTP/2, a header with a space or a tab at the start or end of its value arrives (6.x), such as a `Content-Security-Policy` that ends with `; `. HTTP/2 doesn't allow them there, and some clients, Node.js's own among them, left the whole header out. They are taken off, as a client does over HTTP/1.1. It costs about 1% of an HTTP/2 request's instructions.
* Over HTTP/2, a `HEAD` request for a file that's missing, or a folder, gets its answer (6.x). `res.sendFile()` never went on, so the client waited, and the callback of `res.sendFile()` and `res.download()` got `ECONNABORTED` for every `HEAD` request. `morgan`, and other middleware that asks `on-finished`, logged such a request before its answer, as `HEAD / - -`. Node.js ends the stream of a `HEAD` request at once, so `res.socket.writable` was `false`; it's `true` now until the response ends.
* Over HTTP/2, the answer to a `HEAD` request drops what is written or piped to it, as over HTTP/1.1 (6.x). With `fs.createReadStream(file).pipe(res)` the file stayed open after each `HEAD` request, which Express answers from every `GET` route, and `await pipeline(stream, res)` never went on. Node.js does the same without Express. `res.sendFile()` and `express.static()` weren't affected.
* Over HTTP/2, `res.writeHead()` and `res.addTrailers()` drop the headers about an HTTP/1 connection too (6.x). `res.writeHead(upstream.statusCode, upstream.headers)`, to pass on the answer of another server, gave a 500 when it had a `Transfer-Encoding`, and such a trailer ended the process. And `res.writeHead(200, null)` works.
* Over HTTP/2, `res.setHeader()` and `res.appendHeader()` return the response, as over HTTP/1.1 (6.x), so `res.setHeader('X-A', '1').end()` works.
* Security: over HTTP/2, a header that isn't allowed throws the same error as over HTTP/1.1 (6.x). Node.js checks headers over HTTP/1.1 only. With `res.set('X-Name', req.query.name)` a client could put a line break in the answer, for a proxy that turns it into HTTP/1.1 to make two headers of. With a name from the client, such as `res.set(req.query.name, 'yes')`, a bad one cut the answer off, and ended the process when it was a trailer's. This is for `res.set()`, `res.append()`, `res.setHeader()`, `res.appendHeader()`, `res.writeHead()`, `res.writeEarlyHints()` and `res.addTrailers()`.
* Over HTTP/2, `req.signal` aborts when the client leaves before the end of the answer, and only then (6.x). It aborted after every whole answer to a GET or POST, never for a HEAD request, and not when it was first read after the client had left.
* Over HTTP/2, `req.ip` and `req.protocol` are right in the response's `'finish'` and `'close'` too, where access logs read them (6.x). Node.js takes the connection from the request before these events, so they were `undefined` and `http`, also over TLS. `req.socket` keeps the addresses, the ports and `encrypted`.
* Over HTTP/2, `express-session` works (6.x). It calls `res._implicitHeader()`, which Node.js has for HTTP/1 only, so with a store that takes a moment, such as Redis, the client got a protocol error for every answer, and a 404 ended the process.
* Over HTTP/2, `req.headers.host` and `req.get('host')` have the host (6.x), which HTTP/2 clients send as `:authority`. Both were `undefined`, so `vhost` and other middleware that reads them didn't find it. `:authority` replaces a `Host` that a client sends too, as RFC 9113 says.
* Over HTTP/2, middleware that replaces both `res.write()` and `res.end()`, to log or count the body, gets the text of `res.end(text)` once (6.x). Node.js calls `res.write()` for it over HTTP/2 only.
* After an error, in an app with several routers or apps mounted at the same path, a client gets what a handler wrote before it called `next(err)`, as on Express 5.3.0. Since 5.5.15 and 6.0.0-rc.8 it got nothing before the connection closed.
* Everything in 5.5.21 (its section is further down): a body for `express.text()` with malformed bytes in `gb18030`, `gbk`, `gb2312`, `euc-jp` or `iso-2022-jp` no longer ends the process when it arrives in pieces. The security notice: [GHSA-3hxg-j9f5-qr9h](https://github.com/abedmurrar/express/security/advisories/GHSA-3hxg-j9f5-qr9h).
* `res.statusCode = Number(req.query.status)` no longer lets a client end the process. For `?status=x` that is `NaN`, which Node refuses when the response is sent, and refused again for the error page, where nothing catches it. The client gets a 500 now. Express 5.3.0 ends the process too; `res.status()` always refused such a number.

## 🧪 Tests

* Random apps run over HTTP/1.1 and HTTP/2, and must give the same answers (6.x): 300 whose handlers set headers in every way, and 300 whose handlers fail in every way. They found the process that ended and the `HEAD` requests without an answer.
* Popular middleware is compared over HTTP/1.1 and HTTP/2 (6.x): `express-session` with a store that answers later, `compression`, `passport`, `vhost`, `morgan`, `on-headers`, `multer` and `http-proxy-middleware`. The [HTTP/2 docs](https://github.com/abedmurrar/express/blob/6.x/docs/api/application.md#http2) name the packages that don't always work there: `cookies`, with `cookie-session`, and `multer`, `express-fileupload` and `formidable` for a form sent without a length.
* The random tests can run with any seed. With 72 other seeds, eight of them failed: one found the crash with malformed bodies that 5.5.21 fixes, and seven met differences from Express 5.3.0 that are documented, or cases of their own that they judged wrongly. These stopped each run before it could find more; 144 more seeds then found the difference in the answer above. Requests for a part of a file and for a type that the app doesn't have are now common enough to get some in every run.
* A new workflow runs the random tests with other seeds every week, on 5.x and 6.x, and by hand: `.github/workflows/random-tests.yml`, or `node scripts/random-tests.js <first seed> <how many>`. It prints the smallest input that shows a failure, and its seed.

6.0.0-rc.11 / 2026-12-31
========================

## ⚡ Performance

* From 5.5.20 (the numbers in its section are of 5.x): a long ASCII body leaves in one write with `app.disable('etag')` too.

## 🐞 Bug fixes

* Security: update if you use an earlier 6.0.0 candidate. A request that claims HTTP/2 in its request line, on an HTTP/1 server, is answered as one of HTTP/1.1 (6.x), as Express 5.3.0 and 5.x do. Before, one such request could end the process: [GHSA-w4f8-cj4g-pq35](https://github.com/abedmurrar/express/security/advisories/GHSA-w4f8-cj4g-pq35).
* Security: `express.static()` doesn't deliver a file for a path that disguises it, such as `/%61dmin/report.pdf` or `//admin/report.pdf` for `/admin/report.pdf` (6.x). On Express 5 such a request got the file past an `app.use('/admin', checkLogin)` in front, which is compared with the path as it was written. A link with a doubled slash, such as `/static//app.css`, is a 404 now: see [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#expressstatic-takes-plain-paths-only).
* Over HTTP/2, `res.set()`, `res.append()`, `res.setHeader()` and `res.appendHeader()` drop the headers about an HTTP/1 connection: `Transfer-Encoding`, `Keep-Alive`, `Upgrade`, `Proxy-Connection`, `HTTP2-Settings` and `TE` (6.x). Node.js drops `Connection` itself, but throws for these when the answer is sent. An app that sets one, as when it passes on the headers of another server, got a 500 for its answers, no answer at all to a `HEAD` request, and for a file or another stream that's piped the process ended.
* Over HTTP/2, an answer that breaks off is an error for the client (6.x). When a handler failed after it had sent a part of its answer, the stream was closed as after a whole one, so the client took the part for all of it. Now it's closed with `INTERNAL_ERROR`, also for a file that gets shorter while it's sent. The other streams of the connection go on. Over HTTP/1.1 the connection is closed, as before.
* Everything in 5.5.20 (its section is further down): an `app.param()` callback that fails after `next()`, a folder found after the answer, and a `Trailer` header on a file no longer end the process; a file that changes while it's sent no longer leaves the client waiting or breaks the next response; and no `Content-Length` goes out next to a `Transfer-Encoding`.

## 🧪 Tests

* From 5.5.20, random handlers that fail, inputs that must arrive as they were sent, and three models of the standards. `express.static()` answers a disguised path with a 404 in them.

6.0.0-rc.10 / 2026-12-31
========================

## 🐞 Bug fixes

* Security: everything in 5.5.19 (its section is further down): a request with a compressed body can no longer give an app a body that `verify` hasn't seen, when two body parsers match the same request. And `express.urlencoded()` takes a `parameterLimit` of 2 ** 31 and more.

## 🧪 Tests

* From 5.5.18 (its section is further down), the tests for an app that gets a request whose headers are sent already. Its fix changes nothing on 6.x, where an app sends no `X-Powered-By`, so such an app answered here before.

6.0.0-rc.9 / 2026-12-31
=======================

## ⚡ Performance

* Everything in 5.5.17 (its section is further down): a request for one of many routers mounted at the same path, each with middleware of its own, runs only the middleware of the routers in front of it; `req.baseUrl` is put back after such routers; and Express loads after `Object.freeze(Object.prototype)`.

## 🐞 Bug fixes

* Everything in 5.5.16 (its section is further down): long `Accept` and `X-Forwarded-For` headers no longer keep up to 194 MB in use, a response made by hand gets its error page, compressed bodies are read from a stream of your own, and `defaultCharset` works in any letter case. The change to `app.path()` goes one step further on 6.x, see below.
* `app.path()` never ends with a slash (6.x). For an app mounted at `/` it gives `''`, as `req.baseUrl` does, where 5.x gives `/`, so `res.redirect(req.app.path() + '/login')` no longer sends the browser to a host named `login`. Code that compares `app.path()` with `'/'` has to compare it with `''`: see [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#apppath-doesnt-end-with-a-slash).
* With the view cache on, a view that isn't found calls the `app.render()` callback with the error alone, as without the cache and on 5.x (6.x). It got a second argument, `undefined`.
* On Node.js 27, `req.signal` of an HTTP/2 request is Express's too (6.x). The alpha releases have a `signal` of their own on HTTP/2 requests, which took its place: it can't be assigned, and Node decides when it aborts. Found by the first run of 6.x's tests on Node.js 27.

## 🚀 Improvements

* The release workflow creates the GitHub release in a job of its own, which can run again when GitHub answers with an error, as it did for 5.5.17. Before, that also published the version again, which npm refuses. The job that publishes to npm no longer has write access to the repository.

## 🧪 Tests

* The random comparisons with Express 5.3.0 of replaced parts, response methods, views, files and body parser options run on 6.x too, against Express 5.3.0 with 6.x's planned changes. They found that a replaced `res.end` always gets a `Buffer` on 6.x, which [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#a-replaced-resend-always-gets-a-buffer-from-ressend) now says, and the extra argument above.

6.0.0-rc.8 / 2026-12-30
=======================

## ⚡ Performance

* `res.redirect()` and `res.sendStatus()` give Node all their headers in one call, as `res.send()` and `res.json()` do, when nothing has set a header on the response before (6.x). The bytes are the same, and so is what a logger reads from the response afterwards. A redirect: 15.3% more requests per second (median of six GitHub runners, 7.3% to 22.9%), and Fastify is 1.09 times faster, where it was 1.28. `res.sendStatus(200)`: 11.0% more (3.9% to 14.4%).
* Everything in 5.5.15 (its section is further down): a request goes only into those of the routers and apps mounted at the same path that have a route for it; apps with many routers, middleware at a path, routes with an optional part, long URLs or `req.acceptsLanguages()` are faster too. The two changes to `req.query` aren't in 6.x, which has its own way to read it.
* Everything in 5.5.14 (its section is further down): `express.static()` passes a request without a file on faster, and `express.json()` a form. An API behind `express.static()` answers 11.5% more requests per second on 6.x (median of six GitHub runners, 8.1% to 17.1%). The faster `mergeParams` isn't in 6.x, whose own way takes fewer steps.
* An app in a router (`router.use('/blog', blog)`), and one that a function calls with `next`, as [vhost](https://www.npmjs.com/package/vhost) does, keep the prototypes of `req` and `res` too, as an app mounted with `app.use()` has since rc.7 (6.x): they set `req.app` and `res.app`, unless one of the two apps has added something to its `request` or `response`. With one middleware of its own, such an app answers 26% more requests per second either way (medians of six GitHub runners with five kinds of CPU, 21% to 34% and 24% to 30%). Fastify is 1.32 times faster there, where it was 1.7. See [the migration guide](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#a-mounted-app-sets-reqapp-instead-of-changing-prototypes).
* An app mounted in another is entered in fewer steps (6.x). For every request, Express looked whether the mounted app had added something to its own `request` or `response`. Now it makes these two objects when something first reads them, so an app that never does has nothing to look at. A small JSON answer from a mounted app: 5.4% more requests per second (median of six GitHub runners, 3.1% to 6.5%). Fastify is 1.26 times faster there, and 1.09 times with the same headers.

6.0.0-rc.7 / 2026-12-29
=======================

## ⚡ Performance

* Everything in 5.5.12 (its section is further down): an app with many routes skips the ones a path can't match, `http.createServer(app)` gives the server the app's classes as `app.listen()` does, `express.static()` and `res.sendFile()` do less for each file, and a compressed request body no longer keeps its request in memory.
* A server that takes WebSockets next to the app makes each `req` with the app's class too, and gives an upgrade request Node's own prototype back just before the `upgrade` listener gets it (Node.js 22.21 and 24.9 or later). On Node.js 24.24.0 such a server answers 9% more requests per second with a small app (8% to 11%), and 5% more with helmet and cors (4% to 8%), than when it made every `req` with Node's class (six GitHub runners with four kinds of CPU).
* A `304 Not Modified` from `res.send()` and `res.json()` gives Node all its headers in one call too, when nothing has set a header on the response before (6.x). It has the same bytes as before. It used to go the long way: `Content-Type` and `Content-Length` were set and then taken away again. A small JSON answer the client already has is answered 4% to 23% more often per second, 17% in the middle of six machines. Other answers are as fast as they were.
* An app mounted in another no longer changes the prototypes of `req` and `res`, unless it has added something to its own `request` or `response`: it sets `req.app` and `res.app`, and puts them back afterwards (6.x). A small mounted app answers 14% more requests per second (12% to 22%), and one with helmet and cors 11% (6% to 13%), on six GitHub runners with five kinds of CPU and Node.js 24.24.0. See [the migration guide](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#a-mounted-app-sets-reqapp-instead-of-changing-prototypes).

## 🐞 Bug fixes

* Everything in 5.5.12 (its section is further down): WebSocket listeners get a request they can set `req.query` on, an app can set a `req.originalRoute` of its own, and a layer removed with `delete router.stack[i]` no longer makes requests throw.
* A router with a route removed by `delete router.stack[i]` can be mounted at `/` again, as in Express 5.3.0: `use()` threw `Cannot read properties of undefined (reading 'slash')`. `router.listRoutes()` leaves the removed route out. To remove a route, `splice()` is still the better way: a request that gets as far as the hole throws, in Express 5.3.0 too.
* An app with such a removed route can be mounted on an app with other [routing settings](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md): that threw too, in the release candidates only.

## 🚀 Improvements

* In TypeScript, a handler behind a middleware such as `authenticate` keeps the types of its route's parameters: `req.params.id` is a `string`, where it was `string | string[]` (6.x). See [the migration guide](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#a-middleware-in-front-keeps-the-routes-parameter-types).

## 📝 Docs

* The performance page says how to [let the server make the app's requests](https://abedmurrar.github.io/express/advanced/best-practice-performance#let-the-server-make-the-apps-requests) with Socket.IO or a function that calls the app, 16% on Node.js 24, and that an app mounted in another costs 22%, where a router costs neither.
* The compatibility page links the security advisory for the versions in which Datadog's protection and Aikido's firewall missed attacks in request bodies, 5.4.0 to 5.5.10 and 6.0.0-rc.0 to rc.5: [GHSA-7j43-f6hg-7x5w](https://github.com/abedmurrar/express/security/advisories/GHSA-7j43-f6hg-7x5w).
* The examples and guides send JSON with `res.json()`, since `res.send()` with an object is deprecated in the fork.
* Four outdated comments in the examples are corrected: a wildcard's parameter, `res.locals`, and two that named the wrong user or folder (upstream PR #7666).

6.0.0-rc.6 / 2026-12-28
=======================

## ⚡ Performance

* Everything in 5.5.9 (its section is further down): simple paths are matched without a regular expression, `req` and `res` are made in fewer steps, the router does less for each middleware and for the routes a path can't match, and the body parsers read a body in fewer steps. Measured over HTTP on 6.x against 6.0.0-rc.5, on six machines, the middle results are 2% more requests per second for a short answer, 2% for a route with a parameter, 3% with ten middleware, 3% to 4% with 100 routes and 5% to 6% for a JSON POST.
* `res.send()`, `res.json()` and the methods that use them make an `ETag` only where a `304` can follow: for a successful response to a `GET`, `HEAD` or `QUERY` request (6.x). Express 5 hashed errors and the answers to a `POST`, `PUT`, `PATCH` or `DELETE` too. Nothing in Express can use those, and for a request that changes something, an `ETag` stands for the resource's new state, not for the answer's body. An `ETag` the app sets is kept. Measured over HTTP on six machines, 6% to 17% more JSON POSTs per second. See MIGRATING-6.md.
* `res.send()` and `res.json()` give Node all the headers in one call when nothing has set a header on the response before (6.x). The bytes are the same, and so is what a logger reads from the response afterwards. Measured over HTTP on five machines, the middle results are 8% more requests per second for a short text, 9% for a small JSON answer and 8% with ten middleware. An app that sets any header first, for example with helmet, cors or a session, gains nothing. 5.x doesn't have this: it sends `X-Powered-By` by default, and looking for a header first made such an app a little slower.

## 🐞 Bug fixes

* Everything in 5.5.10 (its section is further down): Datadog's protection, Datadog's Code Security and Elastic's agent see request bodies and unhandled errors again, and `require('express/index.js')` works again. 5.5.9 answered every request with a 404 on Bun; 6.0.0-rc.5, which has 5.5.8, didn't.
* Everything in 5.5.11 (its section is further down): monitoring and security tools find Express when pnpm installed it, and Express loads a little faster.
* `app.all()` adds its handlers with `route.get()`, `route.post()` and the other helpers again, as Express 5 does, and with `route.method()` only for a method without a helper (6.x). A tool that wraps the helpers, such as Instana's agent, didn't see those handlers in the release candidates.
* A header value outside ASCII, such as `res.set('X-Name', 'café')`, is sent as latin1 with every body (6.x), as Node sends it. Express 5 sends it as UTF-8 when a response has no generated `ETag` and a body under 1,000 characters.

## 📝 Docs

* [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md#some-security-and-monitoring-tools-stop-at-express-5) says that Aikido's firewall doesn't protect an app on 6.x, and what Elastic and OpenTelemetry record there.

6.0.0-rc.5 / 2026-12-28
=======================

## ⚡ Performance

* Everything in 5.5.8 (its section is further down): `res.send()` and `res.json()` write the headers and an ASCII body at once, `res.json()` sets its `Content-Type` once, a route's parameters no longer miss V8's cache (in path-to-regexp 9 too, which 6.x routes with), and the body parsers read `Content-Length` once. Its change to 404s isn't needed here: 6.x answers a request that has arrived at once.

## 🧪 Tests

* The test suites of apps built on Express run on 6.x too. All 120 tests of functions-framework and all 1,000 of firebase-functions pass, and 5,719 of Parse Server's 5,724. The other 5 fail by two breaking changes: a hop count in `trust proxy`, and JSON bodies with a `__proto__` key. MIGRATING-6.md says what each means for a Parse Server app.

6.0.0-rc.4 / 2026-12-27
=======================

## 🐞 Bug fixes

* Everything in 5.5.7 (its section is further down): with `@types/express-ws`, `express.Router().ws(...)` compiles, as it does with `@types/express`.

## 🧪 Tests

* `npm run test:frameworks` also runs an app with Socket.IO on its server: long-polling, WebSocket and the change from one to the other, a session both share, a route that sends to a room, and Express middleware on Socket.IO's own requests. All 24 results are the same as on Express 5.3.0.

6.0.0-rc.3 / 2026-12-27
=======================

## 🐞 Bug fixes

* Everything in 5.5.5 and 5.5.6 (their sections are further down): Sentry and Datadog see an app's routes again, as on Express 5.3.0, and Sentry the errors thrown in handlers, which they didn't in the release candidates of 6.0.0. On AWS Lambda behind `@codegenie/serverless-express`, a 404 is a 404 and no longer an empty 500.

## 🚀 Improvements

* MIGRATING-6.md says that on AWS Lambda, behind `serverless-http` or `@codegenie/serverless-express`, headers given only to `res.writeHead()` are lost unless the app sets one before, and how to set one (6.x). Express 5 hid this with `X-Powered-By`, and does the same when that is disabled.
* MIGRATING-6.md says that OpenTelemetry's Express instrumentation, which supports Express 4 and 5 only, records no routes on 6.x, and what to use until it does.

6.0.0-rc.2 / 2026-12-27
=======================

## 🐞 Bug fixes

* `res.links()` with an array leaves out an entry without an `href` (6.x), as it does a missing URL in an object. `[{ href: undefined, rel: 'next' }]` sent `<undefined>; rel="next"`, and a `null` entry threw.

## 🚀 Improvements

* MIGRATING-6.md says that `res.cookie()` throws for an `encode` of `false`, `0` or `''`, which Express 5 read as the default (6.x). Found by calling every method of 5.5.2 and 6.0.0-rc.0 with 58 unusual values and checking that each difference is in the guide.
* This changelog lists the `json serializer` setting, HTTP/2 and Node's status messages under 6.0.0-rc.0, which added them, not under 5.4.0 (6.x).
* Everything in 5.5.3 and 5.5.4 (their sections are further down): a client can't end the process of an app with a timeout, the error page is sent whatever headers were set before it, an error after the response has ended leaves the connection open, and the fixes for a `Content-Type` with no value and `req.accepts('')`.

6.0.0-rc.1 / 2026-12-27
=======================

## 🐞 Bug fixes

* `res.type()` with a String object, such as `res.type(new String('text/html'))`, sets that type again (6.x). In 6.0.0-rc.0 it sent `Content-Type: false`.

## 🚀 Improvements

* The docs say how to install a release candidate next to middleware with a peer dependency on Express, such as `express-rate-limit`, which npm otherwise refuses with `ERESOLVE`: an override in `package.json` (6.x).
* Mutation testing sees the tests of the router's warnings and of the deprecations, which run Express in the test process instead of in one process each (6.x). Tests added for turning "strict mount routing" off again, reading `req.query` after its parser is turned off, a one-letter first value in `X-Forwarded-Host`, and the members HTTP/2 lacks. More were added for which errors the default error log skips, and for a cached view: one whose engine fails is kept, and one that wasn't found is looked up again. Conditions that made no difference are gone: `configureRouter`'s return value, the error log's check for a missing error, and the guard for apps mounted in a loop, which `app.use()` already refuses.
* Every mistake mutation testing plants in code that only 6.x has, and that no test notices, has a written reason in `reports/mutation-reasons-6x.md`. The two other mutation reports are master's, from a full run on the code of 5.5.2 (94.27).
* Everything in 5.5.2 (its section is further down): a faster `express.static`, `res.format` and form bodies, and the fix for `express.static`'s redirect of a folder.

6.0.0-rc.0 / 2026-12-26
=======================

## ⚠️ Breaking changes (6.x)

See MIGRATING-6.md for what to change in an app.

* The 404 and error pages are written at once when the whole request has arrived (a request with no body, or all of its body received), where Express 5 wrote them in the request's `'end'` event, after `req.resume()`. The bytes and the calls on the response are the same. A `req.on('end')` listener now runs after the page is sent, so one that sets a header throws `ERR_HTTP_HEADERS_SENT`. A 404 round trip on one keep-alive connection takes about 34 µs instead of 38.8 µs (minimum of 7 runs, Node.js 24.17). Vendored from our finalhandler fork's `3.x` (abedmurrar/finalhandler#4), which also brings its error page that skips `replaceAll()` when the message has nothing for it (abedmurrar/finalhandler#3).
* Express's 4xx and 5xx errors come from our fork of `http-errors` (https://github.com/abedmurrar/http-errors, its `2.x`: 2.0.1 in TypeScript, with 2.0.1's results), vendored into `src/http-errors` ([#210](https://github.com/abedmurrar/express/pull/210)), where Express 5 used the npm package. They have the same class names, properties and messages, and the npm package's `isHttpError()` accepts them, but `err instanceof require('http-errors').HttpError` (or `.NotFound` and the rest) is false. The copy reads status messages from Node's `http.STATUS_CODES` and warns through `process.emitWarning` (`EXPRESS_DEP_HTTP_ERRORS_STATUS`) for a status that isn't 4xx or 5xx. `http-errors`, `depd`, `statuses`, `inherits`, `setprototypeof` and `toidentifier` leave a production install, which goes from 8 packages to 2 (`mime-db` and `ms`).
* Requires Node.js 24 or 26: `engines` is `>= 24`, and CI runs Node.js 24 and 26 on Linux and Windows, where Express 5 and the fork's master line also support Node.js 22 (upstream PR #7552, discussions#236; [#179](https://github.com/abedmurrar/express/pull/179)). Node.js 22's support ends on 2027-04-30, and a 6.0.0 that still supported it couldn't drop it before 7.0. What existed only for Node.js 22 is gone: the vendored body-parser's check for zstd support (Node.js 22.15 added zstd), the test helper that skipped QUERY tests below Node.js 22, and the Node.js 22 cases in the charset and `import` export tests. Nothing changes on Node.js 24 and 26.
* View files are looked up with `fs.stat` on a view's first render, where Express 5 looked them up with `fs.statSync` when `app.render()` created the view (upstream PR #2653 by Aria Stewart and Sebastian Beltran, with its tests). With `view cache` off (the default outside production), that was sync file I/O on every render. A missing view now reaches the render callback after `app.render()` returns, so a callback that throws on it ends the process, where Express 5 threw to the caller (and through the router to the error handler): pass the error to `next(err)`. `new View()` no longer sets `path`; the first render does, and renders of one view that come while it looks share the lookup. `view.lookup(name, callback)` and `view.resolve(dir, file, callback)` call back instead of returning. A custom `view` class works as before: a view left without a `path` wasn't found, unless it renders with `View`'s own `render()`. An engine that throws on the first render passes the error to the callback; one that throws after it called back is ignored, so the callback runs once. With `view engines`, an engine module that is missing for the file found reaches the callback instead of throwing from `app.render()`. The `EXPRESS_DEP_RENDER_CALLBACK_THREW` warning is gone.
* `RouteParameters`, and so `req.params` in a handler given a path string, reads all of the path syntax (from the closed [#103](https://github.com/abedmurrar/express/pull/103), which master kept out for that reason): a wildcard before a parameter (`/*splat/:id` lost `splat`), nested groups, quoted names (`/:"my name"`), names that end at `,`, `;`, `@`, `~`, `=`, `&`, `%`, `'` or `|` (`/:lat,:lng` gave one parameter called `lat,:lng`), and an escaped character after a name (`/:id\\:cancel`). No name a path gave before is gone or has another type, but a handler typed with the new names is no longer assignable to `@types/express`'s for the same path.
* The router matches route paths with path-to-regexp 9.0.1 (upstream's tag `v9.0.1`, vendored into `src/path-to-regexp`), where Express 5 used 8.x. When two parameters share a segment, the last one takes all it can: `/:file.:ext` gives `{ file: 'foo', ext: 'json.html' }` for `/foo.json.html`, where Express 5 gave `{ file: 'foo.json', ext: 'html' }`. A path that ends with `/` no longer gets another optional `/`, an empty array in a route's array of paths matches nothing, and `req.params` is an instance of path-to-regexp's null-object class instead of an object with a `null` prototype. Instructions per request drop by up to 1.7% (the `params` scenario). The dev dependency `path-to-regexp-8.4.2` is replaced by `path-to-regexp-9.0.1`, which the property tests compare with.
* Apps, routers and routes have a method helper only for `delete`, `get`, `head`, `options`, `patch`, `post`, `put`, `query` and `trace` (the methods HTTP defines that reach a request handler, PATCH and QUERY; pillarjs/router#129). Every other method Node supports goes through the new `app.method()`, `router.method()` and `route.method()`, in either case: `app.method('PROPFIND', '/files', handler)`. An unknown method throws `EXPRESS_ERR_UNKNOWN_METHOD`. `app.bind` and `router.bind` are `Function.prototype.bind` again. The helpers keep Express 5's name, length, first stack frame and order on the prototype. In the types, the removed helpers stay declared, `@deprecated`, so types from `@types/express` (which middleware is typed with) still fit; `app.method()` is declared on `Express.Application`, as `app.error()` is.
* A mounted sub-app's routes follow the routing settings it inherits (`case sensitive routing`, `strict routing`, `strict mount routing`), including the routes it added before it was mounted (#2564; expressjs/express PR #7561's tests, by UlisesGascon). Express 5 built those with the settings the sub-app had when its router was created, though `subApp.get()` reported the inherited ones. A mount builds the sub-app's routes again when its settings differ from its router's, and does so for the apps mounted on it. Mounting a sub-app that is already mounted elsewhere under a parent whose inherited routing setting differs throws `EXPRESS_ERR_CONFLICTING_ROUTING_SETTING`, unless the sub-app sets that setting itself.
* `express.json()` answers 400 (`entity.parse.failed`, `Object contains forbidden prototype property`) for a body with a `__proto__` key, or a `constructor` key whose object has a `prototype` key, at any depth and however its letters are escaped, where Express 5 kept them as own properties, which pollute `Object.prototype` once an app deep-merges `req.body` into another object. The check is secure-json-parse 4.1.1's (BSD-3-Clause), ported into the vendored body-parser: the parsed body is only walked when its text could hold such a key. `secure-json-parse` is a dev dependency, which a property test compares with.
* `res.cookie()` writes cookies as cookie 2.0.2 does (its `stringifySetCookie`, ported into the vendored `cookie`): a value is URL-encoded only when it has a character a cookie value can't hold, or `%`, so `res.cookie('a', 'x@y.com')` sends `a=x@y.com` and a signed cookie `s:tobi.<signature>` where Express 5 sent `a=x%40y.com` and `s%3Atobi.<signature>`; a name may hold any visible ASCII character but `;` and `=`; an `expires` year must be 1601 to 9999; and errors read `cookie <option> is invalid: <value>`. Readers that decode values (cookie-parser, the `cookie` package) read both forms the same. `cookie-2.0.2` is a dev dependency, which the property tests compare with.
* Deprecation warnings are Node's own `DeprecationWarning`s, through `process.emitWarning`, each with a code (`EXPRESS_DEP_SEND_JSON`; `EXPRESS_DEP_RENDER_CALLBACK_THREW` went with the async view lookup) and printed once per process, where Express 5 printed them through `depd` (`express deprecated <message> at <file>:<line>`). `--no-deprecation`, `--disable-warning=<code>`, `--trace-deprecation`, `--throw-deprecation` and `process.on('warning')` apply; `NO_DEPRECATION=express` and `process.on('deprecation')` no longer do. `depd` is no longer an Express dependency (`http-errors` still installs it, so the production install stays 8 packages).
* With several comma-separated values in `X-Forwarded-Proto` or `X-Forwarded-Host`, `req.protocol`, `req.secure` and `req.host` use the value the outermost trusted proxy wrote, counting trusted proxies as `req.ip` does, where Express 5 used the first value, which a client can write when the proxies append (#6541). A single value is used as before.
* `req.query` is parsed once per request and every read returns the same object, so a change to it sticks; it is parsed again when the query string or the `query parser` function changes (upstream PR #7517 by Abdel-Monaam-Aouini). Express 5 parsed it on every read.
* `app.set('trust proxy', n)` with a number throws a `TypeError` (`EXPRESS_ERR_TRUST_PROXY_HOP_COUNT`) instead of trusting the nearest *n* hops (the connection, then `X-Forwarded-For` from the right), which let a client on a shorter path than expected choose `req.ip` (#6541). List the proxies' addresses or subnets, or pass a function. The master line's warning about it is gone.
* The `extended` query parser keeps a repeated key an array up to the 1,000-parameter limit (qs `arrayLimit: 1000`), where Express 5 used qs's default of 20 and gave an object with numeric keys for the 21st value (#7147, upstream PR #7151 by wwenrr). An index below 1,000 (`a[25]=x`) now gives an array too. The fast path for flat query strings no longer falls back to qs for a key with more than 20 values.
* `res.set('Content-Type', value)` (and `res.header()`) sets the value as given, where Express 5 looked a file extension up and added the type's charset, so `res.set('Content-Type', 'text/html')` sent `text/html; charset=utf-8` (#7145, upstream PRs #7146 by Pandey-Krishnaa and #7283 by luvsharma6342). `res.type()`, `res.format()`, `res.json()` and `res.jsonp()` still send what they did, and `res.send()` still adds `charset=utf-8` to a string body. The master line's warning about the shorthand is gone.
* Express's debug logs use Node's `util.debuglog()`, enabled with `NODE_DEBUG=express:*,router,router:*`, where Express 5 used the `debug` package and `DEBUG` (discussions#459). `DEBUG` no longer turns them on, and lines look like `EXPRESS:APPLICATION 12345: set "etag" to 'weak'`, without colors or timings. The production install drops to 8 packages.
* Reading `req.query` with the `simple` or `extended` parser throws a 400 error (`EXPRESS_ERR_QUERY_TOO_MANY_PARAMETERS`) for a query string with more than 1,000 parameters, where Express 5 silently dropped the rest (#5878). The master line's warning about it is gone.
* `res.links()` also takes an array of link objects, each with an `href` and any other link parameters (`title`, `type`, `hreflang`, RFC 8187 `title*`), with values quoted and escaped (upstream PR #2738 by leaves4j, #2575).
* The default error handler doesn't log an error whose own status is 4xx (`err.status`, or `err.statusCode`, as finalhandler reads them), where Express 5 logged every error outside the test env (#2263). Errors with a 5xx status, or none, are still logged.
* `res.send()` (and so `res.json()`, `res.jsonp()` and `res.format()`) sends no `ETag` when the response's `Cache-Control` has `no-store`, where Express 5 hashed the body for one anyway (upstream PR #6994 by Murat Kirazkaya). `res.sendFile()` and `express.static()` still send theirs.
* `req.get('referer')` and `req.get('referrer')` return the `Referer` header when a request has both it and `Referrer`, where Express 5 returned `Referrer` (#3951, upstream PR #6993 by Sebastian Beltran). Express 5's warning about it is gone.
* `res.redirect()` throws a `TypeError` for a missing or empty URL, a URL that isn't a string, or a status that isn't a number, where Express 5 printed a deprecation and went on (upstream PR #6404 by Sebastian Beltran, #6391, #6941). The errors have the codes `EXPRESS_ERR_REDIRECT_URL_REQUIRED`, `EXPRESS_ERR_REDIRECT_URL_NOT_STRING` and `EXPRESS_ERR_REDIRECT_STATUS_NOT_NUMBER`.
* The `env` setting is `production` when `NODE_ENV` is unset or empty, where Express 5 used `development`, so an app started without `NODE_ENV` caches views and keeps stack traces out of error pages. `NODE_ENV` is still read when it is set (upstream PR #7549 by Ulises Gascón stops reading it; this fork keeps it, so deployments that set it behave as before).
* Only native promises returned by handlers, error handlers, `router.param()` callbacks and `res.format()` callbacks are waited for (pillarjs/router#136, #137 by Jon Koops, with Node's `util.types.isPromise` instead of `instanceof Promise`, so a promise from another `vm` realm, such as Jest's, still counts). A thenable is an ordinary return value, and the router's "Promise-like are deprecated" warning is gone. The `is-promise` dependency is dropped: a production install has 9 packages.
* `X-Powered-By: Express` is no longer sent, and the `x-powered-by` setting is gone (upstream PR #7554 by Ulises Gascón, with tests that the header is gone: on responses, 404 and error pages, mounted apps, and with the old setting enabled). Set the header in a middleware to keep it.

## 🚀 Improvements

* Types (6.x): `method()` on apps, routers and routes takes a method name in any letter case, as it does at run time (`app.method('Propfind', ...)` was a type error), and a name that isn't a method is still one, with an error that suggests the lower-case name. `HttpMethodName` and `AnyCaseHttpMethod` are exported from `express`, not only from `express-serve-static-core`'s types. Calls with explicit type arguments, such as `route.method<Params>('LOCK', ...)`, keep working.
* A `json serializer` setting (6.x; #2422): a function, called as `serializer(value, res)`, that `res.json()`, `res.jsonp()` and `res.send(object)` use in place of `JSON.stringify`, such as a schema-compiled fast-json-stringify function, or one that reads `res.req` or `res.locals`. `json escape` still applies to what it returns; `json replacer` and `json spaces` are not used. Sub-apps inherit it.
* Express apps run on Node's HTTP/2 compatibility API (6.x; #5462, discussions#407): `http2.createServer(app)` and `http2.createSecureServer({ allowHTTP1: true, ... }, app)`. An HTTP/2 request and response get prototypes made from `app.request` and `app.response` that keep `Http2ServerRequest`'s and `Http2ServerResponse`'s own members, where Express 5.3.0 replaced them and lost the request's URL (upstream PR #3730 by sogaani gave the app separate HTTP/2 objects instead). `req.host` reads the `:authority` pseudo-header, and the body parsers read a body sent without `Content-Length` (`hasBody` checks `Http2Stream#endAfterHeaders`, from jshttp/type-is#36 by sogaani). The types accept the app as an HTTP/2 request listener. The default error page leaves out the HTTP/1 connection headers HTTP/2 forbids (`Keep-Alive`, `Transfer-Encoding`, `Upgrade` and the like), so an app that set one gets the page instead of a second `ERR_HTTP2_INVALID_CONNECTION_HEADERS`, thrown where nothing caught it, ending the process.
* Status messages come from Node's `http.STATUS_CODES` (6.x; [#169](https://github.com/abedmurrar/express/pull/169)): `res.sendStatus()`, the `res.redirect()` bodies, the default error page and its status message, and the static-file error pages, where Express 5 used the `statuses` package. The text is the same: the two tables match for all 63 codes on Node 22.23.4, 24.17.0 and 26.15.1, and Node already writes this text in the status line. `statuses` is no longer a dependency of Express; `http-errors` still installs it.

5.5.22 / 2027-01-01
===================

## 🐞 Bug fixes

* Two differences from Express 5.3.0 after an error, in an app with several routers or apps mounted at the same path (since 5.5.15). A handler that wrote part of an answer and then called `next(err)` lost that part: the client got nothing before the connection closed. And with `X-Powered-By` off in the app around them, an error page had the header all the same when one of the apps at that path has it on. A request without an error still skips the routers and apps that have no route for it.
* `res.statusCode = Number(req.query.status)` no longer lets a client end the process. For `?status=x` that is `NaN`, which Node refuses when the response is sent, and refused again for the error page, where nothing catches it. The client gets a 500 now. Express 5.3.0 ends the process too; `res.status()` always refused such a number.
* An error that a `res.end()` of middleware throws for a 304 of `res.sendFile()` or `express.static()` reaches the app's error handler (since 5.5.20). Express tried the answer a second time and the error was lost: with `express-session` the client got no answer, and nothing was logged. Express 5.3.0 ends the process.

## 🧪 Tests

* The random tests can run with any seed. With 72 other seeds, eight of them failed: one found the crash with malformed bodies that 5.5.21 fixes, and seven met differences from Express 5.3.0 that are documented, or cases of their own that they judged wrongly. These stopped each run before it could find more; 144 more seeds then found the difference in the answer above. Requests for a part of a file and for a type that the app doesn't have are now common enough to get some in every run.
* A new workflow runs the random tests with other seeds every week, on 5.x and 6.x, and by hand: `.github/workflows/random-tests.yml`, or `node scripts/random-tests.js <first seed> <how many>`. It prints the smallest input that shows a failure, and its seed.
* Random apps with one to five of 15 popular packages from npm in any order, such as `compression`, `express-session`, `helmet`, `cors`, `passport` and `multer`, give the same answers as on Express 5.3.0: `test/property/middleware.ts`. 33,000 such apps differ only where the docs say so.

5.5.21 / 2027-01-01
===================

## 🐞 Bug fixes

* A body for `express.text()` with malformed bytes in `gb18030`, `gbk`, `gb2312`, `euc-jp` or `iso-2022-jp` no longer ends the process when it arrives in pieces. Node's `TextDecoder` throws for some of these bytes when it gets them in pieces, and nothing could catch that. Such a body is now decoded once, when it has all arrived, as `utf-8` already was, and the malformed bytes become `�`, as they did in a body that came in one piece. An app without `express.text()` isn't affected, nor one that gives it a `verify` function. Since 5.4.0; Express 5.3.0, which decodes with `iconv-lite`, doesn't have this bug. The security notice: [GHSA-3hxg-j9f5-qr9h](https://github.com/abedmurrar/express/security/advisories/GHSA-3hxg-j9f5-qr9h).

## 🧪 Tests

* Three parts of 5.5.20 could have broken without a test noticing, and each has a test now: a long answer with a strong `ETag` leaves in one write, `res.end()` gets no argument for a `HEAD` of a file, and a file that gets shorter while nothing listens for errors gives no error page after the headers.
* A client can claim HTTP/2 in its request line, as in `GET / HTTP/2.0`, to an HTTP/1 server. 15 such requests to three kinds of servers get the same answers as with HTTP/1.1.

5.5.20 / 2026-12-31
===================

## ⚡ Performance

* With `app.disable('etag')`, `res.send()` and `res.json()` give Node an ASCII body of 1,000 characters or more as a string, as they do with the `ETag` on. The headers and the body then leave in one write, with the same bytes. Until now such a body was copied into a Buffer and sent as a second piece, as in Express 5.3.0. JSON answers of 10 KB get 4% to 8% more requests per second, and of 90 KB 5% to 6%.

## 🐞 Bug fixes

* An `app.param()` callback that fails after it has called `next()` no longer ends the process. With `app.param('userId', ...)` and a route such as `/users/:userId/posts/:postId`, whose last parameter has no callback, a single request was enough: the client got its answer, and then a `TypeError` in the router, which nothing could catch, stopped the server. The same happened, on any route, when the request had left the router by then, as for a 404. The app's error handler now gets the callback's error, as it does for middleware. Express 5.3.0 has the same bug.
* `express.static()` no longer ends the process when it finds a folder after the app has answered, for example with a timeout's 503 while a slow disk was still looking. The redirect to the folder's path with a slash threw out of a callback of the file system. The error handler now gets the error that a file gives there. Express 5.3.0 has the same bug.
* A file that gets shorter while it's being sent, as when a deploy writes over it, no longer leaves the client waiting for the rest until the connection times out (5 seconds by default). The connection is closed at once, and the callback of `res.sendFile()` or the error handler gets an error with the new code `EXPRESS_ERR_SEND_FILE_CHANGED`. Express 5.3.0 has the same bug.
* An empty file that gets its content while it's being sent, or `res.sendFile()` with `start` and `end` options that leave nothing, no longer sends one byte after a response of 0 bytes. The client, or a proxy that shares the connection, couldn't read the next response then. Express 5.3.0 has the same bug.
* `res.sendFile()`, `res.download()`, `express.static()` and the automatic answer to `OPTIONS` send no `Content-Length` when the app has set `Transfer-Encoding`, as `res.send()` and `res.redirect()` already did. A client refuses a response with both; Node's own says "Content-Length can't be present with Transfer-Encoding". Express 5.3.0 has the same bug.
* A `Trailer` header on a response for a file no longer ends the process. Node.js refuses it next to a `Content-Length`, but only when the response ends, which for a `HEAD` of a file, a 304 and the redirect to a folder of `express.static()` is in a callback of the file system: one request was enough. The error handler now gets the error, as `res.send()` gives it there, and a 304 goes out without the `Trailer`. Express 5.3.0 has the same bug.

## 🧪 Tests

* A random comparison of handlers that fail with Express 5.3.0: 300 random apps per run, whose middleware, routes, error handlers and `app.param()` callbacks throw, reject or pass on errors of 17 kinds, at once or later, call `next()` twice, or go on after they have answered. The same handlers must run in the same order and give the same answers. It found the first fix above. Another 300 apps per run, with files, views, redirects and body parsers too, must not end the process, whatever their handlers do. That found the second.
* Rules that must hold without another Express to compare with, for 300 random inputs each: a file with any name can be fetched, a form and a compressed JSON body arrive as they were sent, `HEAD` has the headers of `GET`, and download names, redirects, `res.links()` and `res.jsonp()` give a client what the app passed. Comparing with Express 5.3.0 can't find a bug that both have.
* Three more are models of the standards: which address `trust proxy` takes for the client (judged by Node.js's own `net.BlockList`), in which order a file's conditional headers count, and what `OPTIONS` lists.

## 📝 Docs

* The security page links [the fork's own security advisories](https://github.com/abedmurrar/express/security/advisories?state=published), and SECURITY.md says which versions get fixes: the latest 5.x and the latest 6.x release candidate.
* The security page warns that a check such as `app.use('/admin', checkLogin)` doesn't protect files that `express.static()` serves from a folder around `admin`: `/%61dmin/report.pdf` and `//admin/report.pdf` go past it, here and in Express 5.3.0. It shows the safe way, and the security tests have both.
* The security page shows how to check the signature of a request body, for example of a webhook. `verify` isn't called for a request without a body or with another `Content-Type`, here and in Express 5.3.0, and no page said so.
5.5.19 / 2026-12-31
===================

## 🐞 Bug fixes

* Security: a request with a compressed body can no longer give an app a body that `verify` hasn't seen. When two body parsers match the same request, such as `express.json({ verify })` for the whole app and `express.json()` on a router, a client could send a compressed body with a valid signature and a second compressed one behind it. The second parser read that one into `req.body`. Now it skips the request, as it always did for a body that isn't compressed. Express 5.3.0 has the problem too (from upstream's open body-parser PR 800, by guimard).
* `express.urlencoded()` takes a `parameterLimit` of 2 ** 31 and more. Most such numbers, `Number.MAX_SAFE_INTEGER` among them, refused every form with a 413, even one with a single field, because they became negative. They mean no limit now, as `Infinity` does. Express 5.3.0 has the problem too (from upstream's open body-parser PR 785, by helmipradita).

5.5.18 / 2026-12-31
===================

## 🐞 Bug fixes

* An app that gets a request whose headers are sent already answers it, instead of failing with `ERR_HTTP_HEADERS_SENT` because it can't set `X-Powered-By` any more. That happened to an app mounted behind a middleware that calls `res.flushHeaders()` or `res.writeHead()`, and to one called from an `http.createServer()` handler that did. Express 5.3.0 fails too (from upstream's open PR 7685).

## 🚀 Improvements

* The release workflow creates the GitHub release in a job of its own, which can run again when GitHub answers with an error, as it did for 5.5.17. Before, that also published the version again, which npm refuses. The job that publishes to npm no longer has write access to the repository.

## 📝 Docs

* The [benchmarks page](https://abedmurrar.github.io/express/fork/benchmarks) has the numbers of 5.5.17 and 6.0.0-rc.9, and those of `6.x` for the API with twelve kinds of requests.

5.5.17 / 2026-12-31
===================

## ⚡ Performance

* Routers that start with middleware of their own, as in `router.use(requireLogin)`, are faster when many are mounted at the same path, such as `/api`. A request goes through the middleware of each of them until it comes to the router with its route. When there are at least four in front of that one, it now runs only their middleware, without looking at their other layers, and goes from one to the next without leaving `/api`. Over HTTP on six machines, with ten such routers a request that the last one answers is 25% faster (11% to 34%), and with five 7% (1% to 14%). One that the first or second of ten answers is 1% to 3% slower, for the look at which routers it can be for. Nothing changes for apps with fewer.

## 🐞 Bug fixes

* A middleware that changes `req.baseUrl` in front of several routers or apps mounted at the same path: as on Express 5.3.0, a request that went past those routers has the original `req.baseUrl` again. Since 5.5.15 it kept the changed one.
* An app that runs `Object.freeze(Object.prototype)` before it loads Express, as protection against prototype pollution, starts again. Since 5.4.0 it stopped with `Cannot assign to read only property 'toString'`, in the fork's copy of `ipaddr.js`.

## 🧪 Tests

* The comparison of files the client already has with Express 5.3.0 asks again when Windows has no port for a request. That failed a test in one run.
* The comparison of unusual values with Express 5.3.0 asks again when Windows has no buffer left for a request, as it did when it had no port. That failed a test in one run.

5.5.16 / 2026-12-31
===================

## 🐞 Bug fixes

* A client can no longer make the server keep up to 194 MB with long headers. Since 5.4.0, the fork remembers the last 100 `Accept`, `Accept-Language`, `Accept-Encoding` and `Accept-Charset` headers in parsed form, which can take 700 KB for a header of 15 KB. In an app that calls `req.accepts()` and the three methods like it, about 400 requests filled all four lists. The memory didn't grow further, but it stayed in use, and Express 5.3.0 keeps nothing. Headers of more than 1,024 characters are no longer remembered (a browser sends less than 200), so after the same requests it's 1 MB, and at most 14 MB with any others.
* With a list in `trust proxy`, addresses from long `X-Forwarded-For` headers kept up to 16 MB in use in the same way, also since 5.4.0: each of the last 1,000 addresses held on to the header it came from. Now it's the last 100, and less than 2 MB.
* The error page and the 404 page are sent with a response made by hand too, as in unit tests that call `app(req, res)` with their own `setHeader()`, `removeHeader()` and `end()`. Since 5.5.3 that ended the process with a `TypeError`, and since 5.5.4 so did a 304 from `express.static()`. Express 5.3.0 answers.
* A compressed body is read from a stream that isn't a request of Node.js too, as in tests that call `express.json()` with a stream of their own. Since 5.5.1 such a body got a 400 `request aborted`; Express 5.3.0 reads it. Requests to a server, and those of `light-my-request`, `serverless-http` and `@codegenie/serverless-express`, were always read.
* `app.path()` has one slash between two mount paths. For an app mounted at `/admin` inside an app mounted at `/`, it gave `//admin`, so `res.redirect(req.app.path() + '/login')` sent the browser to a host named `admin`. It now gives `/admin`. Express 5.3.0 has this bug too (upstream PR 7683).
* `defaultCharset` works in any letter case. With `express.json({ defaultCharset: 'UTF-8' })`, each body without a charset got a 415, and `express.urlencoded({ defaultCharset: 'UTF-8' })` threw. Express 5.3.0 has this bug too (body-parser PR 764).

## 🧪 Tests

* A new random comparison with Express 5.3.0, of the body parsers and their options, such as `limit`, `verify`, `reviver` or `depth`. It found the bug with compressed bodies above, and catches each of 40 planted mistakes, such as a `limit` that isn't kept or an error that loses its `body`.
* A new random comparison with Express 5.3.0, of apps whose middleware replaces parts of `req` and `res`, such as `res.end`, `res.setHeader` or `req.headers`. It found no difference, and catches each of 18 planted mistakes, such as a `res.send()` that no longer calls the app's own `setHeader`.
* Another one for files: `express.static()`, `res.sendFile()` and `res.download()` with random options, paths and conditional headers. It found no difference, and catches each of 16 planted mistakes, such as a range that ignores `If-Range`.
* Two more: one for up to three calls of response methods, such as `res.set()`, `res.append()` or `res.cookie()`, before `res.send()`, `res.redirect()` or another that answers, and one for `res.render()` and `app.render()`. They found no difference that wasn't documented, and catch 43 of 45 planted mistakes; the other two change nothing an app can see.
* The test suite runs on the alpha releases of Node.js 27 every week, for `master` and `6.x`, so a change in Node.js that breaks the fork is known before its release in April 2027.

## 📝 Docs

* The [differences page](https://abedmurrar.github.io/express/fork/differences) has one more: where several requests come at once on a connection and one has `Expect: 100-continue`, its `100 Continue` came in the middle of a text or JSON answer on Express 5.3.0, and comes before it in the fork. It was the only one that the docs didn't have, in a comparison of every byte of 24,000 random connections.
* New page: [Move an app from Express 4](https://abedmurrar.github.io/express/fork/from-express-4), with what the Express 5 migration guide leaves out, found by running the same apps on Express 4.22.3 and on the fork: how to keep a writable `req.query` and lists of more than 20 values in it, `{}` for `req.body`, routes without a handler, parameters that take only digits, and what changes for async handlers that fail twice. Its examples run in the tests. The install page now says how to move fields added to `Request` through `express-serve-static-core`.
* The examples are safer to copy, as upstream made its own on 2026-12-29: `auth`, `cookies` and `route-separation` redirect to a path of the app instead of the `Referrer` header, `auth` hides the password as you type it and doesn't log it, the cookie in `cookies` is `HttpOnly` and `SameSite=Lax`, `error-pages` and `web-service` show the message of an unexpected error only where you ask for it, and `view-constructor` no longer renders GitHub's "404: Not Found" as a template.

5.5.15 / 2026-12-30
===================

## ⚡ Performance

* Routers mounted at the same path, such as `app.use('/api', usersRouter)` and `app.use('/api', ordersRouter)`, are found by the paths of their own routes. A request went into each of them in turn until one answered; now it goes only into those that have a route or middleware for its path. With ten such routers an app serves 38% more requests per second when the last one answers (34% to 45% on six machines), and with three 5% more (4% to 7%). When the first one answers nothing changes.
* Express apps mounted at the same path, such as `app.use('/api', usersApp)` and `app.use('/api', ordersApp)`, are skipped in the same way when they have no route for a request. Going into an app takes longer than going into a router, as it changes the prototypes of `req` and `res` and changes them back. With ten such apps the outer one serves 3.3 times as many requests per second when the last one answers (median of six GitHub runners, 2.3 to 3.7 times), and with three 49% more (29% to 59%). The same goes for apps mounted with `router.use()`. An app that has middleware of its own is still gone into, as that has to run.
* Apps with more than four routers are faster, and so is middleware mounted at a path. V8 now treats all routers as one kind of object, and `req.url` is put back after a mounted middleware without joining it again. An app with six middlewares, two more at `/api` and six routers serves 3.7% more requests per second (median of six GitHub runners, -2.2% to 5.3%), and one with ten routers that each have middleware 8.5% more (7.0% to 10.7%).
* An app with many routes that have an optional part, such as `/orders{/:id}`, is faster. The router tried each of them for every request; it now skips those that can't match, as it does for other paths. With ten such routes an app serves 7.9% more requests per second (4.6% to 8.4%).
* `req.acceptsLanguages()` is much faster, and so are `req.acceptsEncodings()` and `req.acceptsCharsets()`: they remember what they answered for a header and a list, as `req.accepts()` does. For a browser that sends five languages, an app with ten answers 33.5% more requests per second (median of six GitHub runners, 20.6% to 40.0%), and one with two 12.8% more (8.9% to 15.7%).
* `req.query` is parsed once per request for a nested query string with the `extended` parser too, such as `?filter[status]=open&page[size]=20`. A handler that reads it twice answers 15.2% more requests per second (median of six GitHub runners, 13.6% to 18.1%), and one that reads it four times 43.9% more (40.1% to 53.8%). One that reads it once answers 1.6% fewer (0.5% to 3.7%), as each read gives a copy.
* `req.query` is parsed once per request with the default parser, not at every read. A handler that reads `req.query.page`, `req.query.limit`, `req.query.status` and `req.query.sort` answers 6.5% more requests per second (median of six GitHub runners, 3.2% to 8.6%), and 21.6% more when the URL has a query string of 170 characters (8.1% to 25.3%). Each read still gives a new object, as on Express 5.3.0.
* Requests with a long URL are answered faster: Express looked at every character of it, and once more in each mounted router. It now uses a regular expression and `indexOf()` for a URL of more than 16 characters. A path with three UUIDs, and a URL with a query string of 187 characters: 3.0% more requests per second each (medians of six GitHub runners, 1.2% to 4.0% and 2.4% to 8.7%).
* `res.redirect()` answers 3.2% more requests per second (median of six GitHub runners, 2.3% to 6.3%). It names `Accept` in the `Vary` header, which no longer goes through a list when the response has no `Vary` yet, and `res.format()` remembers the `Content-Type` of a type it has written before.

## 🧪 Tests

* The comparison with Express 5.3.0 asks again when Windows has no socket buffer left for a request. That failed a test in one run.

## 📝 Docs

* The [benchmarks page](https://abedmurrar.github.io/express/fork/benchmarks#the-fork-compared-with-express-530-and-fastify) has the numbers of 5.5.14, and a new scenario, `mixed`: an API that gets twelve kinds of requests in turn, as real servers do. The fork serves 40% to 68% more of them per second than Express 5.3.0, and Fastify is 1.20 to 1.37 times faster, or 1.11 to 1.16 times with the same headers.
* The performance page has a new number for [files looked for before the routes](https://abedmurrar.github.io/express/advanced/best-practice-performance#look-for-files-last): since 5.5.14 a small JSON answer then takes twice the CPU time, where it took 2.1 times.

5.5.14 / 2026-12-30
===================

## ⚡ Performance

* A router with `mergeParams: true` copies its parent's parameters faster. `req.params` has no prototype, and V8 leaves its optimized code to copy such an object with `Object.assign()`. A route behind two routers, `/users/:user/posts/:post`, answers 5.6% more requests per second (median of six GitHub runners, 3.3% to 7.5%). Handlers get the same `req.params` as before.

* An API behind `express.static()`, as in many apps, answers 11.9% more requests per second on Node.js 24.15 and later (median of six GitHub runners, 5.7% to 17.2%). Node made an error for each request without a file, which nothing read; `express.static()` now asks it for none. Without a file, a request goes on to the next handler as before, and any other error still ends in a 500. A function that an app or a test put in the place of `fs.stat` is called as before.
* A request that `express.static()` finds no file for is passed on faster. An API behind it, as in many apps, answers 3.5% more requests per second (median of six GitHub runners, 2.1% to 4.9%). `express.static()` and `res.sendFile()` no longer split a path into its parts to look for a hidden file, and decode only a path that has a `%`.
* A form in an app that takes JSON too answers 3.3% more requests per second (0.1% to 4.9%): `express.json()` no longer splits two content types that can't match. The same holds for `req.is()`.

## 🧪 Tests

* The test of Node.js 22's hidden classes tries more than one app. In about one app of 64, V8 keeps the classes of `req` and `res` in the same place of a cache, and the test failed.
* The robustness tests write their 32 MB file whole. It was made without writing its contents, and Windows sometimes takes seconds to read such a file the first time, so a test of slow clients could time out. That happens with Express 5.3.0 too: 8 of 1,508 downloads took more than 1.5 seconds, and 10 of 1,508 with the fork; with a file written whole, none of 1,816 with either.
* The comparison of unusual values with Express 5.3.0 asks again when Windows has no port for a request. It makes about 8,000 connections to each version, and Windows keeps a port for a while after a connection ends.

## 📝 Docs

* The [differences page](https://abedmurrar.github.io/express/fork/differences) says which charset names of a request body `iconv-lite` took and Node.js doesn't, such as `utf_8`, `win1252` and `cesu-8`: `express.text()` answers those with a 415 since 5.4.0.
* The [benchmarks page](https://abedmurrar.github.io/express/fork/benchmarks#the-fork-compared-with-express-530-and-fastify) has the numbers of 5.5.13 and 6.0.0-rc.7, from four machines each. Fastify is 1.08 to 1.55 times faster than 5.x, 404s aside, and 1.02 to 1.26 times with the same headers; with those, 6.x is about as fast as Fastify, except with ten middleware or a mounted router.
* It also says what [Node.js 22](https://abedmurrar.github.io/express/fork/benchmarks#on-nodejs-22) does in one start of the app in 64, when a function calls the app or the app is mounted in another: the app gains about a third of what it gains otherwise.

5.5.13 / 2026-12-29
===================

## ⚡ Performance

* A server that takes WebSockets next to the app makes each `req` with the app's class too, and gives an upgrade request Node's own prototype back just before the `upgrade` listener gets it (Node.js 22.21 and 24.9 or later). On Node.js 24.24.0 such a server answers 9% more requests per second with a small app (8% to 11%), and 5% more with helmet and cors (4% to 8%), than when it made every `req` with Node's class (six GitHub runners with four kinds of CPU).
* On Node.js 20 to 23, two ways to start an app still have to change the prototypes of each request: a function that calls the app, and an app mounted in another `express()` app. V8 then made a new hidden class for each property added afterwards, and no longer does: `req` and `res` keep their properties in a dictionary there. Those apps serve 1.6 to 2.7 times as many requests per second as without it, and 2.1 to 3 times as many as Express 5.3.0 (six GitHub runners with three kinds of CPU, Node.js 22.24.0).

## 🐞 Bug fixes

* A router with a route removed by `delete router.stack[i]` can be mounted at `/` again, as in Express 5.3.0: `use()` threw `Cannot read properties of undefined (reading 'slash')`. `router.listRoutes()` leaves the removed route out. To remove a route, `splice()` is still the better way: a request that gets as far as the hole throws, in Express 5.3.0 too.

## 📝 Docs

* The performance page says how to [let the server make the app's requests](https://abedmurrar.github.io/express/advanced/best-practice-performance#let-the-server-make-the-apps-requests) with Socket.IO or a function that calls the app, 16% on Node.js 24, and that an app mounted in another costs 22%, where a router costs neither.
* The TypeScript page shows how a handler keeps the types of its route's parameters [behind a middleware](https://abedmurrar.github.io/express/fork/typescript#with-a-middleware-in-front) such as `authenticate`.
* The compatibility page links the security advisory for the versions in which Datadog's protection and Aikido's firewall missed attacks in request bodies, 5.4.0 to 5.5.10 and 6.0.0-rc.0 to rc.5: [GHSA-7j43-f6hg-7x5w](https://github.com/abedmurrar/express/security/advisories/GHSA-7j43-f6hg-7x5w).
* The examples and guides send JSON with `res.json()`, since `res.send()` with an object is deprecated in the fork.
* Four outdated comments in the examples are corrected: a wildcard's parameter, `res.locals`, and two that named the wrong user or folder (upstream PR #7666).

5.5.12 / 2026-12-29
===================

## ⚡ Performance

* An app with many routes no longer pays for each of them on every request. The router skips the routes a path can't match, and still looked at every one it skipped, to see that nothing had changed it since. Now it looks only once something outside the router has read `router.stack`, which is a `Proxy` of the router's array: before that, nothing can have changed. An app with 500 routes gets 13.6% to 23.4% more requests per second, as many as with 100 (`GET /r99/abc`, six GitHub runners with three kinds of CPU, against 5.5.11), and one with 100 routes 1.8% to 4.7% more. With a tool that reads `router.stack`, such as Datadog, New Relic or Elastic, the router looks at each one as before.
* The router also skips routes that start the same. It used to tell routes apart only by the text before their first parameter, so an API whose paths all start with `/repos/:owner/:repo/` ran the regular expression of every route above the right one, and so did a router whose paths start with a parameter, such as `/:id/posts`. It now compares every part of the path. With 100 routes under `/repos/:owner/:repo/`, a request for the 78th runs no regular expression, where 5.5.11 and Express 5.3.0 run 78. It gets 30% to 58% more requests per second than on 5.5.11, about twice as many as on Express 5.3.0 (1.7 to 2.5 times; twelve GitHub runners with five kinds of CPU, of which the older ones gain the most). Fastify was 1.5 to 2.2 times faster there, and is 1.1 to 1.5 times.
* A path with several parameters, such as `/users/:id/posts/:post`, and the path of a mounted router, such as `app.use('/users', router)`, are matched by comparing text, as `/users/:id` already was. The regular expression still decides when the request has upper case letters, encoded characters or a slash at the end. A router of 16 routes mounted at `/users` gets 0.7% to 6.2% more requests per second than on 5.5.11, the middle of six GitHub runners 3.3%, and Fastify is 1.20 times faster there, from 1.22 (the middle of six more runners, with older CPUs, is 1.40).
* Comparing text also tells the router that a route doesn't match. With fewer than 8 routes, where it doesn't look paths up in its index, it ran the regular expression of every route and mounted router above the right one: in an app with six routers of five routes each, `/api/auth` to `/api/reviews`, a request for `/api/reviews/7` ran five of them, and now none. That app gets 2.8% to 4.7% more requests per second for it, and in all 39% to 67% more than on Express 5.3.0 (six GitHub runners with four kinds of CPU).
* `res.send()` counts the bytes of a body once. It counted them for `Content-Length`, and `etag` counted them again: 14 to 23 µs more for an answer of 100 KB, which takes 420 to 580 in all (GitHub runners).
* `res.sendFile()` is faster than on Express 5.3.0 again. Since 5.4.0, where a call got its own `etag` option, it was 4% to 12% slower, which no benchmark measured: it made its options with `Object.create()`, and an object that is the prototype of another is of a new kind to V8 on every request, so each option read took the slow way. A small file gets 10% to 18% more requests per second than on 5.5.11, and 13% to 21% with options such as `{ root, maxAge }`. That's 5% to 11% more than on Express 5.3.0, and Fastify serves 0.92 to 0.94 times as many (six GitHub runners with four kinds of CPU).
* `express.static()` and `res.sendFile()` do less for each file. A `304 Not Modified`, which a browser gets for a file it already has, is answered 10% to 20% more often per second than on 5.5.11: its `Content-Type` was worked out and set, only to be taken away again, which also makes Node keep the other headers in a slower kind of object. The text of the `Last-Modified` date and the type of a file extension are remembered, for 3% to 5% more requests for a small file (`GET /small.txt`, six GitHub runners with three kinds of CPU). Against Express 5.3.0, a `304` is 24% to 36% faster now, and Fastify serves about half as many.
* On Node.js 20 to 23, an app started with `http.createServer(app)` serves about three times as many requests per second as before (2.3 to 3.9 times), as one started with `app.listen()` already did. In those versions, changing the prototype of an object makes V8 treat every one as a new kind, and Express did that to the `req` and `res` of each request. Now the app gives its server its own classes on the first request, so the next ones need no change. A small app gets 205% to 307% more requests per second than on Express 5.3.0, and one with helmet and cors 170% to 245% (six GitHub runners with four kinds of CPU, Node.js 22.24.0). Fastify was 4.6 and 2.9 times faster there, and is 1.29 and 0.91 times. On Node.js 24 it saves about 2.5 µs per request. When a function of yours calls the app, or the app isn't the server's only `request` listener, nothing changes: [`app.serverOptions()`](https://abedmurrar.github.io/express/fork/new-apis#appserveroptions) gives the server the classes there.
* A compressed request body no longer keeps its request in memory. Each one stayed there, with its response, until V8 collected all of its memory, and every smaller collection before that had to go through them: one function that `body-parser` leaves on the decompression stream held them all. JSON of 1 KB compressed with gzip gets 8% to 17% more requests per second for it, and of 10 KB 17% to 33%, and the slowest 1% of the answers take a quarter of the time, 4 and 8 ms where they took 17 and 27 (the middle of six GitHub runners with five kinds of CPU). That's 32% to 53% more than on Express 5.3.0, which has the same problem. Fastify was 1.2 and 1.3 times faster on these, and is 1.06 and 1.01 times.

## 🐞 Bug fixes

* A WebSocket server next to the app can set properties such as `req.query`, `req.path` and `req.ip` on its requests again. On a server made with `app.listen()`, an `upgrade` listener got a `req` that was already the app's, and since those are getters there, `req.query = …` threw a `TypeError` in strict mode, or was ignored otherwise, from 5.4.0 to 5.5.11. A server with an `upgrade`, `connect`, `checkContinue` or `checkExpectation` listener now makes `req` as Node does, as in Express 5.3.0. `http.createServer(app)` had no such problem.
* An app can set a `req.originalRoute` of its own again. The fork's getter of that name, from 5.4.0 on, made the assignment throw in strict mode, where Express 5.3.0 has no such name and stores the value.
* A layer removed with `delete router.stack[i]` leaves a hole in the array, and a request that gets as far as the hole throws where nothing catches it. In Express 5.3.0 the requests answered by a route before the hole still work, and they do again: from 5.5.1 to 5.5.11 every request to a router with 8 or more layers threw. To remove a layer, use `splice()`.

## 🧪 Tests

* The benchmarks have two new scenarios: `api100`, 100 routes that all start with `/repos/:owner/:repo/`, and `mounted`, 16 routes in a router mounted at `/users`. The instruction count on pull requests runs them too, and `sendfile`, a file sent by `res.sendFile()`.
* The random apps that are compared with Express 5.3.0 now also have long route tables, long enough for the router to skip routes, and routers inside routers. 20,000 of them gave the same answers.

## 📝 Docs

* The [benchmarks page](https://abedmurrar.github.io/express/fork/benchmarks#an-app-with-the-usual-middleware) measures an app with helmet, cors, a JSON body parser and a mounted router, where Fastify is 1.04 times faster than 5.x, and slower than 6.x; and JSON answers of 1 to 100 KB, where the `ETag` is most of the difference.
* The [performance page](https://abedmurrar.github.io/express/advanced/best-practice-performance#turn-off-the-headers-you-dont-use) says to turn `x-powered-by` off with helmet, which takes the header away anyway: 7% to 14% more requests per second on Node.js 24.24.0.
* The performance page has [what the usual packages cost](https://abedmurrar.github.io/express/advanced/best-practice-performance#add-middleware-only-where-its-needed): on a small JSON answer, express-session doubles the time, compression, express-rate-limit, morgan and helmet add 39% to 65%, and cookie-parser and cors under 10%.
* The benchmarks page has [larger request bodies](https://abedmurrar.github.io/express/fork/benchmarks#larger-request-bodies), an app with seven of the usual packages, [Node.js 22](https://abedmurrar.github.io/express/fork/benchmarks#on-nodejs-22) and [Node.js 26](https://abedmurrar.github.io/express/fork/benchmarks#on-nodejs-26), and [ten other kinds of request](https://abedmurrar.github.io/express/fork/benchmarks#other-kinds-of-request): errors, redirects, streams, a `Buffer`, a proxy, a 204 and more.
* The performance page says to [look for files last](https://abedmurrar.github.io/express/advanced/best-practice-performance#look-for-files-last): with `express.static()` before the routes, the file system is asked about every request, and a small JSON answer takes twice the CPU time.
* The page on writing middleware shows [how to replace a method of the response](https://abedmurrar.github.io/express/guide/writing-middleware#replacing-a-method-of-the-response) without keeping every request in memory: V8 treats `res.end = function () {}` as the setup of a prototype. compression does that four times per request, and the same app gets 10% to 33% more requests per second without it.

5.5.11 / 2026-12-28
===================

## ⚡ Performance

* Express loads a little faster: it scores a MIME type only when its file extension has more than one, which 48 of 1,239 have. From loading Express to the first answer takes 50.0 ms, against 51.2 before, 60.0 on Express 5.3.0 and 82.8 on Fastify (GitHub's AMD EPYC 9V45, the middle of 41 new processes).

## 🐞 Bug fixes

* Monitoring and security tools find Express when pnpm installed it, with nothing to configure. pnpm keeps the package in `node_modules/@abedmurrar/express/`, and the tools look for a folder named `express`. From 5.4.0 to 5.5.10, unless `nodeLinker: hoisted` is set, Aikido's firewall doesn't block an attack in a body or a route parameter there, Datadog's Code Security finds no weakness, Datadog and OpenTelemetry record no routes, Elastic leaves out the path a router is mounted at, and New Relic doesn't time `res.render()`. The package has Express's own files in `lib/node_modules/express/` too now, for such a folder.

## 🧪 Tests

* `npm run test:monitoring` and `npm run test:package` also run in the layout that pnpm makes.
* The Measure workflow has a `start` task: the time from loading the framework to its first answer, next to the merge-base and other frameworks.
* `npm run test:frameworks` also renders pages with eight view engines, runs 28 more middleware packages, such as express-validator, express-winston, pino-http and Feathers, and runs Express together with connect, polka, Fastify, Koa, Hono and h3. It requires the same answers as on Express 5.3.0, and all of them already gave them.

## 📝 Docs

* The performance page explains Node's compile cache, which takes about 6 ms of 50 off the start of a small app, and the benchmarks page compares how long the frameworks take to start.
* The compatibility page has the size of an app bundled into one file: 85 kB compressed, instead of 279 kB with Express 5.3.0.
* The benchmarks page has new numbers for `6.x`, from four machines: 34% to 96% more requests per second than Express 5.3.0. On the kind of CPU the old table came from, Fastify's lead on "Hello World" went from 1.37 to 1.15 times.

5.5.10 / 2026-12-28
===================

## 🐞 Bug fixes

* Datadog's App and API Protection sees request bodies again. It finds `body-parser` by its path, `node_modules/body-parser/`, and wraps the function that reads a body; since 5.4.0 this package has its own `body-parser`, where Datadog didn't look, so an attack in a JSON, form or text body was **neither reported nor blocked** (one in the URL, the query or a parameter was). The published package now has it in `lib/node_modules/body-parser/`, as it has the router. If you use that product, update.
* Aikido's firewall protects handlers added with `app.use()` when it is started with `--require @aikidosec/firewall/instrument`, as apps that use `import` do. In that mode it rewrites Express's source to wrap the handlers `app.use()` gets, through the `arguments` object, which `app.use()` didn't read since 5.4.0: an attack in a body that reached such a handler was not blocked. Handlers of routes were protected.
* Datadog's Code Security follows input from request bodies again, for the same reason as its protection: from 5.4.0 to 5.5.9 it missed a weakness such as a file name taken from `req.body`. And it no longer reports a weak hash in `express/lib/utils.js` for every response with an `ETag`. It ignores that SHA-1, which only tells whether a page changed, in the `etag` package, and `res.send` now calls the package's `etag` where it had a copy of its code.
* Elastic's agent reports the errors that no error handler of the app took, as on Express 5.3.0. It finds `finalhandler` by its path, so that is in `lib/node_modules/finalhandler/` now. Missing since 5.4.0.
* `require('express/index.js')` and `require('express/index')` work again, as on Express 5.3.0. The package's `exports` map, new in 5.4.0, didn't list them, so they threw `ERR_PACKAGE_PATH_NOT_EXPORTED`.
* On Bun, every request to a server made by `app.listen()` or with `app.serverOptions()` got a 404 in 5.5.9: `req` had no URL and no method. The class that makes `req` passes on every argument again, as in 5.5.8. Node.js gives it one, so nothing changes there.

## 🧪 Tests

* `npm run test:monitoring` runs its app under New Relic and Elastic too, under Datadog with its Code Security, which must report the same weaknesses, and under Datadog's App and API Protection and Aikido's firewall set to block: attacks in a JSON, form and text body, in the query and in a parameter must be stopped, as on Express 5.3.0.
* A new differential test wraps every method and getter of the app, request, response, router and route, on Express 5.3.0 and here, and requires more than 1,100 apps and requests to call the same ones. Code that replaces `res.send`, `res.set` or `Router.prototype.handle` relies on that.
* A workflow looks up the npm versions our 30 copied packages follow in npm's security advisories every day (`npm run check:advisories`). `npm audit` looks packages up by name, so in an app it doesn't report an advisory for one of our copies, and nothing told us either. On 2026-12-28 there is none.
* `npm run test:frameworks` also runs an app under Bun, under Deno and bundled into one file by esbuild, and requires the same answers as on Express 5.3.0.

## 📝 Docs

* The compatibility page says which versions of Node.js the New Relic agent stops (24.15 to 24.19, 25.8 and later, and 26.0 to 26.6, with any Express), and what it records differently with pnpm and on 6.x. It covers Elastic, Datadog's App and API Protection and Code Security, and Aikido's firewall too, which doesn't protect an app on 6.x.
* The compatibility page has a section on Bun, Deno and bundlers.
* The benchmarks page has the numbers of 5.5.9, from four machines with three kinds of CPU instead of one: 34% to 152% more requests per second than Express 5.3.0, and Fastify 1.11 to 1.50 times faster, depending on the scenario and the CPU (404s aside).
* The security page says that `npm audit` can't report advisories for the packages this fork has copies of, and what we do about it.

5.5.9 / 2026-12-28
==================

## ⚡ Performance

* Each middleware costs the router less: it reads a handler's number of arguments on the layer's first request only, and compares an error with `'route'` and `'router'` only when there is one. Measured over HTTP, 1% to 5% more requests per second with ten middleware, depending on the machine.
* A router with many routes skips the ones a path can't match with half the work per route, and the same checks. Measured over HTTP, 3% to 7% more requests per second with 500 routes in one router; with 100, up to 3%, within the noise on some machines.
* A request runs less code: a path without parameters, such as `/health`, or with one at its end, such as `/users/:id`, is matched by comparing text, without a regular expression, and `req` and `res` are made in fewer steps. Measured over HTTP on six machines, 1% to 7% more requests per second, the most on an AMD EPYC 7763; for a route with a parameter another 1% to 4%, and with 100 of them another 2% to 6%.
* `express.json()` and the other body parsers read a body without checking and converting the same options twice. Measured over HTTP, about 1% more JSON POSTs per second.
* `express.json()` and the other body parsers match a `Content-Type` that is exactly their own type, such as `application/json`, without parsing it, and look for a charset only when the header has parameters. Measured over HTTP, 1% to 4% more JSON POSTs per second, depending on the machine.

## 🐞 Bug fixes

* The default 404 and error pages are sent on a server made with Node's `optimizeEmptyRequests` option (24.12). A request without a body never ends there, and the pages waited for its end, so the client got no answer. On Express 5.3.0 too.

## 🧪 Tests

* The Benchmark workflow, run by hand, takes the targets, the scenarios, the rounds and the number of runners, so that a small change can be compared with its base and Fastify on several kinds of CPU at once.
* The scripts that run the test suites of community middleware and of apps stop a suite that hangs after 20 minutes, and say which suite it was and on which Express. For a test that passes on Express 5.3.0 only, they print its error too. `express-openapi-validator`'s suite, which now and then failed or never ended because of races in three of its own tests, runs a failed test again, up to twice.

## 📝 Docs

* The compatibility page says how the test suites of real apps do on 6.x: all pass but 5 of Parse Server's 5,724 tests, which fail by two breaking changes.
* The performance guide covers Node's `optimizeEmptyRequests` option, what it gains and what it breaks, and has new numbers for turning off `ETag` and `X-Powered-By`: 10% to 21% more requests per second.

5.5.8 / 2026-12-28
==================

## ⚡ Performance

* `res.send()` and `res.json()` give Node an ASCII body as a string, so the headers and the body leave in one write instead of two, with the same bytes. A body outside ASCII, a replaced `res.end` and an app's own `etag` function get a Buffer, as before.
* `res.json()` sets its `Content-Type` once: `res.send()` no longer reads it back and sets the same value again. When something has replaced `res.send`, `res.set`, `res.get`, `res.setHeader` or `res.getHeader`, every call is made as before.
* The router lists the names of a route's parameters on its first match only, and goes straight on for a route whose parameters have no `router.param()` callback.
* A route's parameters are stored under names V8 finds in its cache. In an app with one parameter name it could miss it on every request. Measured over HTTP, 2% to 8% more requests per second for `/user/:id` and 3% to 8% with 100 routes, depending on the machine. `req.params` is the same object as before.
* The default 404 and error pages wait for the end of the request with less work: 7% more requests per second for a 404, measured over HTTP. They are written at the same moment, in the same async context.
* `express.json()`, `express.urlencoded()`, `express.text()` and `express.raw()` read the number in `Content-Length` once per request instead of four times.

## 🧪 Tests

* `npm run test:frameworks` also runs an app with Socket.IO on its server: long-polling, WebSocket and the change from one to the other, a session both share, a route that sends to a room, and Express middleware on Socket.IO's own requests. All 24 results are the same as on Express 5.3.0.
* `npm run test:app-suites` runs the own test suites of apps built on Express, on Express 5.3.0 and on the fork: Google's functions-framework, firebase-functions and Parse Server. All 6,844 tests pass on both. It runs once a week.
* The HTTP benchmark runs each server with Node's own memory settings. It limited each to 256 MB, which could make V8 slow for a whole round and cost the fork about 40% of its requests per second on 404s.

## 📝 Docs

* The performance guide says when to turn off the `ETag` and `X-Powered-By` headers, and what it gains: 4% to 17% more requests per second in our benchmark, depending on the scenario and the CPU. The benchmark has a row with both off, the same work as Fastify does by default.
* The compatibility page says what to do when a package loads something only Express 5.3.0 installs: Parse Server 9 needs `npm install router@2.2.0` next to the fork.
* The benchmark page has new numbers, from 2026-12-28: 26% to 72% more requests per second than Express 5.3.0, with Fastify 1.05 to 1.23 times faster than the fork.

5.5.7 / 2026-12-27
==================

## 🐞 Bug fixes

* Types: a package can add an overload to `express.Router()`, as `@types/express-ws` does, so `express.Router().ws(...)` compiles as it does with `@types/express`. It was an error, because `Router` was declared as a constant, which takes no overloads. It is now a function, and a class for `new express.Router()`, whose type is `Router`: leave `new` out to have `error()` and `listRoutes()`.

## 🧪 Tests

* `npm run test:monitoring` also runs its app with `import`, started as each tool's documentation says for ES modules, and requires the same lines.

## 📝 Docs

* The install page says how a framework that brings its own Express, such as NestJS, gets the fork, with npm and with pnpm, and which setting pnpm needs for types that extend Express's.

5.5.6 / 2026-12-27
==================

## 🐞 Bug fixes

* An Electron app packaged with `electron-builder` or `@electron/packager` starts again. Both leave out a `node_modules` folder inside a package, and 5.5.5 has its router in one, so the packaged app stopped with `Cannot find module './node_modules/router'`. The package now has a second copy of the router, in `lib/router/`, which Express loads when that folder is missing.
* On AWS Lambda behind `@codegenie/serverless-express`, a path no route matches gets its 404, and an error or a refused body its own status (such as 403 or 415). Express 5.3.0 answers each of these with an empty 500: the adapter's requests have a plain object as their socket, on which `on-finished` 2.4.2 called `socket.on()`.
* Under Jest, the "headers already sent" error names the method that was called (`res.json() was called after the response headers were sent`), as it does outside it. Jest runs Express in a context of its own, where Node's errors aren't instances of `Error`, and the name was only added to one that is.

## 🧪 Tests

* `npm run test:frameworks` runs an app of each of five frameworks built on Express (NestJS, the MCP SDK, Apollo Server, tRPC and express-ws), and one behind the AWS Lambda adapters `serverless-http` and `@codegenie/serverless-express`, on Express 5.3.0 and on the package as it is published. It requires the same status, headers and body for every request, and runs on every pull request that changes the code.
* The same check tests an app with Jest on both, with faked timers, spies and mocks, and requires the same 54 results.
* `npm run test:package` runs its app a second time without the package's `node_modules` folder, as an Electron packager leaves it.

## 📝 Docs

* The compatibility page says what pnpm needs: with it, Datadog and OpenTelemetry need `nodeLinker: hoisted` to see routes.
* The install page says how to build and install the latest `master`. The install from GitHub it gave before never worked, because the repository has no compiled code.

5.5.5 / 2026-12-27
==================

## 🐞 Bug fixes

* Monitoring tools see an app's routes again, as on Express 5.3.0. Sentry, Datadog and others find Express 5's router by its path, `node_modules/router/`, and patch it as it loads; this package has its own router, in `lib/router/`, where they didn't look. Since 5.4.0, Sentry recorded no route names, no middleware and **no errors thrown in handlers**, and Datadog no route names and no middleware. The published package now has the router in `lib/node_modules/router/`, still with no dependency on `router`. `require('express/lib/router')`, which Express 5.3.0 doesn't have either, no longer works in the published package.
* A tool that wraps the router's handlers can read which of a route's paths matched (`app.get(['/one', '/two/:x'], ...)`), and keeps working when something also subscribes to the `express.router.request` channel. In a trial with the router moved but without this change, Sentry recorded 32 of 55 spans with a subscriber, and Datadog no route for such a list of paths.

## 🧪 Tests

* `npm run test:monitoring` runs an app under Sentry, Datadog and OpenTelemetry, on Express 5.3.0 and on the package as it is published, and requires them to record the same. It runs on every pull request that changes the code, and the middleware suites now run on the published layout too.

5.5.4 / 2026-12-27
==================

5.5.3 was tagged but never published to npm: a timing race in one of its tests stopped the release. This version has everything in it, listed in its own section below.

## 🐞 Bug fixes

* An error after the response has ended, as in `res.send(data)` and then `next(err)`, no longer closes the connection. As on Express 5.3.0, that cut the rest of a large response (a 30 MB one stopped at 2.6 MB) or the client's next request on the same connection. A response that has started but not ended is still cut.

## ⚡ Performance

* A 304 for a file does the same for the five content headers it leaves out, of which only the type is set: about 1% fewer instructions. The instruction count has a new scenario for it, `static-304`.

5.5.3 / 2026-12-27
==================

## 🐞 Bug fixes

* The default error page and 404 page are sent whatever headers the app or the error set before. A `Trailer` header, or one in `err.headers` that Node refuses (no value, or a line break in it), made the page throw where nothing catches it: the client got no answer and the process ended, as on Express 5.3.0. With `Transfer-Encoding: chunked`, which a handler that means to stream may set before it fails, the page also had a `Content-Length`, which clients refuse. The page now leaves these headers out.
* A client can't end the process with a slow request body when the app has a timeout. The default 404 and error pages wait for the request's body, and were written even if something else had answered by then, such as a timeout middleware: that threw `ERR_HTTP_HEADERS_SENT` where nothing catches it, as on Express 5.3.0. The earlier answer now stands (from the open pillarjs/finalhandler#163, by hata6502).
* A handler that answers after a timeout did can't end the process. When the timeout calls `next(err)` and the handler's slow work ends later, the error of its `res.sendFile`, `res.download` or `res.render` had no `next` to go to: a `TypeError` where nothing catches it, as on Express 5.3.0. `req.next` is now the final handler when no router has the request, so that error is logged.
* `res.set('Content-Type', value)` with no value (`undefined`, `null`, `false` or `''`) leaves the type unset, so `res.send`, `res.json` and `res.sendFile` use their default, as in Express 5.3.0. Since 5.4.0 they sent the word: a proxy that copies a header the other server left out, `res.set('Content-Type', upstream.headers['content-type']).json(data)`, sent `Content-Type: undefined`.
* `req.accepts('')` gets a new array of every accepted type each time. 5.5.2 remembered the array, so a change to it was seen by later requests, and `req.accepts([''])` could get it instead of `false`.

## 🚀 Improvements

* The docs say how to install a 6.x release candidate next to middleware with a peer dependency on Express, such as `express-rate-limit`, which npm otherwise refuses with `ERESOLVE`: an override in `package.json`.
* The mutation reports are from a full run on the code of 5.5.2: 94.27 over 4,505 mutants. `reports/mutation-reasons.md` has the reason for each of the 258 survivors, by its line in that code.
* A differential test calls every request, response and app method, body parser and static option with 58 unusual values on Express 5.3.0 and on the fork, about 8,000 calls, and compares what comes of each. The comparison that became this test found the problems above.
* A second differential fuzz test sends random request bodies (JSON, forms, text and raw, compressed or cut short, in several charsets) and random `Accept*`, `Range` and conditional headers, many of them damaged, to Express 5.3.0 and to the fork, 3,000 requests of each kind, and requires the same answers.
* A test damages every object a handler can get from `req.accepts*`, `req.range`, `req.query`, `req.params`, `req.body` and the like, and sends the same request again: the answer must not change. The fork remembers parsed headers, and in 5.5.2 one of those arrays reached later requests.

## ⚡ Performance

* The router looks a request's method up in lower case instead of lower-casing it twice for every route it matches: 0.5% to 0.8% fewer instructions per request on CI's count for the scenarios that reach a route, and 1.5% fewer on a server made by `app.listen()` (39.94k to 39.35k for "Hello World!").
* The error page and the 404 page remove a header only when it is set. Node's `removeHeader()` deletes the property of one that isn't too, which costs more than asking.

5.5.2 / 2026-12-27
==================

## 🐞 Bug fixes

* `express.static`'s redirect of a folder to its path with a `/` no longer changes the parsed URL that `parseurl` keeps on the request. A logger that parsed `req.originalUrl` with it after the redirect got `null` for the path and a pathname with the added slash; it now gets the request's own. The redirect is the same. From expressjs/serve-static#255, which is still open there.

## 🚀 Improvements

* A test or a written reason for every mutant that survives a full mutation run, and a minimum score of 94 instead of 90. The run of 2026-12-26 scored 94.25 over 4,473 mutants of Express's own code (the first run scored 91.35); `reports/mutation-reasons.md` has the reasons, by file and line. The missing tests were added, among them: `app.param` with an array of paths of which only some have the parameter, `res.sendFile`'s callback when the connection closes halfway through the file, a `Range` whose unit only ends in "bytes", `res.redirect` with a status below 100, `res.download`'s options after a null filename, an `If-Match` tag with a space, and `req.accepts` negotiating a header and a list only once.
* The instruction count and the heap check have a `static` scenario: a small file sent by `express.static()`.
* They also have a `listen` scenario: `hello` with its request and response made as `app.listen()` makes them, with the app's prototypes. The others use plain ones, as on a server made by `http.createServer(app)`, so the path most apps take was tested but its speed never counted.
* Dead code removed. The vendored qs leaves out `stringify` and what only it used (`formats`, and `utils`' `encode`, `toCoercible`, `isBuffer` and `assign`): Express parses query strings but never writes one, so 875 lines of source that nothing could call are gone. `parse` is unchanged, still checked against npm qs 6.17.2 by the property tests. `res.jsonp` no longer checks that `JSON.stringify` gave a string, which it always does there.
* The Readme and the docs say how to install the 6.x line (`npm install express@npm:@abedmurrar/express@next`), what it needs, and which release line to pick. The generator page covers `--express 5` and `--express 6`.
* The docs say what `http.createServer(app)` costs, as measured on a CI runner: about 2.5 µs per request (7.8 µs for "Hello World!", against 5.3 µs, without the network or HTTP parsing), for changing the prototypes of each `req` and `res`, which `app.listen()` and `app.serverOptions()` avoid. The `app.listen()` examples that make their own HTTP and HTTPS servers pass `app.serverOptions()`, and its "convenience method for" snippet shows the server it really makes.
* A manual workflow, `measure.yml`, times each count scenario against the merge-base (`benchmarks/count/run.ts --counter time`), profiles them (`benchmarks/count/profile.ts`, with the `.cpuprofile` files as an artifact), or runs given test files, on a CI runner rather than a busy development machine.
* The instruction-count gate no longer flags a change that only moves when V8 compiles a function. V8 waits longer before optimizing a longer function, and with its default thresholds the router's `next()` was compiled at request 29,450 of the 30,000-request warm-up in `not-found`: a change that made it longer moved the compile into the measured window, which counted it as 2% more instructions per request. The harness now lowers V8's tier-up thresholds to a tenth, so every scenario is done compiling by 28,000 requests; the optimized code, and the time per request after the warm-up, are the same.
* The docs site has a [Changelog](https://abedmurrar.github.io/express/fork/changelog) page: this file, built into the site whenever it changes (the docs workflow now runs for History.md too). An upstream 0.x note's `<root>/public` is in backticks, so GitHub shows it and the site's build reads it as text, not an HTML tag.
* Mutation testing: a longer time limit (`timeoutFactor: 4` and `timeoutMS: 300000`), and six parallel jobs instead of three. Before, 136 of the 183 mutants counted as timed out, and so as detected, had only run past the limit, with no test failing, which made the score 95.22; Stryker stopped the other 47 as endless loops. They are now tested to the end, so the score says what the tests catch, and a pull request can reuse their results instead of waiting for the limit again. A change to `stryker.config.js` starts from no saved results, since those from another time limit aren't the same.

## ⚡ Performance

* `express.static` takes 7.4% fewer instructions for a small file (187.46k to 173.51k on CI's count). `send` resolved the root folder again for every request, though `express.static` had already done it once, and normalized the file's path twice; and `express.static` parsed the original URL of every request, though it reads it only for a request to the mount path itself. `res.sendFile` and `res.download` with a `root` normalize once too. No response changes.
* `express.urlencoded()` parses a flat form body (no `[`, `]`, `%5B` or `%5D`) without qs, with the parser the extended query parser has had since 5.4.0, now in `src/flat-query.ts`. The result is what qs gives, with `extended` true or false: repeated keys as arrays, `+` as a space, malformed escapes kept, empty and `__proto__` keys dropped. Bodies with brackets, in `iso-8859-1` or read with `charsetSentinel` still go to qs. The parser also looks for `%` and `+` in each key and value only when the whole string has one. The instruction count has a new scenario for it, `post-form`, a form with six fields: 158.0k instructions per request before, 120.5k after (-23.75%). The `query` scenario takes 1.2% fewer.
* The router goes on to a middleware, or a route without parameters, without first making the callback that waits for parameter callbacks, which such a layer never has (router 2.2.0's `processParams` made it for every layer, then found no parameters). On CI's count, ten middleware take 2.24% fewer instructions, and a route with a parameter the same.
* `req.accepts()` remembers its answer for an Accept header and a list of types, so `res.format()` negotiates a browser's Accept header once rather than on every request: on a CI runner a `res.format()` request takes 10.44 µs against 14.66 µs, 28.8% less. The answers are the same; each map holds at most 100 entries, and a header over 1,024 characters isn't kept. A list with a type that isn't a string, or has a NUL in it, and `req.accepts()` with no types are negotiated every time.

5.5.1 / 2026-12-26
==================

## 🐞 Bug fixes

* `express.json`, `express.raw`, `express.text` and `express.urlencoded` answer a gzip, deflate, brotli or zstd request that closes before its body arrived with a 400 `request.aborted` error, as they answer an uncompressed one (body-parser's upstream PR 781 by Phillip Barta, unreleased upstream; synced from abedmurrar/body-parser#3). Express 5.3.0 never called the next handler, so the request waited forever.
* The default error page shows the status code for an error status with no name, such as 499 (finalhandler's upstream PR 170 by Johnny J. Huirilef Millán, unreleased upstream; synced from abedmurrar/finalhandler#7). Express 5.3.0 showed `<pre>undefined</pre>` in production.
* With `trust proxy` set, tabs around an `X-Forwarded-For` address are trimmed, as spaces are, so `req.ip` and `req.ips` don't have them (forwarded's upstream PR 49 by Spoko Dev, unreleased upstream; synced from abedmurrar/forwarded#2).
* The dotted part of an IPv6 address must be decimal, as for `inet_pton` (ipaddr.js's upstream commit 97f20854 by Parikshit Pawde, unreleased, on its 2.x line; synced from abedmurrar/ipaddr.js#3). Express 5.3.0 read `::ffff:0x7f.0.0.1` in `X-Forwarded-For` as `::ffff:127.0.0.1`, so `trust proxy` 'loopback' trusted it and `req.ip` skipped it; it is now not an IP address, and not trusted.
* `res.format` passes a callback's rejected promise to `next(err)`, as a route handler's goes (upstream issue #7662, upstream PR #7663 by rohan-bhau). An `async` format callback, or `default`, that threw left the request hanging in Express 5.3.0, with an unhandled rejection. A rejection with no reason gets the router's `Rejected promise` error and `EXPRESS_ERR_REJECTED_PROMISE`.
* `res.redirect` sets no headers before throwing for a bad status (upstream issue #7660, upstream PR #7661 by rohan-bhau). For `res.redirect(9999, url)`, `302.5` or `'301'`, Express 5.3.0 set `Location`, `Vary` and `Content-Type`, then threw, so the error handler's response carried them. The error and its stack frames are unchanged.
* `qs` is synced to 6.17.2 from our fork (abedmurrar/qs#3), so the extended query parser and `express.urlencoded({ extended: true })` give what qs 6.17.2 gives, which is also what a fresh install of Express 5.3.0 gets. Among 6.17.2's fixes: a pair splits at its first `=` when encoded brackets come after it (`?a=x%5By%5D=z` is `{ a: 'x[y]=z' }`, not `{ 'a=x': { y: 'z' } }`); a value is kept when an object takes its key (`?a[b]=1&a=` is `{ a: [{ b: '1' }, ''] }`, not `{ a: { b: '1' } }`); an index past `arrayLimit` after a plain value stays the key (`?a=1&a[25]=2` gives key `25`, not `26`); with `charsetSentinel`, the `utf8` sentinel is recognized in lowercase hex too; and with `interpretNumericEntities`, a lone surrogate half or a number above U+10FFFF decodes to U+FFFD (6.17.1 turned `&#1114172;` into `<`). `stringify` has fixes too, mostly for `arrayFormat: 'comma'`. One behaviour change, which Express never reaches because it only parses strings: with object input, merging two arrays copies the second array's own keys, so its own `__proto__` key sets the merged array's prototype (in that result only).
* `req.get` gives `undefined` for a missing header named after an `Object.prototype` property (upstream issue #7658, upstream PR #7659 by rohan-bhau). Express 5.3.0 gave `Object` for `req.get('constructor')` and `Object.prototype` for `req.get('__proto__')`, because Node's headers object inherits from it.
* The view-constructor example passes a failed request to GitHub to the render callback, once, instead of throwing an uncaught `'error'` (upstream PR #7657 by hvboq).
* `If-Match: *` is satisfied by a file sent without an ETag: `res.sendFile`, `res.download` and `express.static` with ETags off answer 200, where Express 5.3.0 answered 412 Precondition Failed. RFC 9110 has `*` match any current representation. From send's fix on upstream `master`, not yet released (pillarjs/send 4d246b34 by yash, send PR 317).

## 🚀 Improvements

* Releases come from two lines: `npm run release` runs on `master` for 5.x and on `6.x` for 6.x, and refuses a version of the other line. The release workflow publishes a release of an older line as `latest-<major>`, so a 5.x patch after 6.0.0 doesn't take npm's `latest` back (RELEASING.md).
* Tests for the mutants that survived the first full mutation run, each checked by planting its mutant: `req`'s and `res`'s once-per-process deprecations (seen even when another test file triggered them first, through `test/support/deprecations.ts`), three `Host` cases, a string `maxAge` in `res.cookie`, `res.sendFile`'s errors and events, `app.render()` with a synchronous engine and a changing view cache, the extended parser dropping an empty name, send's edge cases, and the router's promise-like returns, warnings, edge cases and the error a traced handler reports first.
* Tests from upstream's pull requests: the `If-Modified-Since` tests send a date, not the `toUTCString` function, plus a stale-date test (upstream PR #7650 by hvboq); `assert.throws` gets a pattern where it was given only a message, so it checked nothing (upstream PR #7653 by hvboq); an unused `.set()` argument is gone (upstream PR #7654 by hvboq). `res.render`'s comment says who sends the response (upstream PR #7668 by noritaka1166).
* The ROADMAP appendix has a decision for each of the 21 issues and pull requests opened upstream from 2026-12-22 to 2026-12-25, and a new section of work. `research/build-appendix.js` reads rows marked "won't do" too, which decisions point to, and a stray empty cell in one row is gone: the script had stopped passing.
* Mutation testing with Stryker on Express's own code, `src/*.ts`, `src/router` and `src/send` (`npx stryker run` after `npm run build`). The mutation workflow runs every mutant weekly and on demand and only the changed ones on pull requests, in three parallel jobs by file (a full run in one job took 288 of its 330 minutes), and fails when their total score, from `scripts/mutation-report.js`, is below 90. A full run scored 92.04 over 4,436 mutants; `reports/mutation-baseline.md` has the scores and lists the surviving mutants. New tests catch changes that the first run's tests missed: 100 as the lowest status code, `app.render()` with several view directories, a trimmed `X-Forwarded-Proto`, an IPv6 `Host` ending in `::`, and send's error-page and redirect headers, `Content-Encoding` removal, cacheability and `If-Match`.
* A tracing test for an async handler that calls `next(err)` and then rejects with an error another router already reported on the request: its trace keeps the first error, and the second isn't published again. With the sync throw's test in `test/router/fork-edge-cases.ts`, it covers the last tracing mutant that had no test.

## ⚡ Performance

* The router's `trimPrefix` moves its mount-path trimming into a helper, and its layers pass a rejected promise on through another one, so V8 inlines `trimPrefix` into `next()` and allocates no context per handler call: 0.76% fewer instructions per request with ten middleware (mw10), and the same within 0.1% on hello, params and routes100.
* The router skips the layers whose literal path a request can't match, without running their regexes, as on 6.x since #166. A layer is indexed by the text every path it matches must have: `/users` for `app.get('/users')` or `app.use('/users', ...)`, `/r42` for `app.get('/r42/:id')`. Runs of 8 or more indexed layers are looked up by the request path. The index only skips: every layer it names still runs its match, and every layer it skips is checked to be the one it indexed, with the same matchers, or the index is dropped, so a changed `router.stack` or replaced matchers can't make it skip a handler such as an auth check. Without `sensitive`, only ASCII paths are indexed, because the regex's `i` flag without `u` folds case differently from `toLowerCase()` outside ASCII. path-to-regexp 8.4.2, which master has, has the same path syntax, case folding and trailing slash as 6.x's 9.0.1, which the index was written for. After EriksRemess/express 51eb5cbb (Ēriks Remess).
* The router reads whether its `debug` namespace is enabled once per request, where it read it for every middleware: `debug`'s `enabled` is a getter. Turning the namespace on in the middle of a request takes effect from the next request.
* `res.format` builds the Content-Type in a helper, which keeps it small enough for V8 to inline into the route handler (it was 450 bytes of bytecode, near the 460-byte limit; the promise check above would have pushed it over): 2.9% fewer instructions per request on the `format` count, where the check alone added 1.7%.
* `res.send` sets a string body's Content-Type in a helper. Inlined into `res.send`, `res.type('html')` used up its inlining budget, so V8 left the ETag functions, which run on every response, as calls. In CI's count, a handler that sends a string runs 0.2% to 0.3% fewer instructions per request; `res.json`, whose Content-Type is set before `res.send`, makes one call more (up to 0.16%).

5.5.0 / 2026-12-25
==================

## ✨ Additions

* `app.serverOptions()` returns the `IncomingMessage` and `ServerResponse` classes `app.listen()` gives its server, for `http.createServer(app.serverOptions(), app)` and `https.createServer({ ...tls, ...app.serverOptions() }, app)`. The server then makes `req` and `res` with the app's prototypes, so the app no longer changes them on every request, which on `http.createServer(app)` costs about as much as the rest of a small request.

## 🐞 Bug fixes

* `res.format` sends the parameters of the type it picked, as the key has them, without `q` (upstream PR #7638 by Mike Dabydeen). Express 5.3.0 sent the type alone, so a `'multipart/mixed; boundary=example'` handler answered `Content-Type: multipart/mixed`, which no client can split.
* `res.send` makes no `ETag` for a 204, 205 or 304, whose body it drops, and calls no custom `etag` function for them (upstream PR #7640 by DongMin Yeo). Express 5.3.0 sent the ETag of the dropped body (for `res.sendStatus(204)`, the hash of `No Content`), so a conditional GET with it turned a 204 or 205 into a 304, and a 205 lost its `Content-Length: 0`. An ETag the app set is kept.
* `res.clearCookie` ignores `signed`, as it ignores `maxAge` and `expires` (upstream PR #7639 by DongMin Yeo): the cleared cookie is empty, and clearing a signed cookie needs no cookie secret. Express 5.3.0 sent `sid=s%3A.<signature>` with a secret, and threw `cookieParser("secret") required for signed cookies` (a 500) without one, so the options of `res.cookie(name, value, { signed: true })` couldn't clear it.
* `res.download` with an empty path throws, as `res.sendFile` does, and `null` as its third argument means no options, as `undefined` does (upstream PR #7646 by DongMin Yeo). Express 5.3.0 resolved `''` to the working directory and passed the `EISDIR` to the next handler (often a 404), and `res.download(file, { maxAge: '4h' }, null)` answered 500.
* `res.links` leaves out a relation whose URL is `null` or `undefined`, alone or in an array (upstream PR #7610 by W). Express 5.3.0 sent `<undefined>; rel="prev"`, which a pagination helper with no previous page produced. When nothing is left, the `Link` header stays as it was.
* A value `app.set` rejects for `etag`, `query parser` or `trust proxy` is no longer stored: the value is compiled before it is set (upstream PR #7645 by DongMin Yeo). In Express 5.3.0, after `app.disable('etag')` a throwing `app.set('etag', 'invalid')` left `etag` set to `'invalid'`, so `res.sendFile` sent ETags while `res.send` didn't, and a throwing `trust proxy` on a mounted app hid the parent's setting from then on.

## 🚀 Improvements

* The qs and negotiator differential tests reach three cases their random inputs missed: empty arrays with comma format, `commaRoundTrip` and `allowEmptyArrays`; several `+` in one string, on both of decode's paths; and language tags matched by prefix either way round. Bugs planted in each now fail them (abedmurrar/qs#2, abedmurrar/negotiator#2).
* `statuses` is vendored from our fork (abedmurrar/statuses), with 2.0.2's results and codes, for `res.sendStatus()`, `res.redirect()`, finalhandler and send. It is no longer a direct dependency; the npm package stays installed for `http-errors`.
* body-parser's seven per-request debug calls are made only when a `body-parser:*` debug namespace is enabled, so their arguments aren't built otherwise, as the router's are (#211). From our body-parser fork (abedmurrar/body-parser#2).
* `express.json()`, `express.text()` and `express.urlencoded()` decode a `utf-8` body once, when it has all arrived, with one `TextDecoder` shared by every request, where each request made its own and fed it every chunk: about 97 ns instead of 276 ns for a small body. The text is the same, and so are the errors.
* Sync `type-is` from our fork: `typeis()` takes a type equal to the request's as a match without splitting both, which every body parser calls once per request (abedmurrar/type-is#3). `typeis('application/json', ['application/json'])` takes about 103 ns instead of 234 ns, and about 158 ns instead of 419 ns with `; charset=utf-8`. Same results.
* Sync `encodeurl` and `finalhandler` from our forks: `encodeUrl()` returns a URL with nothing to encode after one test, about 26 ns where its two replacements took about 135 ns (abedmurrar/encodeurl#2), which `res.location`, `res.redirect`, `express.static`'s redirect and the 404 page use; and the 404 and error page skips its two `replaceAll()` calls when the message has no line break or double space, about 140 ns (abedmurrar/finalhandler#3). Same output.
* The README and the docs site name the npm package, `@abedmurrar/express`, and its install command (`npm install express@npm:@abedmurrar/express`) where they said to install `express` or that the fork wasn't on npm yet, and the README has an npm badge. `package.json`'s `homepage` is the docs site, and `repository` is in the form npm publishes, so `npm publish` no longer rewrites it. Links to the packages Express runs from our forks (`accepts`, `type-is`, `qs`, `proxy-addr`, `etag`, `bytes`, `path-to-regexp`, `serve-static`) go to those forks, the FAQ's example links go to this repository's examples, and the security page sends fork vulnerabilities to this repository's policy. Links that credit upstream or point at what the site doesn't copy still go upstream.
* Update the vendored `negotiator` and `accepts` to our forks, https://github.com/abedmurrar/negotiator (its `1.x` line: negotiator 1.1.0 ported to TypeScript from Express's copy, with its header cache, abedmurrar/negotiator#1) and https://github.com/abedmurrar/accepts (its `2.x` line: accepts 2.0.0 ported the same way, abedmurrar/accepts#1) ([#193](https://github.com/abedmurrar/express/pull/193)): `export =` in place of `module.exports =`, with their types in a namespace merged with the function, so `lib/negotiator` (and each of its `lib/` files) and `lib/accepts` have no `__esModule` marker and `import` lists the names negotiator 1.1.0 and accepts 2.0.0 have. The answers are unchanged. The forks' tests come with them, including their property tests, which compare every answer, error and property read with the npm negotiator 1.1.0 and accepts 2.0.0 (`accepts-2.0.0` is a new dev dependency).
* Sync `qs` from our fork, https://github.com/abedmurrar/qs (its `6.x` line: qs 6.17.1 in strict TypeScript, ported from our `src/qs`, abedmurrar/qs#1) (#192). The code is the same; each file now has one `export =` and loads the others with `import x = require()`, so the compiled `lib/qs/*.js` files have no `__esModule` marker and `import` lists the names it lists in qs 6.17.1, and the shared types moved to `src/qs/types.d.ts`. Its results are 6.17.1's for every input except `utils.markOverflow()` given a primitive, which throws a `TypeError` as our copy already did; the fork's property test (22 properties against the npm package, comparing results, errors, option reads, callback calls and the input afterwards) now runs here as `test/qs/property.ts`.

## ⚡ Performance

* The router reads no params from a matched layer whose path has none (a static route, a mount path such as `app.use('/admin', ...)`), instead of calling `Object.keys()` on its empty params object: on path-to-regexp's null-prototype objects that call costs more than the regular expression. Timed on its own, matching `/about` takes about 77 ns instead of 94 ns. `layer.keys` is still a new empty array for each match.
* `req.fresh` reads the response's `ETag` and `Last-Modified` only when the request has an `If-None-Match` or `If-Modified-Since` header: without one it is false whatever they are. `res.send` reads it on every response, and for a request with neither header it takes about 3 ns instead of 94 ns.
* Each router a request passes through allocates less: it saves `req.baseUrl`, `req.next` and `req.params` in one closure instead of two arrays and a closure, and makes the record of called `router.param()` callbacks only for a layer with params. About 240 bytes fewer per hello request (8.9 KB to 8.7 KB, sampled).
* The router's three per-request debug calls are made only when the `router` debug namespace is enabled, so a request with DEBUG off doesn't build their arguments: ten middleware run 0.99% fewer instructions, `express.json()` 0.69% fewer, the rest 0.05% to 0.2% fewer.

5.4.1 / 2026-12-22
==================

## 🐞 Bug fixes

* The release workflow starts on a version tag: its CI job now grants the `checks: write` permission that ci.yml's coverage job asks for. Without it GitHub refused to start the run, so v5.4.0's run failed before CI and was published by hand, as RELEASING.md describes for the first version.
* The GitHub release page of a version links to its section of History.md at the tag (`node scripts/changelog.js link`) instead of copying the notes: on a release page, GitHub turns the upstream references the notes credit into links that show up on the upstream issues. No release page was made for v5.4.0 for that reason. `npm run release` and the link also work in a Windows checkout now, where History.md has `\r\n` line ends and no heading was found, so the script said the unreleased notes were empty.

5.4.0 / 2026-12-22
==================

## ✨ Additions

* Add `app.listRoutes()` and `router.listRoutes()`, which list the routes registered on an app or a router and the routers and apps mounted on it, as one `{ path, methods, router }` object per path. `router.listRoutes()` is ported from router 2.3.0 (pillarjs/router#174 by Sebastian Beltran (bjohansebas)), and `app.listRoutes()` from PR #7531 by the same author, reworked: a mounted app is listed as the app itself, also when it is mounted with `router.use()`, and no app's router is created to list it. In PR #7531 listing creates them, which fixes an app's `strict routing`, `case sensitive routing` and `strict mount routing` settings. Regular expression paths are copies. OPTIONS responses and `route._methods()` without an argument stay as in Express 5.3.0.
* Deprecation warnings, through `depd` as in Express 5.3.0, for what the fork's 6.x line removes or changes and an app's code can be told about: `res.send()` with an object, array, number or boolean (#2249; it keeps sending JSON, use `res.json()`), `res.set('Content-Type', ext)` with a file extension (#7145; use `res.type()`), a number for `trust proxy` (#6541), a request whose `Referer` and `Referrer` headers differ, read with `req.get('referer')` (#3951), a query string over the 1,000-parameter limit (#5878), and a `res.render()` or `app.render()` callback that throws on a missing view. Behaviour is unchanged: each one only prints, to stderr, and `--no-deprecation` or `NO_DEPRECATION=express` turns them off. The ones that can fire on every request print once per process (depd reads the stack on every call to find the call site); the others once per call site. See the Deprecations list in docs/fork/differences.md.
* Opt-in strict routing on the mount path (#2281): the `strictMount` router option, and the `strict mount routing` app setting for an app's own router (inherited by sub-apps like `strict routing`). With `strict` also on, a request with nothing after the mount path matches only the router's routes for `''`, so with `app.use('/dir', router)`, `router.get('/')` answers `GET /dir/` and not `GET /dir`, and `router.get('')` answers `GET /dir`. The mount itself still matches both, so middleware runs as before. Off by default: a strict router without it still lets a `/` route answer both, as in Express 5.3.0. The open pillarjs/router#189 instead stops a `/api/` mount from matching `/api` for every router, which changes apps that don't ask for it.
* `diagnostics_channel` events (PR #6959, #7041, issue #6353), for APMs and tracers. Every middleware, route handler, error handler and `app.param()` callback the router runs is traced through the `express.router.request` `TracingChannel`, ported from router 2.3.0 (pillarjs/router#196, #207 and #223 by Abdelrahman Awad (logaretm), and #215 by Sebastian Beltran (bjohansebas)): `start` and `end` around the call, `asyncStart` and `asyncEnd` when a returned promise settles, and `error` once per error, where it starts (`next(err)`, a throw or a rejection). The context has `req`, `res`, `handler`, `layer`, `route` (the pattern that matched, such as `'/users/:id'` or a mount path), and `param`, `errorHandler`, `incomingError`, `error` and `result` where they apply, the same channel and payload as router 2.3.0, so subscribers written for it work unchanged; stores bound on `start` follow the request into async handlers. `express()` publishes `{ app }` on `express.initialization` (from PR #7041 by DemianParkhomenko, Fastify's `fastify.initialization`). With no subscribers nothing is published, no context is built and no error is recorded: each router and each route checks `hasSubscribers` once per request, where router 2.3.0 checks before every handler and stores the matched pattern on every request (instruction count -0.02% to +0.18% per request; router 2.3.0's way measured up to +1.05%). Subscriber errors don't reach the request (Node rethrows them on the next tick). PR #6959's `express.request.*`, `express.middleware.*` and `express.route.match` channels are not taken: they wrapped every handler at registration (changing `layer.handle` and adding work to every call), and Node's `http.server.request.start` and `http.server.response.finish` already mark a request's start and end. Documented in docs/api/diagnostics.md, typed as `RouterTraceContext` and `InitializationMessage`.
* Warn, on the `express:router` debug namespace, about routes that can't work as written, when they are registered: a path no request can match (#2511), because its literal text has a space, a control or non-ASCII character, a `?` or a `#` (none of which is ever in a request's still-encoded path), or doesn't start with `/`, with the character's encoded form; and the same method and path registered twice on the same router, naming both by stack index and handler name. Only what the path string proves is flagged. Nothing is printed without `DEBUG=express:router` (or `express:*`), and the checks only run while it is enabled, so they cost nothing per request.
* Add `req.originalRoute` (#2501): the full path pattern of the route that matched, the path of every router and sub-app it is mounted under followed by its own, so `router.get('/users/:id')` under `app.use('/api', router)` gives `'/api/users/:id'` for `GET /api/users/7`. Mount paths are joined as `req.baseUrl` joins them, a path array gives the entry that matched, and a RegExp route or mount gives `undefined`, since it has no path form. It is set and kept exactly as long as `req.route` is, so error handlers see the route that failed, and a 404 handler sees `undefined` unless a route matched and passed the request on. The router records the mounts and the route as it goes, and the string is built only when read; the request prototype's enumerable keys are unchanged. Upstream's proposals (pillarjs/router#34 and #86, `req.matchedRoutes`) built an array of every matched path on every request and were never finished.
* The `ERR_HTTP_HEADERS_SENT` error thrown when a response method is called after the headers were sent names the method (expressjs/express#7560): `Cannot set headers after they are sent to the client: res.json() was called after the response headers were sent`, where Express 5.3.0 gave Node's message alone. It covers `res.send`, `res.json`, `res.jsonp`, `res.sendStatus`, `res.redirect`, `res.render` (passed to `next(err)` without a callback), `res.set`, `res.append`, `res.cookie`, `res.clearCookie`, `res.location`, `res.type`, `res.attachment`, `res.links`, `res.vary` and `res.format`, and names the method the app called (`res.json()`, not the `res.set()` inside it). Only the message changes: it is the same error object, with the same class, `code` and stack frames, thrown or forwarded from the same place, and Node's text is still its start. Each method names it in a `catch` block, so nothing runs unless the error is thrown.
* Add the `view engines` setting (expressjs/express#2708, #3485; PR #3569 by boycce, reworked): a view name without a known extension tries the `view engine` extension, then each listed one, in order, and renders the first file found, so `app.set('view engines', ['pug', 'html'])` renders `page.pug` or `page.html` with `res.render('page')`. It's opt-in: without it, nothing changes, including the "No default engine was specified" error. Each extension is tried in every `views` folder before the next one, so an app that sets `view engine` keeps rendering the same file. An extension with no engine and not listed is part of the name (`user.profile` renders `user.profile.pug`), and when nothing is found, the error lists the extensions tried. Sub-apps inherit the setting, and with `view cache` on the file found is cached under the name.
* `req.signal`, an `AbortSignal` that aborts when the client goes away before the response has finished, to pass to `fetch`, database drivers and timers. It is made on first read (a request that doesn't read it gets no signal and no listener), never aborts once the response has finished while the client was still connected (a response ended after the client left, such as the 400 for an aborted body, still aborts it), is already aborted when read after the client has gone, and is the same signal in a mounted sub-app. The reason is the default `AbortError` `DOMException`, as for Node's own `IncomingMessage#signal` and Fastify's `request.signal`. Node.js 24.16 and 26.1 added a signal of their own, but up to 24.19 and 26.6 it also aborts after every normal response (nodejs/node#64390), and Node.js 22 has none, so Express defines it, the same on every supported version. It isn't enumerable, so the request prototype's keys are those of Express 5.3.0, and before an app has handled the request (an `upgrade` listener, for example) it reads as on Express 5.3.0. Assigning `req.signal` still sets an own property, as on Node.js 22 with Express 5.3.0, so a middleware that sets its own signal keeps working.
* Every error Express creates has a stable `code` (expressjs/express#6951; the names follow expressjs/express#6982 by gayanMatch and UlisesGascon), such as `EXPRESS_ERR_VIEW_NOT_FOUND` or `EXPRESS_ERR_SEND_DOTFILE_DENIED`: 42 codes, for errors thrown by `app`, `req`, `res`, the router, `res.sendFile` and `express.static`, and for those passed to `next()` (view lookup, `res.format`'s 406, an undecodable route parameter, a promise rejected without a reason, and the 400 to 416 errors of file serving). Listed with what raises each in docs/api/errors.md, and as the `ErrorCode` type. The property is own, writable and configurable but not enumerable (as `cause` is, and as the TC39 `code` proposal specifies), so `JSON.stringify`, `Object.keys` and `util.inspect` show the same as on Express 5.3.0; messages, classes, `status`, `statusCode`, `expose` and stack frames are unchanged. Errors that already have a code (`ENOENT`, `EISDIR`, `ECONNABORTED`, `ERR_HTTP_HEADERS_SENT`) keep it, and body-parser errors keep their `type`.
* Add `app.error()` and `router.error()` (#2896, #3367; pillarjs/router#59 proposed `router.error()`): error handlers, mounted with an optional path as `app.use()` mounts middleware, that run only for an error, whatever their `length`. Express tells an error handler by its four parameters, so one whose `length` isn't 4 (no `next`, a default or rest parameter, a wrapper, `bind`, a compiler or a minifier) silently became a normal middleware that ran on every request while errors passed it by. They run in stack order with everything else, a sub-app or router passes the errors it doesn't handle to its parent's, and `next(err)` and `next()` work as from any error handler. Counting parameters still works: an error handler of four parameters added with `app.use()` or inside a route is unchanged. A router or an app given to `error()` throws a `TypeError` with the new code `EXPRESS_ERR_ERROR_HANDLER_IS_ROUTER`, since it can't take the error. The router marks the layer (`layer.errorOnly`, `false` on the prototype), so dispatch reads one more property, and nothing else changes for apps that don't use it. Express 2 had an `app.error()` that added handlers run after everything else; this one keeps its place in the stack, as `app.use()` does. In TypeScript, `express.Router()` returns the new `RouterWithErrorHandlers` type, a `Router` with `error()`; the `Router` type is unchanged, so routers typed with `@types/express-serve-static-core` stay assignable to it, and a variable annotated `express.Router` doesn't show `error()`.

## 🐞 Bug fixes

* With `view cache` on, `app.render` and `res.render` look a cached view up again when `app.engine()` replaces its engine (in the app or a parent it's mounted on) or the `views`, `view engine`, `view engines` or `view` setting changes. Express 5.3.0 kept the old engine and file until a restart (#182, expressjs/express#7625). Views nothing changed for are still reused, and a view put in `app.cache` by hand is used as it is.
* `req.fresh`, and the 304s of `res.sendFile`, `res.download` and `express.static`, treat a tab in an `If-None-Match` list as whitespace, as RFC 9110 section 5.6.3 says: `If-None-Match: "bar",\t"foo"` now matches the ETag `"foo"`, where Express 5.3.0 (fresh 2.0.0) compared the tab as part of the ETag and sent the full response. A tab inside an ETag is still part of it. From our fork, abedmurrar/fresh#2, a port of upstream's unreleased jshttp/fresh#77 by spokodev (#119).
* `res.send` sends the bytes of an ArrayBuffer, a SharedArrayBuffer, a DataView and every typed array, exactly the view's `byteOffset` and `byteLength` window, with or without an ETag. Express 5.3.0 sent an ArrayBuffer as the JSON `{}`, a DataView as an empty body, and other typed arrays one byte per element (a `Uint16Array` lost its high bytes), or answered 500 when ETags were off and the array was small. `Buffer` and `Uint8Array` bodies are unchanged, and a view of a detached buffer still sends an empty body (#7362, #7510, #7538). Ported from PR #7574 by Jasper (jipeng6036-del), which builds on PR #7542 by Prince Jain; ArrayBuffer and SharedArrayBuffer support from PR #7363 by Siddharth Mehta, detected with `util.types.isAnyArrayBuffer` instead of `Symbol.toStringTag`, which any object can fake. Thanks also to Nikhil Jangid (PR #7511) and Oubaida Awaw (PR #7410).
* `res.redirect` leaves out `Content-Length` when `Transfer-Encoding` is set, as `res.send` already does; Node's HTTP client rejected the response before (#7506). Ported from PR #7508 by 0d00ciallo0721.
* `res.set('Content-Type', type)` keeps a type that `mime-types` doesn't know as given, instead of sending `Content-Type: false` (#7034). Ported from PR #7035 by Varun Chawla. `res.send` with a string body (and so `res.json` and `res.jsonp`) then keeps that value as well, since a value with no `/` has no charset to add; 5.3.0 replaced the `false` with its default type, and the upstream PR alone would have thrown "Invalid type" there.
* `res.cookie` with `expires: 0` and a `maxAge` sends `Max-Age` without `Expires` (#5150). Ported from PR #5151 by Mart (nbkhope). Any other `expires` is handled as before.
* Three members of the types that Express 5 does not have (`req.accepted`, `res.charset` and `app.stack`) are marked `@deprecated`, with their types unchanged.
* `res.jsonp` sends plain JSON when the callback has no allowed characters (for example `?callback=!!!`), instead of `text/javascript` that doesn't parse. Ported from PR #7161 by Andrew Stellman.
* `res.sendFile` and `res.download` honour a per-call `etag` option: `{ etag: false }` leaves the ETag out and `{ etag: true }` sends one when the app's `etag` setting is off (#4750). The setting is now the default, used when the option is `undefined` or `null`. `res.sendFile` also no longer writes the setting onto the caller's options object, so a frozen options object works and a shared one isn't changed. Ported from PR #7467 by Ngo Quoc Viet. The generated differential scenarios now give `res.sendFile` a fresh options object per call, since Express 5.3.0 changes it.
* `res.render` without a callback, called after another response was sent, passes the `ERR_HTTP_HEADERS_SENT` error to `next(err)` instead of ending the process (#7560). The view engine's callback always runs later (`View#render` defers it), so nothing caught the throw from `res.send`. A callback given to `res.render` is called as before. Ported from PR #7559 by Ibrahim Hafez.
* `res.render(view, options)` merges `res.locals` into a copy of `options` instead of writing `_locals` onto the caller's object, so a frozen options object renders (it used to answer 500) and a shared one no longer keeps the last request's `res.locals`. The engine gets the same options as before. Ported from PR #7541 by Enes Uygur.
* A view name ending in `.` (`res.render('index.')`) is treated as a name without an extension, so it gets the default engine's extension and the usual "Failed to lookup view" error through the callback, instead of a `require('')` error thrown synchronously from `app.render` (#7350). An engine registered for `.` still handles such names, and without a `view engine` the name throws the same error as any name without an extension. Ported from PR #7392 by Arya Riteshkumar Mirani, which keeps the `.` engine case that PR #7351 by Srinu desetti drops.
* `res.links` adds nothing when it has no links to add: an empty object, or relations whose value is an empty array. Express 5.3.0 sent an empty `Link` header for `res.links({})`, and `res.links({ next: url, prev: [] })`, or a later call that added nothing, left a trailing `, ` in the header, which RFC 8288 doesn't allow. An existing `Link` header is now left as it is, and other relations are joined without empty entries. Combines PR #7320 by JSap0914 (empty arrays) and PR #7578 by Nanasi (spellsaif) (an empty object): the link values are collected first, and the header is left alone when there are none.
* `res.append` keeps an existing empty header value: after `res.set('Warning', '')`, `res.append('Warning', value)` gives `['', value]`, which Node sends as two header lines. Express 5.3.0 treated the empty value (or a number 0 set with `res.setHeader`) as no header and replaced it. Ported from PR #7332 by lin-hongkuan.
* `res.redirect` with a status that has no standard message, such as `res.redirect(399, url)`, names the status by its number in the text and HTML bodies (`399. Redirecting to ...`), as `res.sendStatus` does, instead of `undefined`. `Content-Length` follows the new body, and statuses with a standard message are unchanged. From PR #7045 by cui (cuiweixie), with the HTML `<title>` fixed too, which that PR misses. PR #7407 by Nanasi (spellsaif) uses the word "Redirecting" instead, which reads "Redirecting. Redirecting to ...".
* `normalizeType` in `express/lib/utils`, which parses `res.format`'s keys, keeps a quoted parameter value whole. `text/plain; foo="a;q=0"; bar=baz` gives `foo` `"a;q=0"` and quality 1, where Express 5.3.0 cut `foo` at the quoted `;` and read the quoted `q=0` as the quality. A parameter now ends at the next `;` outside a quoted string, and inside one a backslash escapes the next character (RFC 9110 section 5.6.4). Without quotes the result is the same as before (a new property test compares it with Express 5.3.0), and responses don't change, since `res.format` only uses the type before the parameters. From PR #7479 by MD Ali Kadar (mdalikadar), rewritten: its scan treats every quote that follows a backslash as escaped, so `foo="a\\"; bar=baz` (an escaped backslash, then the closing quote) swallowed `bar`.
* **Security:** userinfo in the `Host` header no longer becomes `req.hostname`. Express 5.3.0 cut the host at its first `:`, so `Host: admin.example:x@public.example` gave `req.hostname` `admin.example` and passed a guard such as `if (req.hostname === 'admin.example')`. `req.host` now drops everything up to the last `@` (userinfo is not part of a host, RFC 3986 section 3.2.1, and RFC 9110 section 4.2.4 says a client must not send it), from the `Host` header and from a trusted `X-Forwarded-Host` alike, so `req.hostname` and `req.subdomains` follow the real host. A host whose port is not all digits, for example an encoded `@` in `evil.example:x%40good.example`, gives `req.host` and `req.hostname` `undefined`. Ported from upstream PR #7317 by Sebastian Beltran (bjohansebas).
* **Security:** a trusted `X-Forwarded-Proto: HTTPS` (any case) now counts as secure. `req.protocol` lowercases the forwarded value, since a scheme is case-insensitive, so `req.secure` is `true` for `HTTPS` as for `https`. Express 5.3.0 gave `req.protocol` `HTTPS` and `req.secure` `false`, so a proxy that sends uppercase made every request look like plain HTTP (secure cookies not set, HTTPS redirects looping). Ported from upstream PR #7330 by lin-hongkuan.
* `req.subdomains` is empty for an IPv6 host with dots, such as `[::ffff:127.0.0.1]` (#7532). `req.hostname` keeps the brackets and `net.isIP()` doesn't accept them, so Express 5.3.0 split the address on its dots and gave `["0", "[::ffff:127"]`. The brackets are now removed for the IP check only, so with `subdomain offset` 0 the result is still the whole host. Ported from upstream PR #7533 by Johnny J. Huirilef Millán (johnnyhuirilef).
* `req.subdomains` ignores the trailing root dot of a fully qualified host: `Host: tobi.ferrets.example.com.` gives `["ferrets", "tobi"]`, as without the dot. Express 5.3.0 counted the empty label after the dot as a part, so `example` became a subdomain. Only one dot is dropped, and `req.hostname` keeps it. Ported from upstream PR #7331 by lin-hongkuan.
* A view's extension matches a registered engine whatever its case (#4594, reported by issuefiler): `app.engine('Eta', fn)` now renders `search.eta`, where Express 5.3.0 missed the `.Eta` engine and called `require('eta')`. An engine registered in the exact case still wins, `app.engines` keeps its keys as registered, and file names keep their case, so `view engine` `Html` still looks for `.Html` files. Our own fix: upstream PR #7051 by Erdinç Cürebal lowercases the keys `app.engine` stores and the extension added to file names, which changes `app.engines` and which files a case-sensitive file system finds.
* **Security:** a router or middleware mounted at `//` (or `///`, or any other path made only of slashes) no longer matches every request. The router trimmed every trailing slash from a mount path, so `//` became `""`, which matches every path: `app.use('//', adminRouter)` answered `/` and `/secret` before the app's own routes and guards ran (#4557). A path made only of slashes now keeps its slashes, as in pillarjs/router#190 (ported, with credit): a `//` mount answers `//` and `//` followed by `/...` (its `/secret` route is at `///secret`), and never `/`. Routes too: `app.get('//', ...)` no longer answers `/`. Express 5.3.0 has the same bug.
* Mounting a router on itself at `/`, directly (`router.use(router)`) or through other routers mounted at `/`, now throws a `TypeError` when the mount is made. Before, the mount worked, and every request the router didn't answer recursed until the stack overflowed (a 500, #6809). A cycle through a mount at another path, such as `tree.use('/:node', tree)`, consumes part of the path on each pass, so it ends, and it still works.
* A `#` fragment in the request target no longer changes the routed path. Node passes a fragment through in `req.url`, and `parseurl` then fell back to the legacy `url.parse`, which reads `//user@host/` as a host: `//x@evil.example/admin#z` was routed as `/admin`, and `//?q#a@b` had no path at all (a 404, "Cannot GET null"). The outermost router now drops the fragment from `req.url` (and so from `req.originalUrl`) before it routes, so every request is routed, and `req.path` and `req.query` read, as if the fragment had not been sent. Found by the property tests; Express 5.3.0 has the same bug.
* A strict router (`express.Router({ strict: true })`, or an app with `strict routing`) mounted at a path now routes a request with nothing after the mount path to its `''` route: with `app.use('/dir', router)`, `router.get('', ...)` answers `GET /dir` and not `GET /dir/` (#3798). When a mount takes the whole path, the router puts a `/` in `req.url`, which is never empty, so the strict router saw `/` for both requests and its `''` route never matched. It now tries each route on `''` first for that `/`. `req.url` is still `/` there, a route for `/` still answers both `/dir` and `/dir/` (making it answer only `/dir/` is the planned opt-in for #2281), and middleware and routers that are not strict match as before. Express 5.3.0 and router 2.3.0 have the same bug.
* A `req.url` rewritten inside a mounted router or middleware keeps its slash (#4059). With `app.use('/app', router)`, when the router set `req.url = '/index.html'` for `GET /app` and passed the request on, the layers after it got `/appindex.html`; they now get `/app/index.html`. A rewrite that leaves the path at the mount's root (`/` or `/?x=1`) still comes back as `/app` or `/app?x=1`. From the re-sync of the vendored router to 2.3.0 (pillarjs/router#206 by Nazmul Hossain (bilashcse)).
* The 400 error for a route parameter that can't be decoded (`GET /%ZZ` on `/:id`) has `statusCode` 400 as well as `status`, so an error handler that reads only `err.statusCode` answers 400. From router 2.3.0 (pillarjs/router#171 by Alessandro Grosselle (ale-grosselle)).
* A request keeps its own route match when other code handles another request with the same router in the middle of matching it: an accessor for `req.method`, `req.route` or `req.params`, or a getter in the parent parameters of a `mergeParams` router. It could run with the other request's parameters, parameter callbacks and mount path, in Express 5.3.0 too. A custom RegExp path whose `exec` throws `true` is an error, where it counted as a match with the last request's parameters. Router 2.3.0 fixes these by no longer storing the match on the layer (pillarjs/router#216); here `layer.keys`, `layer.params` and `layer.path` stay, for code that reads them.
* With `diagnostics_channel` subscribers, the context's `route` of a route whose path is an array stays the pattern that matched after a `param()` callback rewrites `req.url`. It became `undefined` (the events are new in this release, above).
* A sub-app mounted with `router.use()`, or called as middleware from inside another app, now gives `req` and `res` their caller's prototypes back when it passes the request on, as `app.use()` already did (#7427). Before, the middleware after it saw the sub-app's `req.app` and settings, such as its `trust proxy` for `req.ip`. The restore moved from `app.use()`'s `mounted_app` wrapper into `app.handle`, which makes the swap, so every way of mounting gets it; the wrapper keeps its name. A caller that is not an Express app (a bare router on `http.createServer`) keeps the sub-app's prototypes, as in 5.3.0. A sub-app mounted with `router.use()` still gets no `mount` event, so it doesn't inherit the parent's settings. The same approach as PR #7428 by Lazizbek Ergashev (closed unmerged; upstream treats this as expected behaviour); PR #7434 by Santusht kotai restores for every caller, which would take Express's methods away from a bare router's later middleware, so it is not taken.
* **Security:** a RegExp path with the `g` or `y` flag now matches on every request. Before, the RegExp kept its `lastIndex` between requests, so it matched only every other one: an auth guard such as `app.use(/^\/admin/g, requireLogin)`, `app.all(...)`, `router.use(...)` or a RegExp route was skipped on the second request, the fourth, and so on. Express 5.3.0 has the same bug. Every match now starts at index 0, as on the first request, so each flag keeps its meaning (`y` still anchors at the start).
* CI on Node 22 installed packages younger than the 7-day window: npm 10 reads `.npmrc`'s `min-release-age` but doesn't apply it. The Node 22 jobs now use a pinned npm 11. The comparisons with Express 5.3.0 and upstream `router` also pin the baseline's dependencies (`overrides` in `package.json`, checked by a test), so they don't change when a new release leaves the window. The leftover upstream `npm-publish.yml`, which would have published a second time on every release, is removed.
* A `setHeaders` function given to `express.static` that throws, for example by setting a header value with a CR or LF in it through `res.setHeader`, no longer crashes the process. It runs as a `headers` listener inside `send`'s file-stat callback, and `express.static` used the npm `send`, which can't catch it there. `express.static` now uses our `send`, which already passes such a throw on (the `res.sendFile` and `res.download` fix, #39), so the error goes to `next(err)` and the app's error handler. Two new security tests fail with an uncaught error on the previous code.
* `app.listen(port, callback)` no longer leaves its startup `error` listener on the server. The callback still gets an error that stops the server from listening (`EADDRINUSE` and the like). Once the server is listening, the listener is removed, so a later `error` goes to the app's own listeners, or is thrown when there are none, as on a server made with `http.createServer()`. Express 5.3.0 kept a listener that did nothing after the first call, so the first later error (an `EADDRINUSE` from listening again, say) was silently dropped. A failed start also removes the `listening` listeners. Ported from upstream PR #7501 by gophersg, which leaves the callback's `listening` listener in place after a failed start.
* `res.sendFile`, `res.download` and `express.static` send files that stat as 0 bytes but have content, such as Linux `/proc` and `/sys` files (#4944). Express 5.3.0 sent them empty, with `Content-Length: 0`. `send` now reads the first byte of a regular file of size 0: when there is one, the file is streamed to EOF with no `Content-Length` (chunked) and ranges are ignored (a `Range` gets the whole file with 200); when there isn't, the file is sent as before (`Content-Length: 0`, 416 for a `Range`, and the same HEAD answer). Node's `fs.readFile()` treats size 0 as unknown in the same way. Our own fix: the open send PRs either read the whole file synchronously, add an opt-in flag, or drop `Content-Length: 0` for every empty file.

## 🚀 Improvements

* Publish as `@abedmurrar/express` (#177). Install it under the name `express`, so `require('express')` and middleware that loads Express keep working: `npm install express@npm:@abedmurrar/express`. `npm run release` no longer runs lint and the tests itself: the release workflow runs all of CI on the tag before it publishes.
* The types accept calls Express takes that `@types/express` rejects (#178): `new express.Router()`, `res.download(path, options, fn)` without a filename, `res.vary()` with an array and `res.location()` with a `URL`. Types written against `@types/express-serve-static-core` still fit ours both ways (the download options widen the filename parameter instead of adding an overload).
* Ban `var` (#111): Biome's `noVar` rule is an error, and all 5,627 `var` declarations in `src/`, the vendored packages, the tests, the examples, the scripts and the type declarations are `const`, or `let` where the variable is assigned again (Biome's own fix). Where a `var` was read after the block or loop that declared it, the `let` moved above that block (negotiator's `parseAccept*` counters, `collapseLeadingSlashes` in `send` and `serve-static`, and three test harnesses that read a `try` block's results after it). The change found two bugs in the repo itself. The `etag`/`wetag` property test in `test/property/etag.js` ran its second case with the last loop iteration's generator, because a `var` in the loop was read by a later `it` callback, so `etag` was never checked by it. And `examples/mvc` redeclared its `forEach` parameter `name`, which `const` turns into a SyntaxError. The vendored `etag` is the fork's new `1.x` (abedmurrar/etag#3). No behaviour change.
* Links in the types' doc comments (`@see` and `@link` for `app.use`, `app.query`, `res.cookie` and `res.sendStatus`) and in the `view-constructor` and `web-service` examples point at the fork and its docs site instead of expressjs.com and expressjs/express. `npm run check:urls`, run in CI, keeps upstream links out of code, apart from citations of upstream issues, pull requests and commits (#109).
* Check the package as published, on every Node.js version and system CI runs (#100; `npm run test:package`, in the test matrix: Node 22, 24 and 26 on Linux and Windows). It packs the package, installs the tarball in an empty project and checks the file list, that the packages `lib/` requires and `dependencies` are the same, `require` and `import` with every `lib/` file, a small app in each, and the types. The test suite runs on the repository, where a file missing from `files` or a missing dependency doesn't show.
* Fix security bugs and outdated dependencies in the examples (#97): `Array.prototype` could be changed through `/user/__proto__` in route-separation (PR #7496 by FailSafe) and mvc, and five other examples looked users up the same way; online listed the User-Agent unescaped (PR #7495 by FailSafe), vhost the path and view-constructor the locals; the template expression of markdown and view-constructor was quadratic (PR #6689 by Eric Cornelissen). online works with the current `redis` and without the `online` package (PR #6153 by Lee Li, PR #6286 by Viny Brun Kriesang, reworked), session/redis with `connect-redis` 10 (PR #7059 by digital-wizard48, reworked), and no example starts a server when it is loaded with `import` (PR #7092 by Sehrish Anam). devDependencies: `connect-redis` `^10.0.0` and `redis` `^6.3.1`; nothing in the package changes.
* Fix errors in JSDoc comments and docs (#96): the types `req.query` (#7525), `req.host`, `req.hostname`, `req.ip`, `req.get`, `req.range` and `res.get` return, the `req.accepts*` and `req.is` descriptions and examples, the removed `res.send(status, body)` in `res.sendFile`'s example (#7588), and its `dotfiles` default. From PR #7526 by NUAAwqy, PR #7534 by Johnny J. Huirilef Millán, PR #6133 by Ayoub Mabrouk and PR #7452 by krzysdz (with PR #7470 by geonseok, hxperl). Comments only: the compiled code is the same.
* Docs (#95): new pages on Express 5 path syntax (#6711, #6724), testing without a port with `light-my-request`, and cookies, `SameSite` and secure cookies behind proxies, and a graceful shutdown recipe in place of a bare `server.close()`, which can cut off a response that is still being written. Three new examples (`testing-without-a-port`, `graceful-shutdown`, `cookies-behind-proxy`) and the path-syntax page's paths and messages are tested. The API pages now list the per-call `etag` option of `res.sendFile` and `res.download`, `expires: 0` and binary `res.send` bodies. `light-my-request` 6.8.1 is a new devDependency; nothing in the package changes.
* Docs ([#183](https://github.com/abedmurrar/express/pull/183)): two new pages in the Fork tab. "New APIs" (`docs/fork/new-apis.md`) has a short section, with an example, for each API the fork adds: `app.error()` and `router.error()`, `app.listRoutes()` and `router.listRoutes()`, `req.originalRoute`, `req.signal`, the `view engines` setting, `strictMount` and the `strict mount routing` setting, error codes and the diagnostics channels. `test/docs-new-apis.ts` runs every example. "Use the fork with TypeScript" (`docs/fork/typescript.md`) shows how to type params, bodies, queries and `res.locals`, route parameters from the path, `declare global` additions such as `req.user`, error handlers, `mergeParams` routers and the fork's own typed APIs, and how to run `.ts` files with Node.js's type stripping (by default from Node.js 22.18.0, and on 24 and 26; with `--experimental-strip-types` on 22.6.0 to 22.17). `test/types/docs-typescript.ts` compiles every example, under the strict and the loose type-test configs. Nothing in the package changes.
* Type tests for the whole public API (`test/types/request.ts`, `response.ts`, `application.ts`, `options.ts`, `paths.ts` and `names.ts`), with exact types and expected errors, on TypeScript 5.2, 5.9 and 7. `npm run test:types:coverage`, in the `Public types` CI job, asks the TypeScript 5.9 compiler what each name and call in the tests resolves to, and fails when a public export, member, option or overload has no test. 5 overloads that no call can pick are listed.
* Measure coverage with `@vitest/coverage-v8` instead of c8 (#105), at 100% as before. It counts each side of `&&`, `||`, `??` and `?:` and a missing `else` as a branch: 2,512 branches. Its stock reader takes the counts from the wrong offsets, because the tests load `lib/` natively and it looks the offsets up in Vite's copy of the file, so `test/support/coverage-provider.mjs` makes it read the files on disk. New tests (`test/strict-branches.js`, on this fork and on Express 5.3.0) cover the branches that were never taken: a `req.body` set before a body parser, a decompression stream that fails late, a zstd body on a Node.js without zstd, a RegExp group that took no part in the match, an error other than a `URIError` while decoding a param, and the tracing of an error handler called without an error.
* Add 470 ETag scenarios to the differential harness (`test/differential/scenarios.js`, #90): 205, 404 and 500 responses and `Cache-Control: no-store` through every way to answer (`res.send`, `res.json`, `res.jsonp`, `res.format`, `res.end`, `res.write`, `res.sendFile`), and each call to a custom `etag` function, with its arguments, per response type and status, on GET, HEAD, POST and conditional requests. They match Express 5.3.0 with no differences. Until now no scenario, hand-written or generated, failed when the ETag was left out for `no-store` or the function was called twice.
* Run the type tests on TypeScript 5.2 and 5.9 as well as 7 (`npm run test:types:ts5`, in the `Public types` CI job). 5.2 is the oldest version that `@types/node` 22, which the declarations need, supports, and it reads `@types/node` through the `typesVersions` copy that every version up to 5.6 gets; 5.9 is the last 5.x. The compilers have an install of their own in `test/types/ts5`, so the root `tsc` stays 7. A third config, `tsconfig.node10.json`, compiles the loose tests as CommonJS with `node10` resolution, which many TypeScript 5 apps use and TypeScript 7 no longer has. No declaration needed a change.
* Add a robustness suite (`test/robustness/`) and a memory-leak check (`scripts/heap-check.js`). The suite drives a real server over raw sockets: clients that leave in the middle of a body, in the middle of a response or before the handler runs, slow senders and slow readers, pipelining, keep-alive reuse, bodies at and over the parser limits, ranges of a large file and 500 requests at once. The memory check sends batches of requests for each benchmark scenario and fails if the heap grows from one batch to the next. It found one bug, now fixed: `req.signal` stayed unaborted when the response was ended on the closed connection before Node emitted its `close`, which happens when a client leaves in the middle of a body and a later route doesn't match.
* Re-sync the vendored router from 2.2.0 to 2.3.0. Besides the fixes above, a route parameter without a `%` is used as it is instead of being decoded (pillarjs/router#188 by Nigro Simone (nigrosimone)). The request tracing was already in, and what is not taken, with the reason, is in VENDORED.md. `router.listRoutes()` (pillarjs/router#174) is not in yet.
* Vendor `etag` into `src/etag` (strict TypeScript, compiled to `lib/etag`) from our fork, https://github.com/abedmurrar/etag (its `1.x` line: etag 1.8.1 ported to TypeScript, abedmurrar/etag#1 and #2) (#108), with its licence and tests, for `send`'s file ETags (`res.sendFile`, `res.download` and `express.static`). The tags are the same as etag 1.8.1's for every input (a property test compares them with the npm package). `res.send` keeps its own copy of the body tag, which costs fewer instructions per request than calling the shared one. `etag` is no longer a production dependency (36 lines of `npm ls --omit=dev --all --parseable`, down from 37), and `@types/etag` is no longer a dev dependency. Upstream's etag 2.0.0 is ESM-only and changes every tag, so it is not used.
* Vendor `fresh` into `src/fresh` (strict TypeScript, compiled to `lib/fresh`) from our fork, https://github.com/abedmurrar/fresh (its `2.x` line: fresh 2.0.0 ported to TypeScript, abedmurrar/fresh#1), for `req.fresh` and `send`'s conditional GETs (#116). Every input gives 2.0.0's result, checked by a property test against the npm package, and `fresh` is no longer a production dependency (production packages 36 to 35). The fork drops one `If-Modified-Since` test that can't be false.
* Vendor `content-type` into `src/content-type` (strict TypeScript, compiled to `lib/content-type`) from our fork, https://github.com/abedmurrar/content-type (its `2.x` line: content-type 2.1.0 ported to TypeScript, abedmurrar/content-type#1 and #2), for `res.set`/`res.send`'s charset, body-parser's charset and negotiator's `Accept` parsing (#118). Every input Express passes gives 2.1.0's result, checked by a property test against the npm package. `parse` throws a `TypeError` for a `start` that isn't a whole number from 0, where 2.1.0 never returned on `-Infinity`; Express never passes one. `content-type` is no longer a direct dependency (the npm `type-is` still installs it).
* Vendor `on-finished` into `src/on-finished` (strict TypeScript, compiled to `lib/on-finished`) from our fork, https://github.com/abedmurrar/on-finished (its `2.x` line: on-finished 2.4.2 ported to TypeScript, with `ee-first` ported in, abedmurrar/on-finished#1), for `res.sendFile`, `send` and body-parser (#120). It behaves as 2.4.2 for every message, listener and event order, checked by a differential test against the npm package, and is 277 instructions a call cheaper (`onFinished` on a real response). `on-finished` is no longer a direct dependency (`finalhandler` still installs it). The Vitest setup gives `beforeEach` and `afterEach` mocha's `this.currentTest`, which the copied tests use.
* Vendor `type-is` into `src/type-is` (strict TypeScript, compiled to `lib/type-is`) from our fork, https://github.com/abedmurrar/type-is (its `2.x` line: type-is 2.1.0 ported to TypeScript, abedmurrar/type-is#1), for `req.is` and body-parser's `type` option and `hasBody` (#121). It parses with our vendored `content-type`. Every input gives 2.1.0's result, checked by a property test against the npm package that also compares every property it reads. `type-is` and `content-type` are no longer installed, and `media-typer` becomes a direct dependency: a production install has 33 packages instead of 35.
* Vendor `raw-body` into `src/raw-body` (strict TypeScript, compiled to `lib/raw-body`) from our fork, https://github.com/abedmurrar/raw-body (its `3.x` line: raw-body 3.0.2 ported to TypeScript, with `unpipe` ported in, abedmurrar/raw-body#1), for body-parser (#122). Every stream gives 3.0.2's results and events, checked by a differential test against the npm package. It keeps the npm `http-errors`, so body-parser's errors are still instances of an app's own `require('http-errors')` classes. `raw-body` and `unpipe` are no longer installed: a production install has 31 packages instead of 33.
* Vendor `parseurl` and `encodeurl` into `src/parseurl` and `src/encodeurl` (strict TypeScript, compiled to `lib/parseurl` and `lib/encodeurl`) from our forks, https://github.com/abedmurrar/parseurl (its `1.x` line: parseurl 1.3.3 ported to TypeScript, abedmurrar/parseurl#1) and https://github.com/abedmurrar/encodeurl (its `2.x` line: encodeurl 2.0.3 ported to TypeScript, abedmurrar/encodeurl#1) (#123). `parseurl` is used by `req.path`, `req.query`, the router and `express.static`; `encodeurl` by `res.location`, `res.redirect`, `send` and `express.static`. Both give the npm packages' results for every input, checked by differential tests, and `parseurl` caches on the request as 1.3.3 does. They are no longer direct dependencies; the npm `finalhandler` still installs both, so a production install still has 31 packages.
* Vendor `escape-html` and `vary` into `src/escape-html` and `src/vary` (strict TypeScript, compiled to `lib/escape-html` and `lib/vary`) from our forks, https://github.com/abedmurrar/escape-html (its `1.x` line: escape-html 1.0.3 ported to TypeScript, abedmurrar/escape-html#1) and https://github.com/abedmurrar/vary (its `1.x` line: vary 1.1.2 ported to TypeScript, abedmurrar/vary#1) (#124). `escape-html` is used by `res.redirect`, `send` and `express.static`; `vary` by `res.vary` and `res.format`. Both give the npm packages' results for every input, checked by differential tests. They are no longer direct dependencies; the npm `finalhandler` still installs `escape-html`, and nothing else installs `vary`, so a production install has 30 packages instead of 31.
* Vendor `finalhandler` into `src/finalhandler` (strict TypeScript, compiled to `lib/finalhandler`) from our fork, https://github.com/abedmurrar/finalhandler (its `2.x` line: finalhandler 2.1.1 ported to TypeScript, abedmurrar/finalhandler#1) (#127), for the 404 and error pages `app.handle` sends when no callback is given. It loads our `parseurl`, `encodeurl`, `escape-html` and `on-finished`. It gives 2.1.1's responses, response calls and `onerror` calls for every request, checked by a differential test on a real server. The npm `finalhandler`, `parseurl`, `encodeurl`, `escape-html`, `on-finished` and `ee-first` are no longer installed: a production install has 23 packages instead of 29 (`npm ls --omit=dev --all --parseable` prints 24 lines instead of 30, the first being Express; the 30 above counted that line).
* Vendor `range-parser` into `src/range-parser` (strict TypeScript, compiled to `lib/range-parser`) from our fork, https://github.com/abedmurrar/range-parser (its `1.x` line: the range-parser 1.3.0 on npm ported to TypeScript, abedmurrar/range-parser#1) (#128), for `req.range()` and `send`'s Range requests. It gives npm 1.3.0's results for every input, checked by a differential test. npm's 1.3.0 was built from an earlier commit than upstream's `v1.3.0` tag, which has two later behaviour changes; the fork follows npm's. It is no longer a direct dependency, and nothing else installs it, so a production install has 22 packages instead of 23.
* Vendor `content-disposition` into `src/content-disposition` (compiled to `lib/content-disposition`) from our fork, https://github.com/abedmurrar/content-disposition (its `2.x` line: the content-disposition 2.0.1 on npm, already TypeScript upstream, under our strict compiler settings, abedmurrar/content-disposition#1) (#129), for `res.attachment()` and `res.download()`. It gives npm 2.0.1's results and errors for every input, checked by a differential test. It is no longer a direct dependency, and nothing else installs it, so a production install has 21 packages instead of 22.
* Vendor `cookie` into `src/cookie` (strict TypeScript, compiled to `lib/cookie`) from our fork, https://github.com/abedmurrar/cookie (its `0.x` line: the cookie 0.7.2 on npm ported to TypeScript, abedmurrar/cookie#1) (#130), for `res.cookie()`. It gives npm 0.7.2's results, errors and option reads for every input, checked by a differential test. It is no longer a direct dependency, and nothing else installs it, so a production install has 20 packages instead of 21. `@types/cookie` is no longer needed: the types come from our copy.
* Vendor `cookie-signature` into `src/cookie-signature` (strict TypeScript, compiled to `lib/cookie-signature`) from our fork, https://github.com/abedmurrar/cookie-signature (its `1.x` line: the cookie-signature 1.2.2 on npm ported to TypeScript, abedmurrar/cookie-signature#1) (#131), for `res.cookie()`'s signed cookies. It gives npm 1.2.2's results and errors for every input, checked by a differential test. It is no longer a direct dependency, and nothing else installs it, so a production install has 19 packages instead of 20. `@types/cookie-signature` is no longer needed: the types come from our copy.
* Vendor `bytes` into `src/bytes` (strict TypeScript, compiled to `lib/bytes`) from our fork, https://github.com/abedmurrar/bytes (its `3.x` line: the bytes 3.1.2 on npm ported to TypeScript, abedmurrar/bytes#1) (#132), for the `limit` option of `express.json()`, `express.raw()`, `express.text()` and `express.urlencoded()`. It gives npm 3.1.2's results, errors and option reads for every input, checked by a differential test. It is no longer a direct dependency, and nothing else installs it, so a production install has 18 packages instead of 19. `@types/bytes` is no longer needed: the types come from our copy.
* Vendor `proxy-addr`, `forwarded` and `ipaddr.js` into `src/proxy-addr`, `src/forwarded` and `src/ipaddr` (strict TypeScript, compiled to `lib/`) from our forks, https://github.com/abedmurrar/proxy-addr, https://github.com/abedmurrar/forwarded and https://github.com/abedmurrar/ipaddr.js (#133), for `req.ip`, `req.ips` and the `trust proxy` setting. They give npm proxy-addr 2.0.8's, forwarded 0.2.0's and ipaddr.js 1.9.1's results, errors and reads for every input, checked by differential tests. None of the three is installed in production now, so a production install has 15 packages instead of 18. `@types/proxy-addr` is no longer needed: the types come from our copy.
* Vendor `mime-types` into `src/mime-types` (strict TypeScript, compiled to `lib/mime-types`) from our fork, https://github.com/abedmurrar/mime-types (#134), for `res.type()`, `res.format()`, `req.is()`, `req.accepts()`, `res.sendFile()` and `express.static`. It gives npm mime-types 3.0.2's results and maps for every input, checked by a differential test, and reads the npm `mime-db`, now a direct dependency. A production install has 14 packages instead of 15. `@types/mime-types` is no longer needed: the types come from our copy.
* Decode request bodies with Node.js's `TextDecoder` in place of `iconv-lite` (#135), through `src/charset.ts`, for `express.json()`, `express.text()`, `express.urlencoded()` and our `raw-body`. UTF-8 decodes the same on every input. Charsets `TextDecoder` hasn't got (`utf-32`, `utf-7`, DOS code pages) now get a 415, `iso-8859-1`, `latin1` and `us-ascii` are read as windows-1252 (as browsers do), some characters of `big5`, `euc-kr`, `shift_jis`, `gbk`, `koi8-u` and `macintosh` map differently, and malformed bytes are replaced differently: see docs/fork/differences.md. A `utf-16` body with a big-endian byte-order mark is still read big-endian. `iconv-lite` and `safer-buffer` leave a production install, which has 12 packages instead of 14.
* Vendor `media-typer` into `src/media-typer` ([#136](https://github.com/abedmurrar/express/pull/136)) from our fork, abedmurrar/media-typer (strict TypeScript, with media-typer 1.1.1's results, errors and reads), for our `type-is`. It leaves a production install, which has 11 packages instead of 12.
* Vendor `path-to-regexp` into `src/path-to-regexp` ([#137](https://github.com/abedmurrar/express/pull/137)) from our fork, abedmurrar/path-to-regexp (8.4.2's TypeScript under strict settings, with 8.4.2's results, errors and option reads), for our `router`. It leaves a production install, which has 10 packages instead of 11.
* Vendor `negotiator` 1.1.0 into `src/negotiator` and `accepts` 2.0.0 into `src/accepts` (strict TypeScript, compiled to `lib/negotiator` and `lib/accepts`), with their licences and test suites, so `req.accepts`, `req.acceptsCharsets`, `req.acceptsEncodings`, `req.acceptsLanguages` and `res.format` use our negotiator. Neither is a production dependency any more (a production install has 36 packages instead of 38), and `content-type` goes to `^2.1.0`, which negotiator 1.1.0 needs (2.1.0 was already installed). Answers are unchanged: negotiator's 253 tests and accepts' 32 pass against both copies, and the differential harness's 237 `req.accepts*` and `res.format` scenarios match Express 5.3.0. See `VENDORED.md`.
* Check the public types against the implementation (`npm run test:types:drift`, in the `Public types` CI job). `scripts/check-types-drift.js` writes down the members the built `lib/` has (the exports, the request, response, application, router, route and layer objects, after real requests) and the options it reads (through a `Proxy` given to the body parsers, `express.static`, `res.sendFile`, `res.download` and `express.Router`), and `tsc` compares them, the interfaces in `src/` and those in `typings/` (`test/types-drift/`): each member must exist in all three, with compatible parameters, results and types, and options must match both ways. Differences that are there on purpose are listed in `drift.ts`, each with its reason; one that isn't listed, or is listed and gone, fails.
* Raise the dependency ranges to the releases a fresh install already gets (#91): `cookie-signature` `^1.2.2`, `finalhandler` `^2.1.1`, `http-errors` `^2.0.1`, `mime-types` `^3.0.2`, `on-finished` `^2.4.2` and `statuses` `^2.0.2`. The installed packages don't change. An app whose lock file held an older one gets these: the only different result found is that `mime-types` before 3.0.2 gave `application/mp4` instead of `video/mp4` for `.mp4` and `.mpg4`.
* Raise the `range-parser` range to `^1.3.0` (#110), the release a fresh install already gets and Express 5.3.0's baseline pins. The installed package doesn't change. An app whose lock file held 1.2.1 gets stricter `Range` parsing: `req.range()`, `res.sendFile` and `express.static` treat a range whose positions aren't all digits (`bytes=1a-2`, `bytes=0x10-20`, `bytes=1e2-300`) or that has no dash (`bytes=0-1,5`) as malformed (`req.range()` returns -2, and files are sent whole), where 1.2.1's `parseInt` read them as other ranges. Valid ranges give the same result. New tests in `test/req.range.js` fail on 1.2.1.
* `test/robustness/memory.js` checks that it catches a planted leak at CI's batch size, 2,000 requests (#115), where keeping each request grows the heap by 7 MB or more a batch (25 times the limit). At 300 requests the margin was 4 times (1.1 MB), and on a loaded machine the first scenario's first batch, which frees about 150 KB left from startup, once came under the limit and passed as clean. Both of its assertions now show the heap growth of each batch when they fail.
* Test that `express.json()` and `express.urlencoded()` accept a charset in upper case (`charset=UTF-8`) (#112). body-parser lower-cases the `Content-Type` charset before checking it, and no test sent one in upper case, so a change that dropped the lower-casing (each parser would answer 415) passed the whole suite. Found by a planted break while vendoring `content-type`.
* Test two clean-ups that no test covered (#114): `send` (and so `res.sendFile` and `express.static`) destroys its file stream when the client goes away mid-file, so the file isn't left open; and when a body is rejected before it is read (a `Content-Length` over the `limit`), body-parser reads off the rest of the request before passing the 413 on. Removing either clean-up passed the whole suite. Found by planted breaks while vendoring `on-finished`.
* Update the vendored `etag` to our fork's `1.x` at `741e422f` (abedmurrar/etag#4, #113): `export =` in place of `module.exports =`, with its types in a namespace merged with the function, so `lib/etag` has no `__esModule` marker and `import` lists the names etag 1.8.1 has. The tags are unchanged. `tsconfig.build.json` no longer sets `erasableSyntaxOnly`, which rejects `export =`.
* Vendor `body-parser` 2.4.0 into `src/body-parser` (#58) (strict TypeScript, compiled to `lib/body-parser`), with its licence and test suite, so `express.urlencoded({ extended: true })` uses our `qs`. The npm `qs` and everything it brought are no longer installed: a production install has 38 packages instead of 58 (`body-parser`, `qs`, `side-channel`, `side-channel-list`, `side-channel-map`, `side-channel-weakmap`, `call-bound`, `call-bind-apply-helpers`, `get-intrinsic`, `es-define-property`, `es-errors`, `es-object-atoms`, `function-bind`, `get-proto`, `dunder-proto`, `gopd`, `has-symbols`, `hasown`, `math-intrinsics` and `object-inspect` are gone). body-parser's other dependencies stay npm packages; `bytes`, `raw-body` and `iconv-lite` are now Express dependencies. `express.json`, `express.raw`, `express.text` and `express.urlencoded` keep their names, lengths and own properties, and every option, default, error message, `status` and `type` is upstream's. Responses are unchanged: body-parser's 277 tests pass against both copies, and 57 new differential scenarios (JSON, simple and extended urlencoded, text and raw bodies; size and parameter limits, depth, bad and unusual charsets, `verify`, `reviver`, `strict`, `type`, and gzip, deflate, brotli and zstd bodies, with `inflate: false` and unknown or corrupt encodings) give byte-identical responses on Express 5.3.0 and the fork. `body-parser` is now a dev dependency (for the ecosystem check), and `@types/body-parser` is removed. See `VENDORED.md`.
* Vendor `qs` 6.17.1 into `src/qs` (strict TypeScript, compiled to `lib/qs`), with its BSD-3-Clause licence and test suite, so the extended query parser (`app.set('query parser', 'extended')`) has no dependencies. qs's own dependencies are replaced with built-ins: `side-channel` (and its chain: `side-channel-list`, `side-channel-map`, `side-channel-weakmap`, `call-bound`, `get-intrinsic` and the rest) by `WeakMap`, and by `Map` for `stringify`'s cycle detection, whose keys can be primitives when a `filter` turns one into an object; `es-define-property` by `Object.defineProperty`. Parsing and stringifying are unchanged: qs's 1,699 test assertions pass against both copies (run under Vitest with a small tape adapter), a new property test compares `parse` and `stringify` with npm qs 6.17.1 over random query strings, objects, the options Express and body-parser use, shared references and cycles, and 10 new differential scenarios for the extended query parser give byte-identical responses on Express 5.3.0 and the fork. `qs` is now a dev dependency, and `@types/qs` is removed. The packages under qs stayed installed until body-parser was vendored too (above), because the npm `body-parser` used the npm `qs` for `express.urlencoded({ extended: true })`. See `VENDORED.md`.
* Vendor `serve-static` 2.2.1 into `src/serve-static` (strict TypeScript, compiled to `lib/serve-static`), with its licence and test suite, so `express.static` uses our `send`. Its source is our fork, https://github.com/abedmurrar/serve-static, at upstream's `v2.2.1` commit. `express.static` keeps its name (`serveStatic`), length and own properties, and the middleware it returns keeps its name. Apart from the crash fix, responses are unchanged: serve-static's 92 tests pass against both copies, and 21 new differential scenarios (options such as `fallthrough`, `redirect`, `index`, `extensions`, `maxAge`, `immutable`, `dotfiles`, `acceptRanges` and `setHeaders`, plus HEAD, POST, ranges, traversal and mounted paths) give byte-identical responses on Express 5.3.0 and the fork. The `serve-static` and `@types/serve-static` packages are no longer dependencies. See `VENDORED.md`.
* Add a speed check to every pull request that changes Express's code (`benchmarks/count/`, the `instruction count` CI workflow). It counts the CPU instructions Express runs per request in the 7 benchmark scenarios, for the branch and for the commit it branched from, and flags any scenario that needs more than 1% more. It fails the pull request when a scenario is still over 1% after two recounts (#126); it was report-only before. Counting instructions instead of timing requests gives the same answer on a busy CI machine. It runs Express in-process with no network, under valgrind and with Node flags that make garbage collection and compiling repeat exactly. The method and the CI setup come from the objection.js fork.
* Add type tests (`npm run test:types`, run by the new `Public types` CI job). `tsc` compiles `test/types/` under a strict config (every strict option plus `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`, Node's module resolution through `exports`, and the declarations themselves checked) and a loose one (strict off, bundler resolution). They cover the public API, middleware, route handlers with typed params, body, query and locals, route parameters inferred from paths, the global `Express` namespace, the ES module and `import = require` forms, mixing with `@types/express-serve-static-core`, and calls that must fail (`@ts-expect-error`). The `compat/` snippets (a passport-style `req.user`, a multer-style `req.file`, `express-serve-static-core` imports and a small app) are also compiled against `@types/express`, which shows they are code written for it. `npm run attw` checks the packed package with Are the Types Wrong 0.18.5 (no problems for node10, node16 from CommonJS and from ESM, and bundler), and `scripts/check-type-size.js` keeps the published declarations under a 75,000-byte budget (62,551 bytes today).
* Add an ES module entry, `index.mjs`: a thin wrapper over the CommonJS build (the objection fork's pattern), so `import` and `require` give the same objects and an app has only one copy of Express. It has the named exports Node gives Express 5.3.0 (`application`, `request`, `response`, `Route`, `Router`, `json`, `raw`, `static`, `text`, `urlencoded`, and `module.exports` as on Node 24), typed by `typings/index.d.mts`. `package.json` gains `main` and an `exports` map with `import` and `require` conditions, each with its own types, plus `./lib/*` (so deep requires such as `require('express/lib/express')` keep working) and `./package.json`; other paths inside the package can no longer be required. A new export-shape test checks `require('express')` against Express 5.3.0 (the own property names, types, function names and lengths, and the prototypes' keys) and that `import` gives every named export, each the CommonJS value. The release workflow checks that the package holds `index.mjs` and the declarations.
* Ship TypeScript types, so `@types/express` is no longer needed and code written for it compiles unchanged. They are hand-written in `typings/`, ported from `@types/express` 5.0.6 and `@types/express-serve-static-core` 5.1.3 (DefinitelyTyped, MIT) by Boris Yankov, Puneet Arora, Dylan Frankland, Sebastian Beltran, Satana Charuwichitratana, Jose Luis Leon, David Stephens, Shin Ando and the other DefinitelyTyped contributors, and `package.json` `types` points at them. Changes from the originals, each listed at the top of its file: no type dependencies besides `@types/node` (the few body-parser, serve-static, send, qs and range-parser types they used are declared in place, and describe body-parser 2 and the vendored send, so the `defaultCharset`, `charsetSentinel`, `interpretNumericEntities` and `depth` parser options are typed); `express.Route` is declared; the names apps import from `express-serve-static-core` (`ParamsDictionary`, `Query`, `RouteParameters` and the rest) are also exported by `express`; `CookieOptions.priority` accepts `undefined`; and `app._router`, `app.resource`, `app.map`, `app.routes` and `layer.regexp`, which Express 5 doesn't have, are marked `@deprecated` but keep their types, so code that mentions them still compiles. Three real projects written against `@types/express` (express-openapi-validator on TypeScript 5.8, express-rate-limit on 5.9 and http-proxy-middleware on 6.0) give the same compiler output against these types as against `@types/express` 5.0.6 with `@types/express-serve-static-core` 5.1.3. The express-openapi-validator suite in `npm run test:ecosystem-suites` now runs ts-node without type-checking: that suite compares runtime behaviour, and its sources don't compile against `@types/express-serve-static-core` 5.1 (its lock file has 5.0), so not against these types either.
* `res.send`'s ETags are computed with Node's one-shot `crypto.hash()` instead of the `etag` package's `createHash().update().digest()` chain, and UTF-8 string bodies are hashed without first being copied into a Buffer. The tags are identical (a new property test compares them with `etag` 1.8.1 for every encoding).
* Convert the vendored `send` (`src/send/index`) to strict TypeScript, with no behaviour change. With it, every file in `src/` is TypeScript. `send` is still the exported function, `SendStream` still inherits from `Stream` through `util.inherits`, and its prototype has the same methods, function names and lengths. Only types were added, so a re-sync with upstream send still diffs cleanly; VENDORED.md lists the lines that read differently. It now exports `SendOptions` (send's own options plus the `fs.createReadStream()` ones it passes on), `SendStream` and `SendFunction`, which `src/response` now uses in place of its local placeholder types. Types for `ms` come from `@types/ms`.
* Convert `src/application` and `src/express` to strict TypeScript, the last of the six files, with no behaviour change. `application` still exports the app prototype object and `express` still exports `createApplication`, with the same properties in the same order and the same function names and lengths. A new `Application` interface types the app, including the overloaded `app.set` and `app.get` (one argument reads a setting), `app.use`, `app.render` and `app.listen`. The small local request, response and app interfaces from earlier conversions are replaced by the shared `Request`, `ExpressResponse` and `Application` types, and the router's request and response types now point at them. Types for `finalhandler`, `body-parser` and `serve-static` come from their `@types` packages. `index.js` stays JavaScript.
* Requests on a server made by `app.listen()` no longer swap the prototypes of `req` and `res`. The server makes them with `app.request` and `app.response` as their prototypes from the start, and `app.handle()` only swaps when the prototype isn't already the app's (upstream PR #7555 by Nigro Simone, ported by hand). Everything else swaps exactly as before: mounted sub-apps, servers you create yourself (`http.createServer(app)`, `https`, http2 compatibility, supertest), `app.request` or `app.response` replaced after `listen()`, and chains that no longer inherit from `http.IncomingMessage` or `http.ServerResponse`. That last case is checked for each object as it's made, where upstream checks nothing, so an `app.request` that doesn't inherit from `http.IncomingMessage` when `listen()` runs, and is set up only afterwards, keeps working instead of crashing every request. Code that runs before the app on that server (an `upgrade`, `connect` or `checkContinue` listener) now gets `req` and `res` that already have the app's prototypes, as with upstream. The differential harness now runs its scenarios on `app.listen()` as well as on `http.createServer(app)`.
* Convert `src/view` and `src/request` to strict TypeScript. `view` still exports the `View` constructor itself, with the same prototype methods, and `request` still exports the request prototype object, with the same methods and getters in the same order. They now also declare the types later files build on: `View`, `ViewOptions` and `Engine`, and a `Request` interface for the Express request (Node's `IncomingMessage` plus `app`, `res`, `next`, `baseUrl`, `originalUrl`, `params`, `query`, `route` and the request helpers). Types for `debug`, `accepts`, `type-is`, `fresh`, `range-parser` and `parseurl` come from their `@types` packages.
* Convert `src/response` to strict TypeScript. `res` is still the same object built on Node's `ServerResponse`, with the same properties in the same order, and each method's loose arguments are narrowed exactly as before. An exported `ExpressResponse` interface types it, with small local request and app interfaces until `src/request` and `src/application` are converted. Adds the `@types` packages for its dependencies.
* Convert the vendored router (`src/router/lib/layer`, `src/router/lib/route`, `src/router/index`) to strict TypeScript, with no behaviour change. `Router`, `Route` and `Layer` stay constructor functions (`Router` and `Layer` still work without `new`), with the same prototype methods, function names and lengths, and `require('./router').Route` is still there. Only types were added, so a re-sync with upstream router still diffs cleanly; VENDORED.md lists the few lines that read differently. The router now declares the types later files build on: `RouterRequest` and `RouterResponse` (what the router reads and sets on `req` and `res`), `NextFunction`, `RequestHandler`, `ErrorRequestHandler`, `ParamCallback`, `PathParams`, the `Layer`, `Route` and `Router` interfaces, and `HttpMethods`, which types the per-method functions without an index signature. Types for `debug`, `depd` and `parseurl` come from their `@types` packages.
* Convert `src/utils` to strict TypeScript (the first converted file). Dependencies stay plain `require` calls typed with `typeof import(...)`, so the compiled code calls them directly, with no interop helpers. The module exports the same names. Biome now also checks `.ts` files.
* Set up the TypeScript build. The sources move from `lib/` to `src/` (history follows them), and TypeScript 7.0.2 compiles them into `lib/` with strict options (`npm run build`). `lib/` is built, not committed. Tests, the differential and middleware checks and the benchmarks run against the built `lib/`, which is what's published; coverage stays at 100% and is mapped back to `src/`. CI type-checks. The files are still JavaScript (`allowJs`); they convert to TypeScript one per PR. The published file list is unchanged.
* Run the tests with Vitest instead of mocha (`npm test` is `vitest run`). `test/support/vitest-setup.js` gives the suite mocha's API (done callbacks, `before`/`after`, mocha's shared `this` per describe block, `this.timeout` and `this.skip`, and a per-file global leak check in place of `--check-leaks`), so no test body changed. Both runners list the same 6,767 test titles with the same results. Coverage stays at 100% with c8. 28 fewer packages.
* `this.timeout(ms)` now works under Vitest. The mocha shim ignored it, so every test ran with Vitest's 10-second default, and the negotiator property test (it asks for 120 seconds) timed out whenever the machine was busy. A describe block's call now sets the timeout of the tests and hooks registered after it, in that block and the blocks inside it, and never lowers `vitest.config.js`'s timeouts. A call inside a running test can't raise the timer Vitest already started, so one that asks for more than the configured timeout throws; the one test that did this passes its 60 seconds to `it()` instead. 8 new tests read each test's timeout from Vitest; the old shim fails 4 of them.
* Add a docs website (`docs/`, built with VitePress) for https://abedmurrar.github.io/express/. It has the English Express 5.x docs from expressjs.com (getting started, the guide, the 5.x API reference, the security and performance best practices and the migration guide), used under CC BY 4.0 with credit to the Express contributors, plus a Fork tab: the differences from Express 5.3.0, the compatibility promise and how it's checked, benchmarks, a roadmap summary and install steps. Every page says it's an unofficial fork and links to expressjs.com. The `docs` workflow builds it on PRs and deploys it to GitHub Pages on pushes to `master`. Its dependencies live in `docs/package.json`, so the library's install doesn't grow.
* Add property-based tests (`test/property/`, using fast-check) for query parsing, route matching, content negotiation, cookies, ranges, ETags and freshness, plus a differential fuzzer that builds random apps and requests (route tables, query strings, Host and `X-Forwarded-*` headers, `trust proxy` settings) and requires the same answers as Express 5.3.0. They run with a fixed seed; `PROPERTY_RUNS`, `FUZZ_RUNS`, `PROPERTY_SEED` and `FUZZ_SEED` change that. They found one bug that 5.3.0 shares: a `#` fragment in the request target can change which route answers. It is a skipped regression test until it is fixed.
* Add a release flow, adapted from the objection fork. `npm run release -- <patch|minor|...> [--dry-run]` checks lint and tests, bumps the version, turns "Unreleased (fork)" in History.md into a dated section, commits and tags. A `v*` tag runs CI and then publishes with npm provenance through trusted publishing. Publishing stays blocked until the package is renamed; see RELEASING.md.
* Add a security test suite (`test/security/`). It checks that an auth guard always runs before the route it protects, however the path is spelled (case, slashes, percent-encoding, path arrays, RegExp paths, HEAD and OPTIONS, `next('route')`); that CR and LF never inject a header or split a response; exactly where redirects point; that no query string or body pollutes `Object.prototype`; and that `res.sendFile`, `res.download` and `express.static` never serve files outside their root or dotfiles. Each group was checked to fail when its guard is broken on purpose. Cases that fail today are skipped bug tests linked to the roadmap, including a new one: a RegExp path with the `g` or `y` flag.
* Drop the `merge-descriptors`, `once` and `wrappy` packages in favour of short built-in equivalents, with the same behaviour.
* A README and security policy for the fork: what it is (a drop-in replacement for Express 5.3.0 on Node 22, 24 and 26, not the official project), how to install it from GitHub, the development commands and credit to Express. `package.json` now points to this repository, and upstream's `funding` entry is removed.
* Type-check the test suite (#175): `npm run test:typecheck` runs `tsc` over `test/` against the published types, Node's and `@types/mocha` (for the mocha-style globals `test/support/vitest-setup.ts` gives), and the Lint job in CI runs it. `test/tsconfig.json` has `strict` off, so untyped callbacks stay as they are. The changes to the tests are types only: every changed file compiles to the same JavaScript once its types are removed (apart from a typed alias for `new express.Router()`). A test that calls an API outside its types on purpose, to test a runtime check, says so with a `// @ts-expect-error` and its reason.
* Write the test suite in TypeScript (#173): every test and support file under `test/` is a `.ts` module with `import` and `export`, run by Vitest, with the same tests. Vitest loads `lib/` with Node itself, so a test's `import` and `require` of a file give the same module.
* Run seven more middleware test suites in the same way (#170): express-http-proxy, express-slow-down, express-list-endpoints, express-static-gzip, express-xss-sanitizer, express-mung and swagger-ui-express (in headless Chrome: CI points puppeteer at the runner's Chrome with `PUPPETEER_EXECUTABLE_PATH`). 356 more tests pass on 5.3.0, and all of them pass on the fork; with the first ten (which today give 1,724), 2,080. express-http-proxy's two tests that proxy to github.com are left out, so a network error can't fail the job.
* Run the own test suites of cors, express-session, multer, express-rate-limit, http-proxy-middleware, express-openapi-validator, express-fileupload, express-basic-auth, hpp and express-mongo-sanitize (1,678 tests that pass on 5.3.0) against Express 5.3.0 and against this fork (`npm run test:ecosystem-suites`, and the `ecosystem` CI workflow on PRs and weekly). Every test that passes on 5.3.0 must also pass here, and today all of them do. The script now runs Vitest suites, can install a package from its own lock file, can run a setup step before every run, reads every runner's JSON report from a file so test output can't corrupt it, and numbers tests that share a title so each one is compared.
* Grow the differential harness with 3,306 generated scenarios (`test/differential/generated.js`). Every `res` method and every `req` property is called with many kinds of arguments, and combined with app settings, HTTP methods, paths and request headers so that every pair of values meets at least once. They run on Express 5.3.0 and on this fork in about 6 seconds and must give byte-identical responses and error logs. There are no differences.
* Add an ecosystem check (`test/ecosystem/`). Ten popular middleware packages (body-parser, cors, helmet, morgan, cookie-parser, express-session, compression, multer, passport, express-rate-limit) run on the original Express 5.3.0 and on this fork, and must give byte-identical responses and log lines, including multi-request flows such as sessions. The differential helpers now live in `test/differential/support.js`.
* Run the benchmark comparison in CI (the `benchmark` workflow) on every PR that touches `lib/`, `index.js`, `package.json` or `benchmarks/`. The table goes to the run summary and the results are kept as an artifact. The CPU pinning now reads the machine's CPU topology instead of assuming 8 threads.
* Biome replaces ESLint as the only linter and formatter (`npm run lint` is `biome ci .`; the pre-commit hook runs `biome check --staged`). It keeps the old lint rules, and its formatter covers indentation, trailing spaces and final newlines. The whole repo is formatted once; that commit is listed in `.git-blame-ignore-revs`. 63 fewer packages, and no Prettier.
* Support Node.js 22, 24 and 26 only (`engines` `>= 22`). CI runs those three versions on Linux and Windows, and the legacy Node 16 and 17 workflow is removed. mocha moves to 12.0.3, which needs Node 22.12 or later.
* Coverage is now measured with c8 (V8's own coverage, replacing `nyc` and its 137 installed packages) and must stay at 100% of statements, branches, functions and lines, or CI fails. New tests cover the last untested paths, including the `res.redirect` deprecations, Promise-like handler results, RegExp mounts, absolute-form URLs and nested path arrays. Three branches that could never run were removed. Every supported Node version (22, 24 and 26) runs it.
* Port 8 upstream test-coverage PRs, keeping their authors: #6892 and #6893 (Ayoub-Mabrouk), #7038 (tommyhgunz14), #7050 (RlxChap2), #7339 (Kaleru Pranav Kumar), #7423 (aoright), #7546 (Renan Pimentel) and #7572 (Saiyam Jain). This adds 35 tests. #6703's tests were already on master.
* Move to ESLint 10 with a flat `eslint.config.js` that keeps the old rules exactly, including ESLint 8's `caughtErrors: 'none'`. It gives the same findings as the old setup. Git hooks now live in `.githooks/` (enable with `git config core.hooksPath .githooks`): `pre-commit` lints the staged files, and `commit-msg` enforces the fork's commit rules.
* Add regression tests (`test/regressions/`) for the 19 confirmed bugs that the compatible line will fix. Each asserts the correct behaviour and stays skipped until its fix lands; `REGRESSIONS_ALL=1` runs them all, and all 19 fail today. Six more tests pin behaviour this line keeps on purpose.
* Update the test tooling: supertest 7.3.2 (upstream PR #7600 by krzysdz, cherry-picked) and mocha 11.8.0. Test files are now found by `.mocharc.yml` globs, so new test folders need no script change. mocha 12 needs Node 20.19 or later, so it waits for the 6.x line, whose minimum is Node 24.
* Add a benchmark comparison (`benchmarks/compare`, `npm run bench`). It measures this repository at the branch head and at a base ref against the original Express 5.3.0, Fastify, Koa, Hono, polka and plain `node:http`, across 7 scenarios, after checking that each server returns the same response. Results go to `benchmarks/results/`. Written in strict TypeScript that Node 24 runs directly.
* Vendor `router` 2.2.0 into `lib/router` and `send` 1.2.1 into `lib/send`, with their licences and test suites, so this fork can fix routing and file-sending bugs directly. They're the same versions Express 5.3.0 installs, so nothing changes. See `VENDORED.md`.
* Add a differential test harness (`test/differential/`). It runs 143 scenarios on Express 5.3.0 and on this repository and requires byte-identical responses, except for differences listed on purpose. The method comes from [ultimate-express](https://github.com/dimdenGD/ultimate-express)'s test runner.

## ⚡ Performance

* Our own code (`app.use`, `app.VERB`, `app.all`, `app.listen` and the router's `use`, `VERB`, OPTIONS handling and `next` restoring) takes rest parameters instead of copying `arguments` by hand. Every public function keeps its Express 5.3.0 `name` and `length`, now checked by a test. Counted with valgrind: registering a route with `app.get` or `router.get` takes 0.7% fewer instructions and an automatic OPTIONS response 1.7% fewer; the request-path scenarios are unchanged (within ±0.13%, the noise). Two sites stay as they were because the built-in counted more: `req.is` (`[...arguments]`, 29% more per call) and `route.VERB` / `route.all` (`flat` on `arguments`, 0.8% more).
* Our negotiator remembers each parsed `Accept`, `Accept-Charset`, `Accept-Encoding` and `Accept-Language` header by its text, in a map of at most 100 per kind that is replaced with a new one when full. `req.accepts('json', 'html')` with Chrome's `Accept` header takes about 4.1 µs instead of 6.7 µs once the header has been seen; a header seen for the first time costs about 0.4 µs more than before (7.4 µs instead of 6.9 µs; in-process timing, one pinned core, load average about 2). Only the parsed header is kept, never an answer for a list of offered types, and a property test requires the same answers as negotiator 1.1.0 for random headers and lists, including after the maps have been replaced many times. The map is replaced rather than cleared because `clear()` on a long-lived map kept every list put in it alive through V8's minor collections, which made each new header about 3 µs slower.
* Remove the router's method check and literal-prefix check before each path regex (#51). Measured by the instruction-count job, they made every scenario slower: 100 routes +12%, 10 middleware +4.4%, hello +1.5%. V8's compiled path regexes already fail on the first differing character. The edge-case tests added with them stay.
* With `query parser` set to `extended`, a flat query string (no `[`, `]`, `%5B` or `%5D`) is parsed without qs, 3x to 7x faster per call in an in-process timing (for example `id=42`, 902 to 130 ns, and 5 flat pairs, 2,615 to 509 ns), with exactly the result `qs.parse(str, { allowPrototypes: true })` gives: a plain object with keys in qs's order, repeated keys as arrays, `+` as a space, malformed escapes kept as they are, empty and `__proto__` keys dropped, and only the first 1,000 parts read. A key with more than 20 values, where qs switches to an object with numeric keys, and anything with brackets go to qs as before, and a URL with no query string gets a new `{}` without calling qs. A differential fuzz in `test/property/query.js` checks the result against qs 6.17.1 and Express 5.3.0 (values, prototypes and key order) and that qs is called exactly when needed. The instruction-count and framework benchmarks gain a `query` scenario that reads `req.query` with the extended parser (#56).

5.3.0
=====

## 🐞 Bug fixes

* A bad value in the `headers` option of `res.sendFile` or `res.download` (a CR or LF in a value, or an invalid header name) no longer crashes the process. It used to throw inside the file-stat callback of our `send`, where nothing could catch it; now the error goes to the callback, or to `next(err)` without one. The same applies to any other `headers` listener that throws.
* `npm test` builds `lib/` itself. The `pretest` and `prepack` hooks never ran, because the repo's `.npmrc` sets `ignore-scripts=true`, so on a fresh checkout `npm test` found no `lib/` and every test file failed to load. The hooks are removed. The release workflow now builds explicitly and fails if the package is missing `lib/` (without it, `npm publish` would have shipped no code).
- Fixed HTTP header conflict between Content-Length and Transfer-Encoding in res.send - by [@YuryShkoda](https://github.com/YuryShkoda) in [#4893](https://github.com/expressjs/express/pull/4893)


    Fixed the behavior of `res.send()` to prevent conflicts between `Content-Length` and `Transfer-Encoding` HTTP headers in responses. The `Content-Length` header in `res.send()` is now only added when a `Transfer-Encoding` header is not present, complying with the HTTP specification that states both headers should not coexist in the same response. ETag generation is unaffected by the presence of a `Transfer-Encoding` header - by [@cuishuang](https://github.com/cuishuang) in [#7459](https://github.com/expressjs/express/pull/7459)

* Upgrade `qs` to `^6.16.0`, which fixes [CVE-2026-2391](https://www.cve.org/CVERecord?id=CVE-2026-2391) ([GHSA-w7fw-mjwx-w883](https://github.com/ljharb/qs/security/advisories/GHSA-w7fw-mjwx-w883)), [CVE-2026-82417](https://www.cve.org/CVERecord?id=CVE-2026-82417) ([GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g)) and [CVE-2026-82562](https://www.cve.org/CVERecord?id=CVE-2026-82562) ([GHSA-x5fp-wj9c-mxmx](https://github.com/advisories/GHSA-x5fp-wj9c-mxmx)): `arrayLimit` bypasses in comma parsing and a denial of service via an attacker-controlled `isBuffer` - by [@davetashner](https://github.com/davetashner) in [#7057](https://github.com/expressjs/express/pull/7057) and [#7478](https://github.com/expressjs/express/pull/7478), and [@cyphercodes](https://github.com/cyphercodes) in [#7305](https://github.com/expressjs/express/pull/7305)

* Upgrade `proxy-addr` to `^2.0.8`, which fixes [CVE-2026-90711](https://www.cve.org/CVERecord?id=CVE-2026-90711) - by [@lazerg](https://github.com/lazerg) in [#7474](https://github.com/expressjs/express/pull/7474)

## 🚀 Improvements

* Allow conditional revalidation for QUERY requests. `req.fresh` previously only validated freshness for GET and HEAD requests, so QUERY responses never returned 304 despite a matching validator. Since QUERY is a safe, idempotent, and cacheable method that supports conditional requests, it is now included in the freshness check - by [@Cherry](https://github.com/Cherry) in [#7366](https://github.com/expressjs/express/pull/7366)

    ```js
    // QUERY /reports with If-None-Match: "12345"
    app.query('/reports', (req, res) => {
      res.set('ETag', '"12345"');
      res.send(results); // now responds 304 Not Modified
    });
    ```

* Improve HTML structure in `res.redirect()` responses when HTML format is accepted by adding `<!DOCTYPE html>`, `<title>`, and `<body>` tags for better browser compatibility - by [@Bernice55231](https://github.com/Bernice55231) in [#5167](https://github.com/expressjs/express/pull/5167)

* When calling `app.render` with options set to null, the locals object is handled correctly, preventing unexpected errors and making the method behave the same as when options is omitted or an empty object is passed - by [AkaHarshit](https://github.com/AkaHarshit) in [#6903](https://github.com/expressjs/express/pull/6903)

    ```js
    app.render('index', null, callback); // now works as expected
    ```

* Upgrade `content-type` to `^2.0.0`, bringing a faster parser (~1.5x quicker `Content-Type` parsing/formatting in `res.send()`) along with a behavior change: `res.send()` now keeps any existing parameters when adding the charset and no longer throws on a `Content-Type` that fails to parse. `type-is` is upgraded to `^2.1.0` as part of the same change - by [@blakeembrey](https://github.com/blakeembrey) in [#7234](https://github.com/expressjs/express/pull/7234)

    ```js
    res.set('Content-Type', 'text/plain; foo=bar').send('hey');
    // -> Content-Type: text/plain; foo=bar; charset=utf-8
    ```

* The default error handler now logs the full error object instead of only its stack trace, so nested details such as `Error.cause` and library-specific properties (e.g. Sequelize's `parent`/`original`) are no longer swallowed - by [@Nitin-Mohapatra](https://github.com/Nitin-Mohapatra) in [#6464](https://github.com/expressjs/express/pull/6464)

* Upgrade `content-disposition` to `^2.0.1`, which changes the `Content-Disposition` header emitted by `res.download()`, `res.attachment()`, and `res.sendFile()`: file names that are valid HTTP tokens are no longer wrapped in quotes. This is equivalent per RFC 6266, but applications asserting on the exact header bytes should update their expectations - by [@blakeembrey](https://github.com/blakeembrey) in [#7233](https://github.com/expressjs/express/pull/7233)

    ```js
    res.attachment('user.html');
    // before -> Content-Disposition: attachment; filename="user.html"
    // after  -> Content-Disposition: attachment; filename=user.html
    ```

* Upgrade `body-parser` to `^2.3.0`, which fixes [CVE-2026-12590](https://www.cve.org/CVERecord?id=CVE-2026-12590) ([GHSA-v422-hmwv-36x6](https://github.com/expressjs/body-parser/security/advisories/GHSA-v422-hmwv-36x6)): an invalid `limit` option value caused request body size enforcement to be silently disabled (fail-open), allowing a denial of service via arbitrarily large payloads. Invalid `limit` values now throw at parser initialization instead of being ignored - by [@Mayvis](https://github.com/Mayvis) in [#7390](https://github.com/expressjs/express/pull/7390)

## ⚡ Performance

* With a trust list in `trust proxy` (for example `'loopback, 10.0.0.0/8'`), each address's trust decision is remembered (at most 1,000 per setting) instead of being re-parsed and matched against every subnet on each `req.ip`, `req.ips`, `req.protocol`, `req.secure` and `req.host` read. Behind a trusted proxy with a different client per request, `req.ip` takes about 4.4 µs instead of 7.7 µs and `req.protocol` 1.5 µs instead of 4.7 µs. Custom trust functions and hop counts are unchanged.
* `res.type`, `res.set` and `res.send` remember content-type results (`mime.contentType` and the charset rewrite) in maps capped at 100 entries, instead of looking them up on every response. A `res.json` or string `res.send` saves about 1–2 µs. Ported from upstream PR #7481 by Nigro Simone.
* Avoid duplicate Content-Type header processing in `res.send()` when sending string responses without an explicit Content-Type header - by [@bjohansebas](https://github.com/bjohansebas) in [#6991](https://github.com/expressjs/express/pull/6991)

5.2.1
=====

* Revert security fix for [CVE-2024-51999](https://www.cve.org/CVERecord?id=CVE-2024-51999) ([GHSA-pj86-cfqh-vqx6](https://github.com/expressjs/express/security/advisories/GHSA-pj86-cfqh-vqx6))
  * The prior release (5.2.0) included an erroneous breaking change related to the extended query parser. There is no actual security vulnerability associated with this behavior (CVE-2024-51999 has been rejected). The change has been fully reverted in this release.

5.2.0
=====

* Security fix for [CVE-2024-51999](https://www.cve.org/CVERecord?id=CVE-2024-51999) ([GHSA-pj86-cfqh-vqx6](https://github.com/expressjs/express/security/advisories/GHSA-pj86-cfqh-vqx6))
* deps: `body-parser@^2.2.1`
* A deprecation warning was added when using `res.redirect` with undefined arguments, Express now emits a warning to help detect calls that pass undefined as the status or URL and make them easier to fix.

5.1.0
=====

* Add support for `Uint8Array` in `res.send()`
* Add support for ETag option in `res.sendFile()`
* Add support for multiple links with the same rel in `res.links()`
* Add funding field to package.json
* perf: use loop for acceptParams
* refactor: prefix built-in node module imports
* deps: remove `setprototypeof`
* deps: remove `safe-buffer`
* deps: remove `utils-merge`
* deps: remove `methods`
* deps: remove `depd`
* deps: `debug@^4.4.0`
* deps: `body-parser@^2.2.0`
* deps: `router@^2.2.0`
* deps: `content-type@^1.0.5`
* deps: `finalhandler@^2.1.0`
* deps: `qs@^6.14.0`
* deps: `server-static@2.2.0`
* deps: `type-is@2.0.1`

5.0.1
=====

* Update `cookie` semver lock to address [CVE-2024-47764](https://nvd.nist.gov/vuln/detail/CVE-2024-47764)

5.0.0
=====
* remove:
  - `path-is-absolute` dependency - use `path.isAbsolute` instead
* breaking:
  * `res.status()` accepts only integers, and input must be greater than 99 and less than 1000
    * will throw a `RangeError: Invalid status code: ${code}. Status code must be greater than 99 and less than 1000.` for inputs outside this range
    * will throw a `TypeError: Invalid status code: ${code}. Status code must be an integer.` for non integer inputs
  * deps: send@1.0.0
  * `res.redirect('back')` and `res.location('back')` is no longer a supported magic string, explicitly use `req.get('Referrer') || '/'`.
* change:
  - `res.clearCookie` will ignore user provided `maxAge` and `expires` options
* deps: cookie-signature@^1.2.1
* deps: debug@4.3.6
* deps: merge-descriptors@^2.0.0
* deps: serve-static@^2.1.0
* deps: qs@6.13.0
* deps: accepts@^2.0.0
* deps: mime-types@^3.0.0
  - `application/javascript` => `text/javascript`
* deps: type-is@^2.0.0
* deps: content-disposition@^1.0.0
* deps: finalhandler@^2.0.0
* deps: fresh@^2.0.0
* deps: body-parser@^2.0.1
* deps: send@^1.1.0

5.0.0-beta.3
============

This incorporates all changes after 4.19.1 up to 4.19.2.

5.0.0-beta.2
============

This incorporates all changes after 4.17.2 up to 4.19.1.

5.0.0-beta.1
============

This is the first Express 5.0 beta release, based off 4.17.2 and includes
changes from 5.0.0-alpha.8.

  * change:
    - Default "query parser" setting to `'simple'`
    - Requires Node.js 4+
    - Use `mime-types` for file to content type mapping
  * deps: array-flatten@3.0.0
  * deps: body-parser@2.0.0-beta.1
    - `req.body` is no longer always initialized to `{}`
    - `urlencoded` parser now defaults `extended` to `false`
    - Use `on-finished` to determine when body read
  * deps: router@2.0.0-beta.1
    - Add new `?`, `*`, and `+` parameter modifiers
    - Internalize private `router.process_params` method
    - Matching group expressions are only RegExp syntax
    - Named matching groups no longer available by position in `req.params`
    - Regular expressions can only be used in a matching group
    - Remove `debug` dependency
    - Special `*` path segment behavior removed
    - deps: array-flatten@3.0.0
    - deps: parseurl@~1.3.3
    - deps: path-to-regexp@3.2.0
    - deps: setprototypeof@1.2.0
  * deps: send@1.0.0-beta.1
    - Change `dotfiles` option default to `'ignore'`
    - Remove `hidden` option; use `dotfiles` option instead
    - Use `mime-types` for file to content type mapping
    - deps: debug@3.1.0
  * deps: serve-static@2.0.0-beta.1
    - Change `dotfiles` option default to `'ignore'`
    - Remove `hidden` option; use `dotfiles` option instead
    - Use `mime-types` for file to content type mapping
    - Remove `express.static.mime` export; use `mime-types` package instead
    - deps: send@1.0.0-beta.1

5.0.0-alpha.8
=============

This is the eighth Express 5.0 alpha release, based off 4.17.1 and includes
changes from 5.0.0-alpha.7.

5.0.0-alpha.7
=============

This is the seventh Express 5.0 alpha release, based off 4.16.4 and includes
changes from 5.0.0-alpha.6.

The major change with this alpha is the basic support for returned, rejected
Promises in the router.

  * remove:
    - `path-to-regexp` dependency
  * deps: debug@3.1.0
    - Add `DEBUG_HIDE_DATE` environment variable
    - Change timer to per-namespace instead of global
    - Change non-TTY date format
    - Remove `DEBUG_FD` environment variable support
    - Support 256 namespace colors
  * deps: router@2.0.0-alpha.1
    - Add basic support for returned, rejected Promises
    - Fix JSDoc for `Router` constructor
    - deps: debug@3.1.0
    - deps: parseurl@~1.3.2
    - deps: setprototypeof@1.1.0
    - deps: utils-merge@1.0.1

5.0.0-alpha.6
=============

This is the sixth Express 5.0 alpha release, based off 4.15.5 and includes
changes from 5.0.0-alpha.5.

  * remove:
    - `res.redirect(url, status)` signature - use `res.redirect(status, url)`
    - `res.send(status, body)` signature - use `res.status(status).send(body)`
  * deps: router@~1.3.1
    - deps: debug@2.6.8

5.0.0-alpha.5
=============

This is the fifth Express 5.0 alpha release, based off 4.15.2 and includes
changes from 5.0.0-alpha.4.

5.0.0-alpha.4
=============

This is the fourth Express 5.0 alpha release, based off 4.15.0 and includes
changes from 5.0.0-alpha.3.

  * remove:
    - Remove Express 3.x middleware error stubs
  * deps: router@~1.3.0
    - Add `next("router")` to exit from router
    - Fix case where `router.use` skipped requests routes did not
    - Skip routing when `req.url` is not set
    - Use `%o` in path debug to tell types apart
    - deps: debug@2.6.1
    - deps: setprototypeof@1.0.3
    - perf: add fast match path for `*` route

5.0.0-alpha.3
=============

This is the third Express 5.0 alpha release, based off 4.14.1 and includes
changes from 5.0.0-alpha.2.

  * remove:
    - `res.json(status, obj)` signature - use `res.status(status).json(obj)`
    - `res.jsonp(status, obj)` signature - use `res.status(status).jsonp(obj)`
    - `res.vary()` (no arguments) -- provide a field name as an argument
  * deps: array-flatten@2.1.1
  * deps: path-is-absolute@1.0.1
  * deps: router@~1.1.5
    - deps: array-flatten@2.0.1
    - deps: methods@~1.1.2
    - deps: parseurl@~1.3.1
    - deps: setprototypeof@1.0.2

5.0.0-alpha.2
=============

This is the second Express 5.0 alpha release, based off 4.13.1 and includes
changes from 5.0.0-alpha.1.

  * remove:
    - `app.param(fn)`
    - `req.param()` -- use `req.params`, `req.body`, or `req.query` instead
  * change:
    - `res.render` callback is always async, even for sync view engines
    - The leading `:` character in `name` for `app.param(name, fn)` is no longer removed
    - Use `router` module for routing
    - Use `path-is-absolute` module for absolute path detection

5.0.0-alpha.1
=============

This is the first Express 5.0 alpha release, based off 4.10.1.

  * remove:
    - `app.del` - use `app.delete`
    - `req.acceptsCharset` - use `req.acceptsCharsets`
    - `req.acceptsEncoding` - use `req.acceptsEncodings`
    - `req.acceptsLanguage` - use `req.acceptsLanguages`
    - `res.json(obj, status)` signature - use `res.json(status, obj)`
    - `res.jsonp(obj, status)` signature - use `res.jsonp(status, obj)`
    - `res.send(body, status)` signature - use `res.send(status, body)`
    - `res.send(status)` signature - use `res.sendStatus(status)`
    - `res.sendfile` - use `res.sendFile` instead
    - `express.query` middleware
  * change:
    - `req.host` now returns host (`hostname:port`) - use `req.hostname` for only hostname
    - `req.query` is now a getter instead of a plain property
  * add:
    - `app.router` is a reference to the base router

4.20.0
======
  * deps: serve-static@0.16.0
    * Remove link renderization in html while redirecting
  * deps: send@0.19.0
    * Remove link renderization in html while redirecting
  * deps: body-parser@0.6.0
    * add `depth` option to customize the depth level in the parser
    * IMPORTANT: The default `depth` level for parsing URL-encoded data is now `32` (previously was `Infinity`)
  * Remove link renderization in html while using `res.redirect`
  * deps: path-to-regexp@0.1.10
    - Adds support for named matching groups in the routes using a regex
    - Adds backtracking protection to parameters without regexes defined
  * deps: encodeurl@~2.0.0
    - Removes encoding of `\`, `|`, and `^` to align better with URL spec
  * Deprecate passing `options.maxAge` and `options.expires` to `res.clearCookie`
    - Will be ignored in v5, clearCookie will set a cookie with an expires in the past to instruct clients to delete the cookie

4.19.2
======

  * Improved fix for open redirect allow list bypass

4.19.1
======

  * Allow passing non-strings to res.location with new encoding handling checks

4.19.0
======

  * Prevent open redirect allow list bypass due to encodeurl
  * deps: cookie@0.6.0

4.18.3
======

  * Fix routing requests without method
  * deps: body-parser@1.20.2
    - Fix strict json error message on Node.js 19+
    - deps: content-type@~1.0.5
    - deps: raw-body@2.5.2
  * deps: cookie@0.6.0
    - Add `partitioned` option

4.18.2
======

  * Fix regression routing a large stack in a single route
  * deps: body-parser@1.20.1
    - deps: qs@6.11.0
    - perf: remove unnecessary object clone
  * deps: qs@6.11.0

4.18.1
======

  * Fix hanging on large stack of sync routes

4.18.0
======

  * Add "root" option to `res.download`
  * Allow `options` without `filename` in `res.download`
  * Deprecate string and non-integer arguments to `res.status`
  * Fix behavior of `null`/`undefined` as `maxAge` in `res.cookie`
  * Fix handling very large stacks of sync middleware
  * Ignore `Object.prototype` values in settings through `app.set`/`app.get`
  * Invoke `default` with same arguments as types in `res.format`
  * Support proper 205 responses using `res.send`
  * Use `http-errors` for `res.format` error
  * deps: body-parser@1.20.0
    - Fix error message for json parse whitespace in `strict`
    - Fix internal error when inflated body exceeds limit
    - Prevent loss of async hooks context
    - Prevent hanging when request already read
    - deps: depd@2.0.0
    - deps: http-errors@2.0.0
    - deps: on-finished@2.4.1
    - deps: qs@6.10.3
    - deps: raw-body@2.5.1
  * deps: cookie@0.5.0
    - Add `priority` option
    - Fix `expires` option to reject invalid dates
  * deps: depd@2.0.0
    - Replace internal `eval` usage with `Function` constructor
    - Use instance methods on `process` to check for listeners
  * deps: finalhandler@1.2.0
    - Remove set content headers that break response
    - deps: on-finished@2.4.1
    - deps: statuses@2.0.1
  * deps: on-finished@2.4.1
    - Prevent loss of async hooks context
  * deps: qs@6.10.3
  * deps: send@0.18.0
    - Fix emitted 416 error missing headers property
    - Limit the headers removed for 304 response
    - deps: depd@2.0.0
    - deps: destroy@1.2.0
    - deps: http-errors@2.0.0
    - deps: on-finished@2.4.1
    - deps: statuses@2.0.1
  * deps: serve-static@1.15.0
    - deps: send@0.18.0
  * deps: statuses@2.0.1
    - Remove code 306
    - Rename `425 Unordered Collection` to standard `425 Too Early`

4.17.3
======

  * deps: accepts@~1.3.8
    - deps: mime-types@~2.1.34
    - deps: negotiator@0.6.3
  * deps: body-parser@1.19.2
    - deps: bytes@3.1.2
    - deps: qs@6.9.7
    - deps: raw-body@2.4.3
  * deps: cookie@0.4.2
  * deps: qs@6.9.7
    * Fix handling of `__proto__` keys
  * pref: remove unnecessary regexp for trust proxy

4.17.2
======

  * Fix handling of `undefined` in `res.jsonp`
  * Fix handling of `undefined` when `"json escape"` is enabled
  * Fix incorrect middleware execution with unanchored `RegExp`s
  * Fix `res.jsonp(obj, status)` deprecation message
  * Fix typo in `res.is` JSDoc
  * deps: body-parser@1.19.1
    - deps: bytes@3.1.1
    - deps: http-errors@1.8.1
    - deps: qs@6.9.6
    - deps: raw-body@2.4.2
    - deps: safe-buffer@5.2.1
    - deps: type-is@~1.6.18
  * deps: content-disposition@0.5.4
    - deps: safe-buffer@5.2.1
  * deps: cookie@0.4.1
    - Fix `maxAge` option to reject invalid values
  * deps: proxy-addr@~2.0.7
    - Use `req.socket` over deprecated `req.connection`
    - deps: forwarded@0.2.0
    - deps: ipaddr.js@1.9.1
  * deps: qs@6.9.6
  * deps: safe-buffer@5.2.1
  * deps: send@0.17.2
    - deps: http-errors@1.8.1
    - deps: ms@2.1.3
    - pref: ignore empty http tokens
  * deps: serve-static@1.14.2
    - deps: send@0.17.2
  * deps: setprototypeof@1.2.0

4.17.1
======

  * Revert "Improve error message for `null`/`undefined` to `res.status`"

4.17.0
======

  * Add `express.raw` to parse bodies into `Buffer`
  * Add `express.text` to parse bodies into string
  * Improve error message for non-strings to `res.sendFile`
  * Improve error message for `null`/`undefined` to `res.status`
  * Support multiple hosts in `X-Forwarded-Host`
  * deps: accepts@~1.3.7
  * deps: body-parser@1.19.0
    - Add encoding MIK
    - Add petabyte (`pb`) support
    - Fix parsing array brackets after index
    - deps: bytes@3.1.0
    - deps: http-errors@1.7.2
    - deps: iconv-lite@0.4.24
    - deps: qs@6.7.0
    - deps: raw-body@2.4.0
    - deps: type-is@~1.6.17
  * deps: content-disposition@0.5.3
  * deps: cookie@0.4.0
    - Add `SameSite=None` support
  * deps: finalhandler@~1.1.2
    - Set stricter `Content-Security-Policy` header
    - deps: parseurl@~1.3.3
    - deps: statuses@~1.5.0
  * deps: parseurl@~1.3.3
  * deps: proxy-addr@~2.0.5
    - deps: ipaddr.js@1.9.0
  * deps: qs@6.7.0
    - Fix parsing array brackets after index
  * deps: range-parser@~1.2.1
  * deps: send@0.17.1
    - Set stricter CSP header in redirect & error responses
    - deps: http-errors@~1.7.2
    - deps: mime@1.6.0
    - deps: ms@2.1.1
    - deps: range-parser@~1.2.1
    - deps: statuses@~1.5.0
    - perf: remove redundant `path.normalize` call
  * deps: serve-static@1.14.1
    - Set stricter CSP header in redirect response
    - deps: parseurl@~1.3.3
    - deps: send@0.17.1
  * deps: setprototypeof@1.1.1
  * deps: statuses@~1.5.0
    - Add `103 Early Hints`
  * deps: type-is@~1.6.18
    - deps: mime-types@~2.1.24
    - perf: prevent internal `throw` on invalid type

4.16.4
======

  * Fix issue where `"Request aborted"` may be logged in `res.sendfile`
  * Fix JSDoc for `Router` constructor
  * deps: body-parser@1.18.3
    - Fix deprecation warnings on Node.js 10+
    - Fix stack trace for strict json parse error
    - deps: depd@~1.1.2
    - deps: http-errors@~1.6.3
    - deps: iconv-lite@0.4.23
    - deps: qs@6.5.2
    - deps: raw-body@2.3.3
    - deps: type-is@~1.6.16
  * deps: proxy-addr@~2.0.4
    - deps: ipaddr.js@1.8.0
  * deps: qs@6.5.2
  * deps: safe-buffer@5.1.2

4.16.3
======

  * deps: accepts@~1.3.5
    - deps: mime-types@~2.1.18
  * deps: depd@~1.1.2
    - perf: remove argument reassignment
  * deps: encodeurl@~1.0.2
    - Fix encoding `%` as last character
  * deps: finalhandler@1.1.1
    - Fix 404 output for bad / missing pathnames
    - deps: encodeurl@~1.0.2
    - deps: statuses@~1.4.0
  * deps: proxy-addr@~2.0.3
    - deps: ipaddr.js@1.6.0
  * deps: send@0.16.2
    - Fix incorrect end tag in default error & redirects
    - deps: depd@~1.1.2
    - deps: encodeurl@~1.0.2
    - deps: statuses@~1.4.0
  * deps: serve-static@1.13.2
    - Fix incorrect end tag in redirects
    - deps: encodeurl@~1.0.2
    - deps: send@0.16.2
  * deps: statuses@~1.4.0
  * deps: type-is@~1.6.16
    - deps: mime-types@~2.1.18

4.16.2
======

  * Fix `TypeError` in `res.send` when given `Buffer` and `ETag` header set
  * perf: skip parsing of entire `X-Forwarded-Proto` header

4.16.1
======

  * deps: send@0.16.1
  * deps: serve-static@1.13.1
    - Fix regression when `root` is incorrectly set to a file
    - deps: send@0.16.1

4.16.0
======

  * Add `"json escape"` setting for `res.json` and `res.jsonp`
  * Add `express.json` and `express.urlencoded` to parse bodies
  * Add `options` argument to `res.download`
  * Improve error message when autoloading invalid view engine
  * Improve error messages when non-function provided as middleware
  * Skip `Buffer` encoding when not generating ETag for small response
  * Use `safe-buffer` for improved Buffer API
  * deps: accepts@~1.3.4
    - deps: mime-types@~2.1.16
  * deps: content-type@~1.0.4
    - perf: remove argument reassignment
    - perf: skip parameter parsing when no parameters
  * deps: etag@~1.8.1
    - perf: replace regular expression with substring
  * deps: finalhandler@1.1.0
    - Use `res.headersSent` when available
  * deps: parseurl@~1.3.2
    - perf: reduce overhead for full URLs
    - perf: unroll the "fast-path" `RegExp`
  * deps: proxy-addr@~2.0.2
    - Fix trimming leading / trailing OWS in `X-Forwarded-For`
    - deps: forwarded@~0.1.2
    - deps: ipaddr.js@1.5.2
    - perf: reduce overhead when no `X-Forwarded-For` header
  * deps: qs@6.5.1
    - Fix parsing & compacting very deep objects
  * deps: send@0.16.0
    - Add 70 new types for file extensions
    - Add `immutable` option
    - Fix missing `</html>` in default error & redirects
    - Set charset as "UTF-8" for .js and .json
    - Use instance methods on steam to check for listeners
    - deps: mime@1.4.1
    - perf: improve path validation speed
  * deps: serve-static@1.13.0
    - Add 70 new types for file extensions
    - Add `immutable` option
    - Set charset as "UTF-8" for .js and .json
    - deps: send@0.16.0
  * deps: setprototypeof@1.1.0
  * deps: utils-merge@1.0.1
  * deps: vary@~1.1.2
    - perf: improve header token parsing speed
  * perf: reuse options object when generating ETags
  * perf: remove dead `.charset` set in `res.jsonp`

4.15.5
======

  * deps: debug@2.6.9
  * deps: finalhandler@~1.0.6
    - deps: debug@2.6.9
    - deps: parseurl@~1.3.2
  * deps: fresh@0.5.2
    - Fix handling of modified headers with invalid dates
    - perf: improve ETag match loop
    - perf: improve `If-None-Match` token parsing
  * deps: send@0.15.6
    - Fix handling of modified headers with invalid dates
    - deps: debug@2.6.9
    - deps: etag@~1.8.1
    - deps: fresh@0.5.2
    - perf: improve `If-Match` token parsing
  * deps: serve-static@1.12.6
    - deps: parseurl@~1.3.2
    - deps: send@0.15.6
    - perf: improve slash collapsing

4.15.4
======

  * deps: debug@2.6.8
  * deps: depd@~1.1.1
    - Remove unnecessary `Buffer` loading
  * deps: finalhandler@~1.0.4
    - deps: debug@2.6.8
  * deps: proxy-addr@~1.1.5
    - Fix array argument being altered
    - deps: ipaddr.js@1.4.0
  * deps: qs@6.5.0
  * deps: send@0.15.4
    - deps: debug@2.6.8
    - deps: depd@~1.1.1
    - deps: http-errors@~1.6.2
  * deps: serve-static@1.12.4
    - deps: send@0.15.4

4.15.3
======

  * Fix error when `res.set` cannot add charset to `Content-Type`
  * deps: debug@2.6.7
    - Fix `DEBUG_MAX_ARRAY_LENGTH`
    - deps: ms@2.0.0
  * deps: finalhandler@~1.0.3
    - Fix missing `</html>` in HTML document
    - deps: debug@2.6.7
  * deps: proxy-addr@~1.1.4
    - deps: ipaddr.js@1.3.0
  * deps: send@0.15.3
    - deps: debug@2.6.7
    - deps: ms@2.0.0
  * deps: serve-static@1.12.3
    - deps: send@0.15.3
  * deps: type-is@~1.6.15
    - deps: mime-types@~2.1.15
  * deps: vary@~1.1.1
    - perf: hoist regular expression

4.15.2
======

  * deps: qs@6.4.0
    - Fix regression parsing keys starting with `[`

4.15.1
======

  * deps: send@0.15.1
    - Fix issue when `Date.parse` does not return `NaN` on invalid date
    - Fix strict violation in broken environments
  * deps: serve-static@1.12.1
    - Fix issue when `Date.parse` does not return `NaN` on invalid date
    - deps: send@0.15.1

4.15.0
======

  * Add debug message when loading view engine
  * Add `next("router")` to exit from router
  * Fix case where `router.use` skipped requests routes did not
  * Remove usage of `res._headers` private field
    - Improves compatibility with Node.js 8 nightly
  * Skip routing when `req.url` is not set
  * Use `%o` in path debug to tell types apart
  * Use `Object.create` to setup request & response prototypes
  * Use `setprototypeof` module to replace `__proto__` setting
  * Use `statuses` instead of `http` module for status messages
  * deps: debug@2.6.1
    - Allow colors in workers
    - Deprecated `DEBUG_FD` environment variable set to `3` or higher
    - Fix error when running under React Native
    - Use same color for same namespace
    - deps: ms@0.7.2
  * deps: etag@~1.8.0
    - Use SHA1 instead of MD5 for ETag hashing
    - Works with FIPS 140-2 OpenSSL configuration
  * deps: finalhandler@~1.0.0
    - Fix exception when `err` cannot be converted to a string
    - Fully URL-encode the pathname in the 404
    - Only include the pathname in the 404 message
    - Send complete HTML document
    - Set `Content-Security-Policy: default-src 'self'` header
    - deps: debug@2.6.1
  * deps: fresh@0.5.0
    - Fix false detection of `no-cache` request directive
    - Fix incorrect result when `If-None-Match` has both `*` and ETags
    - Fix weak `ETag` matching to match spec
    - perf: delay reading header values until needed
    - perf: enable strict mode
    - perf: hoist regular expressions
    - perf: remove duplicate conditional
    - perf: remove unnecessary boolean coercions
    - perf: skip checking modified time if ETag check failed
    - perf: skip parsing `If-None-Match` when no `ETag` header
    - perf: use `Date.parse` instead of `new Date`
  * deps: qs@6.3.1
    - Fix array parsing from skipping empty values
    - Fix compacting nested arrays
  * deps: send@0.15.0
    - Fix false detection of `no-cache` request directive
    - Fix incorrect result when `If-None-Match` has both `*` and ETags
    - Fix weak `ETag` matching to match spec
    - Remove usage of `res._headers` private field
    - Support `If-Match` and `If-Unmodified-Since` headers
    - Use `res.getHeaderNames()` when available
    - Use `res.headersSent` when available
    - deps: debug@2.6.1
    - deps: etag@~1.8.0
    - deps: fresh@0.5.0
    - deps: http-errors@~1.6.1
  * deps: serve-static@1.12.0
    - Fix false detection of `no-cache` request directive
    - Fix incorrect result when `If-None-Match` has both `*` and ETags
    - Fix weak `ETag` matching to match spec
    - Remove usage of `res._headers` private field
    - Send complete HTML document in redirect response
    - Set default CSP header in redirect response
    - Support `If-Match` and `If-Unmodified-Since` headers
    - Use `res.getHeaderNames()` when available
    - Use `res.headersSent` when available
    - deps: send@0.15.0
  * perf: add fast match path for `*` route
  * perf: improve `req.ips` performance

4.14.1
======

  * deps: content-disposition@0.5.2
  * deps: finalhandler@0.5.1
    - Fix exception when `err.headers` is not an object
    - deps: statuses@~1.3.1
    - perf: hoist regular expressions
    - perf: remove duplicate validation path
  * deps: proxy-addr@~1.1.3
    - deps: ipaddr.js@1.2.0
  * deps: send@0.14.2
    - deps: http-errors@~1.5.1
    - deps: ms@0.7.2
    - deps: statuses@~1.3.1
  * deps: serve-static@~1.11.2
    - deps: send@0.14.2
  * deps: type-is@~1.6.14
    - deps: mime-types@~2.1.13

4.14.0
======

  * Add `acceptRanges` option to `res.sendFile`/`res.sendfile`
  * Add `cacheControl` option to `res.sendFile`/`res.sendfile`
  * Add `options` argument to `req.range`
    - Includes the `combine` option
  * Encode URL in `res.location`/`res.redirect` if not already encoded
  * Fix some redirect handling in `res.sendFile`/`res.sendfile`
  * Fix Windows absolute path check using forward slashes
  * Improve error with invalid arguments to `req.get()`
  * Improve performance for `res.json`/`res.jsonp` in most cases
  * Improve `Range` header handling in `res.sendFile`/`res.sendfile`
  * deps: accepts@~1.3.3
    - Fix including type extensions in parameters in `Accept` parsing
    - Fix parsing `Accept` parameters with quoted equals
    - Fix parsing `Accept` parameters with quoted semicolons
    - Many performance improvements
    - deps: mime-types@~2.1.11
    - deps: negotiator@0.6.1
  * deps: content-type@~1.0.2
    - perf: enable strict mode
  * deps: cookie@0.3.1
    - Add `sameSite` option
    - Fix cookie `Max-Age` to never be a floating point number
    - Improve error message when `encode` is not a function
    - Improve error message when `expires` is not a `Date`
    - Throw better error for invalid argument to parse
    - Throw on invalid values provided to `serialize`
    - perf: enable strict mode
    - perf: hoist regular expression
    - perf: use for loop in parse
    - perf: use string concatenation for serialization
  * deps: finalhandler@0.5.0
    - Change invalid or non-numeric status code to 500
    - Overwrite status message to match set status code
    - Prefer `err.statusCode` if `err.status` is invalid
    - Set response headers from `err.headers` object
    - Use `statuses` instead of `http` module for status messages
  * deps: proxy-addr@~1.1.2
    - Fix accepting various invalid netmasks
    - Fix IPv6-mapped IPv4 validation edge cases
    - IPv4 netmasks must be contiguous
    - IPv6 addresses cannot be used as a netmask
    - deps: ipaddr.js@1.1.1
  * deps: qs@6.2.0
    - Add `decoder` option in `parse` function
  * deps: range-parser@~1.2.0
    - Add `combine` option to combine overlapping ranges
    - Fix incorrectly returning -1 when there is at least one valid range
    - perf: remove internal function
  * deps: send@0.14.1
    - Add `acceptRanges` option
    - Add `cacheControl` option
    - Attempt to combine multiple ranges into single range
    - Correctly inherit from `Stream` class
    - Fix `Content-Range` header in 416 responses when using `start`/`end` options
    - Fix `Content-Range` header missing from default 416 responses
    - Fix redirect error when `path` contains raw non-URL characters
    - Fix redirect when `path` starts with multiple forward slashes
    - Ignore non-byte `Range` headers
    - deps: http-errors@~1.5.0
    - deps: range-parser@~1.2.0
    - deps: statuses@~1.3.0
    - perf: remove argument reassignment
  * deps: serve-static@~1.11.1
    - Add `acceptRanges` option
    - Add `cacheControl` option
    - Attempt to combine multiple ranges into single range
    - Fix redirect error when `req.url` contains raw non-URL characters
    - Ignore non-byte `Range` headers
    - Use status code 301 for redirects
    - deps: send@0.14.1
  * deps: type-is@~1.6.13
    - Fix type error when given invalid type to match against
    - deps: mime-types@~2.1.11
  * deps: vary@~1.1.0
    - Only accept valid field names in the `field` argument
  * perf: use strict equality when possible

4.13.4
======

  * deps: content-disposition@0.5.1
    - perf: enable strict mode
  * deps: cookie@0.1.5
    - Throw on invalid values provided to `serialize`
  * deps: depd@~1.1.0
    - Support web browser loading
    - perf: enable strict mode
  * deps: escape-html@~1.0.3
    - perf: enable strict mode
    - perf: optimize string replacement
    - perf: use faster string coercion
  * deps: finalhandler@0.4.1
    - deps: escape-html@~1.0.3
  * deps: merge-descriptors@1.0.1
    - perf: enable strict mode
  * deps: methods@~1.1.2
    - perf: enable strict mode
  * deps: parseurl@~1.3.1
    - perf: enable strict mode
  * deps: proxy-addr@~1.0.10
    - deps: ipaddr.js@1.0.5
    - perf: enable strict mode
  * deps: range-parser@~1.0.3
    - perf: enable strict mode
  * deps: send@0.13.1
    - deps: depd@~1.1.0
    - deps: destroy@~1.0.4
    - deps: escape-html@~1.0.3
    - deps: range-parser@~1.0.3
  * deps: serve-static@~1.10.2
    - deps: escape-html@~1.0.3
    - deps: parseurl@~1.3.0
    - deps: send@0.13.1

4.13.3
======

  * Fix infinite loop condition using `mergeParams: true`
  * Fix inner numeric indices incorrectly altering parent `req.params`

4.13.2
======

  * deps: accepts@~1.2.12
    - deps: mime-types@~2.1.4
  * deps: array-flatten@1.1.1
    - perf: enable strict mode
  * deps: path-to-regexp@0.1.7
    - Fix regression with escaped round brackets and matching groups
  * deps: type-is@~1.6.6
    - deps: mime-types@~2.1.4

4.13.1
======

  * deps: accepts@~1.2.10
    - deps: mime-types@~2.1.2
  * deps: qs@4.0.0
    - Fix dropping parameters like `hasOwnProperty`
    - Fix various parsing edge cases
  * deps: type-is@~1.6.4
    - deps: mime-types@~2.1.2
    - perf: enable strict mode
    - perf: remove argument reassignment

4.13.0
======

  * Add settings to debug output
  * Fix `res.format` error when only `default` provided
  * Fix issue where `next('route')` in `app.param` would incorrectly skip values
  * Fix hiding platform issues with `decodeURIComponent`
    - Only `URIError`s are a 400
  * Fix using `*` before params in routes
  * Fix using capture groups before params in routes
  * Simplify `res.cookie` to call `res.append`
  * Use `array-flatten` module for flattening arrays
  * deps: accepts@~1.2.9
    - deps: mime-types@~2.1.1
    - perf: avoid argument reassignment & argument slice
    - perf: avoid negotiator recursive construction
    - perf: enable strict mode
    - perf: remove unnecessary bitwise operator
  * deps: cookie@0.1.3
    - perf: deduce the scope of try-catch deopt
    - perf: remove argument reassignments
  * deps: escape-html@1.0.2
  * deps: etag@~1.7.0
    - Always include entity length in ETags for hash length extensions
    - Generate non-Stats ETags using MD5 only (no longer CRC32)
    - Improve stat performance by removing hashing
    - Improve support for JXcore
    - Remove base64 padding in ETags to shorten
    - Support "fake" stats objects in environments without fs
    - Use MD5 instead of MD4 in weak ETags over 1KB
  * deps: finalhandler@0.4.0
    - Fix a false-positive when unpiping in Node.js 0.8
    - Support `statusCode` property on `Error` objects
    - Use `unpipe` module for unpiping requests
    - deps: escape-html@1.0.2
    - deps: on-finished@~2.3.0
    - perf: enable strict mode
    - perf: remove argument reassignment
  * deps: fresh@0.3.0
    - Add weak `ETag` matching support
  * deps: on-finished@~2.3.0
    - Add defined behavior for HTTP `CONNECT` requests
    - Add defined behavior for HTTP `Upgrade` requests
    - deps: ee-first@1.1.1
  * deps: path-to-regexp@0.1.6
  * deps: send@0.13.0
    - Allow Node.js HTTP server to set `Date` response header
    - Fix incorrectly removing `Content-Location` on 304 response
    - Improve the default redirect response headers
    - Send appropriate headers on default error response
    - Use `http-errors` for standard emitted errors
    - Use `statuses` instead of `http` module for status messages
    - deps: escape-html@1.0.2
    - deps: etag@~1.7.0
    - deps: fresh@0.3.0
    - deps: on-finished@~2.3.0
    - perf: enable strict mode
    - perf: remove unnecessary array allocations
  * deps: serve-static@~1.10.0
    - Add `fallthrough` option
    - Fix reading options from options prototype
    - Improve the default redirect response headers
    - Malformed URLs now `next()` instead of 400
    - deps: escape-html@1.0.2
    - deps: send@0.13.0
    - perf: enable strict mode
    - perf: remove argument reassignment
  * deps: type-is@~1.6.3
    - deps: mime-types@~2.1.1
    - perf: reduce try block size
    - perf: remove bitwise operations
  * perf: enable strict mode
  * perf: isolate `app.render` try block
  * perf: remove argument reassignments in application
  * perf: remove argument reassignments in request prototype
  * perf: remove argument reassignments in response prototype
  * perf: remove argument reassignments in routing
  * perf: remove argument reassignments in `View`
  * perf: skip attempting to decode zero length string
  * perf: use saved reference to `http.STATUS_CODES`

4.12.4
======

  * deps: accepts@~1.2.7
    - deps: mime-types@~2.0.11
    - deps: negotiator@0.5.3
  * deps: debug@~2.2.0
    - deps: ms@0.7.1
  * deps: depd@~1.0.1
  * deps: etag@~1.6.0
    - Improve support for JXcore
    - Support "fake" stats objects in environments without `fs`
  * deps: finalhandler@0.3.6
    - deps: debug@~2.2.0
    - deps: on-finished@~2.2.1
  * deps: on-finished@~2.2.1
    - Fix `isFinished(req)` when data buffered
  * deps: proxy-addr@~1.0.8
    - deps: ipaddr.js@1.0.1
  * deps: qs@2.4.2
   - Fix allowing parameters like `constructor`
  * deps: send@0.12.3
    - deps: debug@~2.2.0
    - deps: depd@~1.0.1
    - deps: etag@~1.6.0
    - deps: ms@0.7.1
    - deps: on-finished@~2.2.1
  * deps: serve-static@~1.9.3
    - deps: send@0.12.3
  * deps: type-is@~1.6.2
    - deps: mime-types@~2.0.11

4.12.3
======

  * deps: accepts@~1.2.5
    - deps: mime-types@~2.0.10
  * deps: debug@~2.1.3
    - Fix high intensity foreground color for bold
    - deps: ms@0.7.0
  * deps: finalhandler@0.3.4
    - deps: debug@~2.1.3
  * deps: proxy-addr@~1.0.7
    - deps: ipaddr.js@0.1.9
  * deps: qs@2.4.1
    - Fix error when parameter `hasOwnProperty` is present
  * deps: send@0.12.2
    - Throw errors early for invalid `extensions` or `index` options
    - deps: debug@~2.1.3
  * deps: serve-static@~1.9.2
    - deps: send@0.12.2
  * deps: type-is@~1.6.1
    - deps: mime-types@~2.0.10

4.12.2
======

  * Fix regression where `"Request aborted"` is logged using `res.sendFile`

4.12.1
======

  * Fix constructing application with non-configurable prototype properties
  * Fix `ECONNRESET` errors from `res.sendFile` usage
  * Fix `req.host` when using "trust proxy" hops count
  * Fix `req.protocol`/`req.secure` when using "trust proxy" hops count
  * Fix wrong `code` on aborted connections from `res.sendFile`
  * deps: merge-descriptors@1.0.0

4.12.0
======

  * Fix `"trust proxy"` setting to inherit when app is mounted
  * Generate `ETag`s for all request responses
    - No longer restricted to only responses for `GET` and `HEAD` requests
  * Use `content-type` to parse `Content-Type` headers
  * deps: accepts@~1.2.4
    - Fix preference sorting to be stable for long acceptable lists
    - deps: mime-types@~2.0.9
    - deps: negotiator@0.5.1
  * deps: cookie-signature@1.0.6
  * deps: send@0.12.1
    - Always read the stat size from the file
    - Fix mutating passed-in `options`
    - deps: mime@1.3.4
  * deps: serve-static@~1.9.1
    - deps: send@0.12.1
  * deps: type-is@~1.6.0
    - fix argument reassignment
    - fix false-positives in `hasBody` `Transfer-Encoding` check
    - support wildcard for both type and subtype (`*/*`)
    - deps: mime-types@~2.0.9

4.11.2
======

  * Fix `res.redirect` double-calling `res.end` for `HEAD` requests
  * deps: accepts@~1.2.3
    - deps: mime-types@~2.0.8
  * deps: proxy-addr@~1.0.6
    - deps: ipaddr.js@0.1.8
  * deps: type-is@~1.5.6
    - deps: mime-types@~2.0.8

4.11.1
======

  * deps: send@0.11.1
    - Fix root path disclosure
  * deps: serve-static@~1.8.1
    - Fix redirect loop in Node.js 0.11.14
    - Fix root path disclosure
    - deps: send@0.11.1

4.11.0
======

  * Add `res.append(field, val)` to append headers
  * Deprecate leading `:` in `name` for `app.param(name, fn)`
  * Deprecate `req.param()` -- use `req.params`, `req.body`, or `req.query` instead
  * Deprecate `app.param(fn)`
  * Fix `OPTIONS` responses to include the `HEAD` method properly
  * Fix `res.sendFile` not always detecting aborted connection
  * Match routes iteratively to prevent stack overflows
  * deps: accepts@~1.2.2
    - deps: mime-types@~2.0.7
    - deps: negotiator@0.5.0
  * deps: send@0.11.0
    - deps: debug@~2.1.1
    - deps: etag@~1.5.1
    - deps: ms@0.7.0
    - deps: on-finished@~2.2.0
  * deps: serve-static@~1.8.0
    - deps: send@0.11.0

4.10.8
======

  * Fix crash from error within `OPTIONS` response handler
  * deps: proxy-addr@~1.0.5
    - deps: ipaddr.js@0.1.6

4.10.7
======

  * Fix `Allow` header for `OPTIONS` to not contain duplicate methods
  * Fix incorrect "Request aborted" for `res.sendFile` when `HEAD` or 304
  * deps: debug@~2.1.1
  * deps: finalhandler@0.3.3
    - deps: debug@~2.1.1
    - deps: on-finished@~2.2.0
  * deps: methods@~1.1.1
  * deps: on-finished@~2.2.0
  * deps: serve-static@~1.7.2
    - Fix potential open redirect when mounted at root
  * deps: type-is@~1.5.5
    - deps: mime-types@~2.0.7

4.10.6
======

  * Fix exception in `req.fresh`/`req.stale` without response headers

4.10.5
======

  * Fix `res.send` double-calling `res.end` for `HEAD` requests
  * deps: accepts@~1.1.4
    - deps: mime-types@~2.0.4
  * deps: type-is@~1.5.4
    - deps: mime-types@~2.0.4

4.10.4
======

  * Fix `res.sendfile` logging standard write errors

4.10.3
======

  * Fix `res.sendFile` logging standard write errors
  * deps: etag@~1.5.1
  * deps: proxy-addr@~1.0.4
    - deps: ipaddr.js@0.1.5
  * deps: qs@2.3.3
    - Fix `arrayLimit` behavior

4.10.2
======

  * Correctly invoke async router callback asynchronously
  * deps: accepts@~1.1.3
    - deps: mime-types@~2.0.3
  * deps: type-is@~1.5.3
    - deps: mime-types@~2.0.3

4.10.1
======

  * Fix handling of URLs containing `://` in the path
  * deps: qs@2.3.2
    - Fix parsing of mixed objects and values

4.10.0
======

  * Add support for `app.set('views', array)`
    - Views are looked up in sequence in array of directories
  * Fix `res.send(status)` to mention `res.sendStatus(status)`
  * Fix handling of invalid empty URLs
  * Use `content-disposition` module for `res.attachment`/`res.download`
    - Sends standards-compliant `Content-Disposition` header
    - Full Unicode support
  * Use `path.resolve` in view lookup
  * deps: debug@~2.1.0
    - Implement `DEBUG_FD` env variable support
  * deps: depd@~1.0.0
  * deps: etag@~1.5.0
    - Improve string performance
    - Slightly improve speed for weak ETags over 1KB
  * deps: finalhandler@0.3.2
    - Terminate in progress response only on error
    - Use `on-finished` to determine request status
    - deps: debug@~2.1.0
    - deps: on-finished@~2.1.1
  * deps: on-finished@~2.1.1
    - Fix handling of pipelined requests
  * deps: qs@2.3.0
    - Fix parsing of mixed implicit and explicit arrays
  * deps: send@0.10.1
    - deps: debug@~2.1.0
    - deps: depd@~1.0.0
    - deps: etag@~1.5.0
    - deps: on-finished@~2.1.1
  * deps: serve-static@~1.7.1
    - deps: send@0.10.1

4.9.8
=====

  * Fix `res.redirect` body when redirect status specified
  * deps: accepts@~1.1.2
    - Fix error when media type has invalid parameter
    - deps: negotiator@0.4.9

4.9.7
=====

  * Fix using same param name in array of paths

4.9.6
=====

  * deps: accepts@~1.1.1
    - deps: mime-types@~2.0.2
    - deps: negotiator@0.4.8
  * deps: serve-static@~1.6.4
    - Fix redirect loop when index file serving disabled
  * deps: type-is@~1.5.2
    - deps: mime-types@~2.0.2

4.9.5
=====

  * deps: etag@~1.4.0
  * deps: proxy-addr@~1.0.3
    - Use `forwarded` npm module
  * deps: send@0.9.3
    - deps: etag@~1.4.0
  * deps: serve-static@~1.6.3
    - deps: send@0.9.3

4.9.4
=====

  * deps: qs@2.2.4
    - Fix issue with object keys starting with numbers truncated

4.9.3
=====

  * deps: proxy-addr@~1.0.2
    - Fix a global leak when multiple subnets are trusted
    - deps: ipaddr.js@0.1.3

4.9.2
=====

  * Fix regression for empty string `path` in `app.use`
  * Fix `router.use` to accept array of middleware without path
  * Improve error message for bad `app.use` arguments

4.9.1
=====

  * Fix `app.use` to accept array of middleware without path
  * deps: depd@0.4.5
  * deps: etag@~1.3.1
  * deps: send@0.9.2
    - deps: depd@0.4.5
    - deps: etag@~1.3.1
    - deps: range-parser@~1.0.2
  * deps: serve-static@~1.6.2
    - deps: send@0.9.2

4.9.0
=====

  * Add `res.sendStatus`
  * Invoke callback for sendfile when client aborts
    - Applies to `res.sendFile`, `res.sendfile`, and `res.download`
    - `err` will be populated with request aborted error
  * Support IP address host in `req.subdomains`
  * Use `etag` to generate `ETag` headers
  * deps: accepts@~1.1.0
    - update `mime-types`
  * deps: cookie-signature@1.0.5
  * deps: debug@~2.0.0
  * deps: finalhandler@0.2.0
    - Set `X-Content-Type-Options: nosniff` header
    - deps: debug@~2.0.0
  * deps: fresh@0.2.4
  * deps: media-typer@0.3.0
    - Throw error when parameter format invalid on parse
  * deps: qs@2.2.3
    - Fix issue where first empty value in array is discarded
  * deps: range-parser@~1.0.2
  * deps: send@0.9.1
    - Add `lastModified` option
    - Use `etag` to generate `ETag` header
    - deps: debug@~2.0.0
    - deps: fresh@0.2.4
  * deps: serve-static@~1.6.1
    - Add `lastModified` option
    - deps: send@0.9.1
  * deps: type-is@~1.5.1
    - fix `hasbody` to be true for `content-length: 0`
    - deps: media-typer@0.3.0
    - deps: mime-types@~2.0.1
  * deps: vary@~1.0.0
    - Accept valid `Vary` header string as `field`

4.8.8
=====

  * deps: send@0.8.5
    - Fix a path traversal issue when using `root`
    - Fix malicious path detection for empty string path
  * deps: serve-static@~1.5.4
    - deps: send@0.8.5

4.8.7
=====

  * deps: qs@2.2.2
    - Remove unnecessary cloning

4.8.6
=====

  * deps: qs@2.2.0
    - Array parsing fix
    - Performance improvements

4.8.5
=====

  * deps: send@0.8.3
    - deps: destroy@1.0.3
    - deps: on-finished@2.1.0
  * deps: serve-static@~1.5.3
    - deps: send@0.8.3

4.8.4
=====

  * deps: qs@1.2.2
  * deps: send@0.8.2
    - Work around `fd` leak in Node.js 0.10 for `fs.ReadStream`
  * deps: serve-static@~1.5.2
    - deps: send@0.8.2

4.8.3
=====

  * deps: parseurl@~1.3.0
  * deps: qs@1.2.1
  * deps: serve-static@~1.5.1
    - Fix parsing of weird `req.originalUrl` values
    - deps: parseurl@~1.3.0
    - deps: utils-merge@1.0.0

4.8.2
=====

  * deps: qs@1.2.0
    - Fix parsing array of objects

4.8.1
=====

  * fix incorrect deprecation warnings on `res.download`
  * deps: qs@1.1.0
    - Accept urlencoded square brackets
    - Accept empty values in implicit array notation

4.8.0
=====

  * add `res.sendFile`
    - accepts a file system path instead of a URL
    - requires an absolute path or `root` option specified
  * deprecate `res.sendfile` -- use `res.sendFile` instead
  * support mounted app as any argument to `app.use()`
  * deps: qs@1.0.2
    - Complete rewrite
    - Limits array length to 20
    - Limits object depth to 5
    - Limits parameters to 1,000
  * deps: send@0.8.1
    - Add `extensions` option
  * deps: serve-static@~1.5.0
    - Add `extensions` option
    - deps: send@0.8.1

4.7.4
=====

  * fix `res.sendfile` regression for serving directory index files
  * deps: send@0.7.4
    - Fix incorrect 403 on Windows and Node.js 0.11
    - Fix serving index files without root dir
  * deps: serve-static@~1.4.4
    - deps: send@0.7.4

4.7.3
=====

  * deps: send@0.7.3
    - Fix incorrect 403 on Windows and Node.js 0.11
  * deps: serve-static@~1.4.3
    - Fix incorrect 403 on Windows and Node.js 0.11
    - deps: send@0.7.3

4.7.2
=====

  * deps: depd@0.4.4
    - Work-around v8 generating empty stack traces
  * deps: send@0.7.2
    - deps: depd@0.4.4
  * deps: serve-static@~1.4.2

4.7.1
=====

  * deps: depd@0.4.3
    - Fix exception when global `Error.stackTraceLimit` is too low
  * deps: send@0.7.1
    - deps: depd@0.4.3
  * deps: serve-static@~1.4.1

4.7.0
=====

  * fix `req.protocol` for proxy-direct connections
  * configurable query parser with `app.set('query parser', parser)`
    - `app.set('query parser', 'extended')` parse with "qs" module
    - `app.set('query parser', 'simple')` parse with "querystring" core module
    - `app.set('query parser', false)` disable query string parsing
    - `app.set('query parser', true)` enable simple parsing
  * deprecate `res.json(status, obj)` -- use `res.status(status).json(obj)` instead
  * deprecate `res.jsonp(status, obj)` -- use `res.status(status).jsonp(obj)` instead
  * deprecate `res.send(status, body)` -- use `res.status(status).send(body)` instead
  * deps: debug@1.0.4
  * deps: depd@0.4.2
    - Add `TRACE_DEPRECATION` environment variable
    - Remove non-standard grey color from color output
    - Support `--no-deprecation` argument
    - Support `--trace-deprecation` argument
  * deps: finalhandler@0.1.0
    - Respond after request fully read
    - deps: debug@1.0.4
  * deps: parseurl@~1.2.0
    - Cache URLs based on original value
    - Remove no-longer-needed URL mis-parse work-around
    - Simplify the "fast-path" `RegExp`
  * deps: send@0.7.0
    - Add `dotfiles` option
    - Cap `maxAge` value to 1 year
    - deps: debug@1.0.4
    - deps: depd@0.4.2
  * deps: serve-static@~1.4.0
    - deps: parseurl@~1.2.0
    - deps: send@0.7.0
  * perf: prevent multiple `Buffer` creation in `res.send`

4.6.1
=====

  * fix `subapp.mountpath` regression for `app.use(subapp)`

4.6.0
=====

  * accept multiple callbacks to `app.use()`
  * add explicit "Rosetta Flash JSONP abuse" protection
    - previous versions are not vulnerable; this is just explicit protection
  * catch errors in multiple `req.param(name, fn)` handlers
  * deprecate `res.redirect(url, status)` -- use `res.redirect(status, url)` instead
  * fix `res.send(status, num)` to send `num` as json (not error)
  * remove unnecessary escaping when `res.jsonp` returns JSON response
  * support non-string `path` in `app.use(path, fn)`
    - supports array of paths
    - supports `RegExp`
  * router: fix optimization on router exit
  * router: refactor location of `try` blocks
  * router: speed up standard `app.use(fn)`
  * deps: debug@1.0.3
    - Add support for multiple wildcards in namespaces
  * deps: finalhandler@0.0.3
    - deps: debug@1.0.3
  * deps: methods@1.1.0
    - add `CONNECT`
  * deps: parseurl@~1.1.3
    - faster parsing of href-only URLs
  * deps: path-to-regexp@0.1.3
  * deps: send@0.6.0
    - deps: debug@1.0.3
  * deps: serve-static@~1.3.2
    - deps: parseurl@~1.1.3
    - deps: send@0.6.0
  * perf: fix arguments reassign deopt in some `res` methods

4.5.1
=====

 * fix routing regression when altering `req.method`

4.5.0
=====

 * add deprecation message to non-plural `req.accepts*`
 * add deprecation message to `res.send(body, status)`
 * add deprecation message to `res.vary()`
 * add `headers` option to `res.sendfile`
   - use to set headers on successful file transfer
 * add `mergeParams` option to `Router`
   - merges `req.params` from parent routes
 * add `req.hostname` -- correct name for what `req.host` returns
 * deprecate things with `depd` module
 * deprecate `req.host` -- use `req.hostname` instead
 * fix behavior when handling request without routes
 * fix handling when `route.all` is only route
 * invoke `router.param()` only when route matches
 * restore `req.params` after invoking router
 * use `finalhandler` for final response handling
 * use `media-typer` to alter content-type charset
 * deps: accepts@~1.0.7
 * deps: send@0.5.0
   - Accept string for `maxage` (converted by `ms`)
   - Include link in default redirect response
 * deps: serve-static@~1.3.0
   - Accept string for `maxAge` (converted by `ms`)
   - Add `setHeaders` option
   - Include HTML link in redirect response
   - deps: send@0.5.0
 * deps: type-is@~1.3.2

4.4.5
=====

 * deps: cookie-signature@1.0.4
   - fix for timing attacks

4.4.4
=====

 * fix `res.attachment` Unicode filenames in Safari
 * fix "trim prefix" debug message in `express:router`
 * deps: accepts@~1.0.5
 * deps: buffer-crc32@0.2.3

4.4.3
=====

 * fix persistence of modified `req.params[name]` from `app.param()`
 * deps: accepts@1.0.3
   - deps: negotiator@0.4.6
 * deps: debug@1.0.2
 * deps: send@0.4.3
   - Do not throw uncatchable error on file open race condition
   - Use `escape-html` for HTML escaping
   - deps: debug@1.0.2
   - deps: finished@1.2.2
   - deps: fresh@0.2.2
 * deps: serve-static@1.2.3
   - Do not throw uncatchable error on file open race condition
   - deps: send@0.4.3

4.4.2
=====

 * fix catching errors from top-level handlers
 * use `vary` module for `res.vary`
 * deps: debug@1.0.1
 * deps: proxy-addr@1.0.1
 * deps: send@0.4.2
   - fix "event emitter leak" warnings
   - deps: debug@1.0.1
   - deps: finished@1.2.1
 * deps: serve-static@1.2.2
   - fix "event emitter leak" warnings
   - deps: send@0.4.2
 * deps: type-is@1.2.1

4.4.1
=====

 * deps: methods@1.0.1
 * deps: send@0.4.1
   - Send `max-age` in `Cache-Control` in correct format
 * deps: serve-static@1.2.1
   - use `escape-html` for escaping
   - deps: send@0.4.1

4.4.0
=====

 * custom etag control with `app.set('etag', val)`
   - `app.set('etag', function(body, encoding){ return '"etag"' })` custom etag generation
   - `app.set('etag', 'weak')` weak tag
   - `app.set('etag', 'strong')` strong etag
   - `app.set('etag', false)` turn off
   - `app.set('etag', true)` standard etag
 * mark `res.send` ETag as weak and reduce collisions
 * update accepts to 1.0.2
   - Fix interpretation when header not in request
 * update send to 0.4.0
   - Calculate ETag with md5 for reduced collisions
   - Ignore stream errors after request ends
   - deps: debug@0.8.1
 * update serve-static to 1.2.0
   - Calculate ETag with md5 for reduced collisions
   - Ignore stream errors after request ends
   - deps: send@0.4.0

4.3.2
=====

 * fix handling of errors from `router.param()` callbacks

4.3.1
=====

 * revert "fix behavior of multiple `app.VERB` for the same path"
   - this caused a regression in the order of route execution

4.3.0
=====

 * add `req.baseUrl` to access the path stripped from `req.url` in routes
 * fix behavior of multiple `app.VERB` for the same path
 * fix issue routing requests among sub routers
 * invoke `router.param()` only when necessary instead of every match
 * proper proxy trust with `app.set('trust proxy', trust)`
   - `app.set('trust proxy', 1)` trust first hop
   - `app.set('trust proxy', 'loopback')` trust loopback addresses
   - `app.set('trust proxy', '10.0.0.1')` trust single IP
   - `app.set('trust proxy', '10.0.0.1/16')` trust subnet
   - `app.set('trust proxy', '10.0.0.1, 10.0.0.2')` trust list
   - `app.set('trust proxy', false)` turn off
   - `app.set('trust proxy', true)` trust everything
 * set proper `charset` in `Content-Type` for `res.send`
 * update type-is to 1.2.0
   - support suffix matching

4.2.0
=====

 * deprecate `app.del()` -- use `app.delete()` instead
 * deprecate `res.json(obj, status)` -- use `res.json(status, obj)` instead
   - the edge-case `res.json(status, num)` requires `res.status(status).json(num)`
 * deprecate `res.jsonp(obj, status)` -- use `res.jsonp(status, obj)` instead
   - the edge-case `res.jsonp(status, num)` requires `res.status(status).jsonp(num)`
 * fix `req.next` when inside router instance
 * include `ETag` header in `HEAD` requests
 * keep previous `Content-Type` for `res.jsonp`
 * support PURGE method
   - add `app.purge`
   - add `router.purge`
   - include PURGE in `app.all`
 * update debug to 0.8.0
   - add `enable()` method
   - change from stderr to stdout
 * update methods to 1.0.0
   - add PURGE

4.1.2
=====

 * fix `req.host` for IPv6 literals
 * fix `res.jsonp` error if callback param is object

4.1.1
=====

 * fix package.json to reflect supported node version

4.1.0
=====

 * pass options from `res.sendfile` to `send`
 * preserve casing of headers in `res.header` and `res.set`
 * support unicode file names in `res.attachment` and `res.download`
 * update accepts to 1.0.1
   - deps: negotiator@0.4.0
 * update cookie to 0.1.2
   - Fix for maxAge == 0
   - made compat with expires field
 * update send to 0.3.0
   - Accept API options in options object
   - Coerce option types
   - Control whether to generate etags
   - Default directory access to 403 when index disabled
   - Fix sending files with dots without root set
   - Include file path in etag
   - Make "Can't set headers after they are sent." catchable
   - Send full entity-body for multi range requests
   - Set etags to "weak"
   - Support "If-Range" header
   - Support multiple index paths
   - deps: mime@1.2.11
 * update serve-static to 1.1.0
   - Accept options directly to `send` module
   - Resolve relative paths at middleware setup
   - Use parseurl to parse the URL from request
   - deps: send@0.3.0
 * update type-is to 1.1.0
   - add non-array values support
   - add `multipart` as a shorthand

4.0.0
=====

 * remove:
   - node 0.8 support
   - connect and connect's patches except for charset handling
   - express(1) - moved to [express-generator](https://github.com/expressjs/generator)
   - `express.createServer()` - it has been deprecated for a long time. Use `express()`
   - `app.configure` - use logic in your own app code
   - `app.router` - is removed
   - `req.auth` - use `basic-auth` instead
   - `req.accepted*` - use `req.accepts*()` instead
   - `res.location` - relative URL resolution is removed
   - `res.charset` - include the charset in the content type when using `res.set()`
   - all bundled middleware except `static`
 * change:
   - `app.route` -> `app.mountpath` when mounting an express app in another express app
   - `json spaces` no longer enabled by default in development
   - `req.accepts*` -> `req.accepts*s` - i.e. `req.acceptsEncoding` -> `req.acceptsEncodings`
   - `req.params` is now an object instead of an array
   - `res.locals` is no longer a function. It is a plain js object. Treat it as such.
   - `res.headerSent` -> `res.headersSent` to match node.js ServerResponse object
 * refactor:
   - `req.accepts*` with [accepts](https://github.com/expressjs/accepts)
   - `req.is` with [type-is](https://github.com/expressjs/type-is)
   - [path-to-regexp](https://github.com/component/path-to-regexp)
 * add:
   - `app.router()` - returns the app Router instance
   - `app.route()` - Proxy to the app's `Router#route()` method to create a new route
   - Router & Route - public API

3.21.2
======

  * deps: connect@2.30.2
    - deps: body-parser@~1.13.3
    - deps: compression@~1.5.2
    - deps: errorhandler@~1.4.2
    - deps: method-override@~2.3.5
    - deps: serve-index@~1.7.2
    - deps: type-is@~1.6.6
    - deps: vhost@~3.0.1
  * deps: vary@~1.0.1
    - Fix setting empty header from empty `field`
    - perf: enable strict mode
    - perf: remove argument reassignments

3.21.1
======

  * deps: basic-auth@~1.0.3
  * deps: connect@2.30.1
    - deps: body-parser@~1.13.2
    - deps: compression@~1.5.1
    - deps: errorhandler@~1.4.1
    - deps: morgan@~1.6.1
    - deps: pause@0.1.0
    - deps: qs@4.0.0
    - deps: serve-index@~1.7.1
    - deps: type-is@~1.6.4

3.21.0
======

  * deps: basic-auth@1.0.2
    - perf: enable strict mode
    - perf: hoist regular expression
    - perf: parse with regular expressions
    - perf: remove argument reassignment
  * deps: connect@2.30.0
    - deps: body-parser@~1.13.1
    - deps: bytes@2.1.0
    - deps: compression@~1.5.0
    - deps: cookie@0.1.3
    - deps: cookie-parser@~1.3.5
    - deps: csurf@~1.8.3
    - deps: errorhandler@~1.4.0
    - deps: express-session@~1.11.3
    - deps: finalhandler@0.4.0
    - deps: fresh@0.3.0
    - deps: morgan@~1.6.0
    - deps: serve-favicon@~2.3.0
    - deps: serve-index@~1.7.0
    - deps: serve-static@~1.10.0
    - deps: type-is@~1.6.3
  * deps: cookie@0.1.3
    - perf: deduce the scope of try-catch deopt
    - perf: remove argument reassignments
  * deps: escape-html@1.0.2
  * deps: etag@~1.7.0
    - Always include entity length in ETags for hash length extensions
    - Generate non-Stats ETags using MD5 only (no longer CRC32)
    - Improve stat performance by removing hashing
    - Improve support for JXcore
    - Remove base64 padding in ETags to shorten
    - Support "fake" stats objects in environments without fs
    - Use MD5 instead of MD4 in weak ETags over 1KB
  * deps: fresh@0.3.0
    - Add weak `ETag` matching support
  * deps: mkdirp@0.5.1
    - Work in global strict mode
  * deps: send@0.13.0
    - Allow Node.js HTTP server to set `Date` response header
    - Fix incorrectly removing `Content-Location` on 304 response
    - Improve the default redirect response headers
    - Send appropriate headers on default error response
    - Use `http-errors` for standard emitted errors
    - Use `statuses` instead of `http` module for status messages
    - deps: escape-html@1.0.2
    - deps: etag@~1.7.0
    - deps: fresh@0.3.0
    - deps: on-finished@~2.3.0
    - perf: enable strict mode
    - perf: remove unnecessary array allocations

3.20.3
======

  * deps: connect@2.29.2
    - deps: body-parser@~1.12.4
    - deps: compression@~1.4.4
    - deps: connect-timeout@~1.6.2
    - deps: debug@~2.2.0
    - deps: depd@~1.0.1
    - deps: errorhandler@~1.3.6
    - deps: finalhandler@0.3.6
    - deps: method-override@~2.3.3
    - deps: morgan@~1.5.3
    - deps: qs@2.4.2
    - deps: response-time@~2.3.1
    - deps: serve-favicon@~2.2.1
    - deps: serve-index@~1.6.4
    - deps: serve-static@~1.9.3
    - deps: type-is@~1.6.2
  * deps: debug@~2.2.0
    - deps: ms@0.7.1
  * deps: depd@~1.0.1
  * deps: proxy-addr@~1.0.8
    - deps: ipaddr.js@1.0.1
  * deps: send@0.12.3
    - deps: debug@~2.2.0
    - deps: depd@~1.0.1
    - deps: etag@~1.6.0
    - deps: ms@0.7.1
    - deps: on-finished@~2.2.1

3.20.2
======

  * deps: connect@2.29.1
    - deps: body-parser@~1.12.2
    - deps: compression@~1.4.3
    - deps: connect-timeout@~1.6.1
    - deps: debug@~2.1.3
    - deps: errorhandler@~1.3.5
    - deps: express-session@~1.10.4
    - deps: finalhandler@0.3.4
    - deps: method-override@~2.3.2
    - deps: morgan@~1.5.2
    - deps: qs@2.4.1
    - deps: serve-index@~1.6.3
    - deps: serve-static@~1.9.2
    - deps: type-is@~1.6.1
  * deps: debug@~2.1.3
    - Fix high intensity foreground color for bold
    - deps: ms@0.7.0
  * deps: merge-descriptors@1.0.0
  * deps: proxy-addr@~1.0.7
    - deps: ipaddr.js@0.1.9
  * deps: send@0.12.2
    - Throw errors early for invalid `extensions` or `index` options
    - deps: debug@~2.1.3

3.20.1
======

  * Fix `req.host` when using "trust proxy" hops count
  * Fix `req.protocol`/`req.secure` when using "trust proxy" hops count

3.20.0
======

  * Fix `"trust proxy"` setting to inherit when app is mounted
  * Generate `ETag`s for all request responses
    - No longer restricted to only responses for `GET` and `HEAD` requests
  * Use `content-type` to parse `Content-Type` headers
  * deps: connect@2.29.0
    - Use `content-type` to parse `Content-Type` headers
    - deps: body-parser@~1.12.0
    - deps: compression@~1.4.1
    - deps: connect-timeout@~1.6.0
    - deps: cookie-parser@~1.3.4
    - deps: cookie-signature@1.0.6
    - deps: csurf@~1.7.0
    - deps: errorhandler@~1.3.4
    - deps: express-session@~1.10.3
    - deps: http-errors@~1.3.1
    - deps: response-time@~2.3.0
    - deps: serve-index@~1.6.2
    - deps: serve-static@~1.9.1
    - deps: type-is@~1.6.0
  * deps: cookie-signature@1.0.6
  * deps: send@0.12.1
    - Always read the stat size from the file
    - Fix mutating passed-in `options`
    - deps: mime@1.3.4

3.19.2
======

  * deps: connect@2.28.3
    - deps: compression@~1.3.1
    - deps: csurf@~1.6.6
    - deps: errorhandler@~1.3.3
    - deps: express-session@~1.10.2
    - deps: serve-index@~1.6.1
    - deps: type-is@~1.5.6
  * deps: proxy-addr@~1.0.6
    - deps: ipaddr.js@0.1.8

3.19.1
======

  * deps: connect@2.28.2
    - deps: body-parser@~1.10.2
    - deps: serve-static@~1.8.1
  * deps: send@0.11.1
    - Fix root path disclosure

3.19.0
======

  * Fix `OPTIONS` responses to include the `HEAD` method property
  * Use `readline` for prompt in `express(1)`
  * deps: commander@2.6.0
  * deps: connect@2.28.1
    - deps: body-parser@~1.10.1
    - deps: compression@~1.3.0
    - deps: connect-timeout@~1.5.0
    - deps: csurf@~1.6.4
    - deps: debug@~2.1.1
    - deps: errorhandler@~1.3.2
    - deps: express-session@~1.10.1
    - deps: finalhandler@0.3.3
    - deps: method-override@~2.3.1
    - deps: morgan@~1.5.1
    - deps: serve-favicon@~2.2.0
    - deps: serve-index@~1.6.0
    - deps: serve-static@~1.8.0
    - deps: type-is@~1.5.5
  * deps: debug@~2.1.1
  * deps: methods@~1.1.1
  * deps: proxy-addr@~1.0.5
    - deps: ipaddr.js@0.1.6
  * deps: send@0.11.0
    - deps: debug@~2.1.1
    - deps: etag@~1.5.1
    - deps: ms@0.7.0
    - deps: on-finished@~2.2.0

3.18.6
======

  * Fix exception in `req.fresh`/`req.stale` without response headers

3.18.5
======

  * deps: connect@2.27.6
    - deps: compression@~1.2.2
    - deps: express-session@~1.9.3
    - deps: http-errors@~1.2.8
    - deps: serve-index@~1.5.3
    - deps: type-is@~1.5.4

3.18.4
======

  * deps: connect@2.27.4
    - deps: body-parser@~1.9.3
    - deps: compression@~1.2.1
    - deps: errorhandler@~1.2.3
    - deps: express-session@~1.9.2
    - deps: qs@2.3.3
    - deps: serve-favicon@~2.1.7
    - deps: serve-static@~1.5.1
    - deps: type-is@~1.5.3
  * deps: etag@~1.5.1
  * deps: proxy-addr@~1.0.4
    - deps: ipaddr.js@0.1.5

3.18.3
======

  * deps: connect@2.27.3
    - Correctly invoke async callback asynchronously
    - deps: csurf@~1.6.3

3.18.2
======

  * deps: connect@2.27.2
    - Fix handling of URLs containing `://` in the path
    - deps: body-parser@~1.9.2
    - deps: qs@2.3.2

3.18.1
======

  * Fix internal `utils.merge` deprecation warnings
  * deps: connect@2.27.1
    - deps: body-parser@~1.9.1
    - deps: express-session@~1.9.1
    - deps: finalhandler@0.3.2
    - deps: morgan@~1.4.1
    - deps: qs@2.3.0
    - deps: serve-static@~1.7.1
  * deps: send@0.10.1
    - deps: on-finished@~2.1.1

3.18.0
======

  * Use `content-disposition` module for `res.attachment`/`res.download`
    - Sends standards-compliant `Content-Disposition` header
    - Full Unicode support
  * Use `etag` module to generate `ETag` headers
  * deps: connect@2.27.0
    - Use `http-errors` module for creating errors
    - Use `utils-merge` module for merging objects
    - deps: body-parser@~1.9.0
    - deps: compression@~1.2.0
    - deps: connect-timeout@~1.4.0
    - deps: debug@~2.1.0
    - deps: depd@~1.0.0
    - deps: express-session@~1.9.0
    - deps: finalhandler@0.3.1
    - deps: method-override@~2.3.0
    - deps: morgan@~1.4.0
    - deps: response-time@~2.2.0
    - deps: serve-favicon@~2.1.6
    - deps: serve-index@~1.5.0
    - deps: serve-static@~1.7.0
  * deps: debug@~2.1.0
    - Implement `DEBUG_FD` env variable support
  * deps: depd@~1.0.0
  * deps: send@0.10.0
    - deps: debug@~2.1.0
    - deps: depd@~1.0.0
    - deps: etag@~1.5.0

3.17.8
======

  * deps: connect@2.26.6
    - deps: compression@~1.1.2
    - deps: csurf@~1.6.2
    - deps: errorhandler@~1.2.2

3.17.7
======

  * deps: connect@2.26.5
    - Fix accepting non-object arguments to `logger`
    - deps: serve-static@~1.6.4

3.17.6
======

  * deps: connect@2.26.4
    - deps: morgan@~1.3.2
    - deps: type-is@~1.5.2

3.17.5
======

  * deps: connect@2.26.3
    - deps: body-parser@~1.8.4
    - deps: serve-favicon@~2.1.5
    - deps: serve-static@~1.6.3
  * deps: proxy-addr@~1.0.3
    - Use `forwarded` npm module
  * deps: send@0.9.3
    - deps: etag@~1.4.0

3.17.4
======

  * deps: connect@2.26.2
    - deps: body-parser@~1.8.3
    - deps: qs@2.2.4

3.17.3
======

  * deps: proxy-addr@~1.0.2
    - Fix a global leak when multiple subnets are trusted
    - deps: ipaddr.js@0.1.3

3.17.2
======

  * Use `crc` instead of `buffer-crc32` for speed
  * deps: connect@2.26.1
    - deps: body-parser@~1.8.2
    - deps: depd@0.4.5
    - deps: express-session@~1.8.2
    - deps: morgan@~1.3.1
    - deps: serve-favicon@~2.1.3
    - deps: serve-static@~1.6.2
  * deps: depd@0.4.5
  * deps: send@0.9.2
    - deps: depd@0.4.5
    - deps: etag@~1.3.1
    - deps: range-parser@~1.0.2

3.17.1
======

  * Fix error in `req.subdomains` on empty host

3.17.0
======

  * Support `X-Forwarded-Host` in `req.subdomains`
  * Support IP address host in `req.subdomains`
  * deps: connect@2.26.0
    - deps: body-parser@~1.8.1
    - deps: compression@~1.1.0
    - deps: connect-timeout@~1.3.0
    - deps: cookie-parser@~1.3.3
    - deps: cookie-signature@1.0.5
    - deps: csurf@~1.6.1
    - deps: debug@~2.0.0
    - deps: errorhandler@~1.2.0
    - deps: express-session@~1.8.1
    - deps: finalhandler@0.2.0
    - deps: fresh@0.2.4
    - deps: media-typer@0.3.0
    - deps: method-override@~2.2.0
    - deps: morgan@~1.3.0
    - deps: qs@2.2.3
    - deps: serve-favicon@~2.1.3
    - deps: serve-index@~1.2.1
    - deps: serve-static@~1.6.1
    - deps: type-is@~1.5.1
    - deps: vhost@~3.0.0
  * deps: cookie-signature@1.0.5
  * deps: debug@~2.0.0
  * deps: fresh@0.2.4
  * deps: media-typer@0.3.0
    - Throw error when parameter format invalid on parse
  * deps: range-parser@~1.0.2
  * deps: send@0.9.1
    - Add `lastModified` option
    - Use `etag` to generate `ETag` header
    - deps: debug@~2.0.0
    - deps: fresh@0.2.4
  * deps: vary@~1.0.0
    - Accept valid `Vary` header string as `field`

3.16.10

  * deps: connect@2.25.10
    - deps: serve-static@~1.5.4
  * deps: send@0.8.5
    - Fix a path traversal issue when using `root`
    - Fix malicious path detection for empty string path

3.16.9
======

  * deps: connect@2.25.9
    - deps: body-parser@~1.6.7
    - deps: qs@2.2.2

3.16.8
======

  * deps: connect@2.25.8
    - deps: body-parser@~1.6.6
    - deps: csurf@~1.4.1
    - deps: qs@2.2.0

3.16.7
======

  * deps: connect@2.25.7
    - deps: body-parser@~1.6.5
    - deps: express-session@~1.7.6
    - deps: morgan@~1.2.3
    - deps: serve-static@~1.5.3
  * deps: send@0.8.3
    - deps: destroy@1.0.3
    - deps: on-finished@2.1.0

3.16.6
======

  * deps: connect@2.25.6
    - deps: body-parser@~1.6.4
    - deps: qs@1.2.2
    - deps: serve-static@~1.5.2
  * deps: send@0.8.2
    - Work around `fd` leak in Node.js 0.10 for `fs.ReadStream`

3.16.5
======

  * deps: connect@2.25.5
    - Fix backwards compatibility in `logger`

3.16.4
======

  * Fix original URL parsing in `res.location`
  * deps: connect@2.25.4
    - Fix `query` middleware breaking with argument
    - deps: body-parser@~1.6.3
    - deps: compression@~1.0.11
    - deps: connect-timeout@~1.2.2
    - deps: express-session@~1.7.5
    - deps: method-override@~2.1.3
    - deps: on-headers@~1.0.0
    - deps: parseurl@~1.3.0
    - deps: qs@1.2.1
    - deps: response-time@~2.0.1
    - deps: serve-index@~1.1.6
    - deps: serve-static@~1.5.1
  * deps: parseurl@~1.3.0

3.16.3
======

  * deps: connect@2.25.3
    - deps: multiparty@3.3.2

3.16.2
======

  * deps: connect@2.25.2
    - deps: body-parser@~1.6.2
    - deps: qs@1.2.0

3.16.1
======

  * deps: connect@2.25.1
    - deps: body-parser@~1.6.1
    - deps: qs@1.1.0

3.16.0
======

  * deps: connect@2.25.0
    - deps: body-parser@~1.6.0
    - deps: compression@~1.0.10
    - deps: csurf@~1.4.0
    - deps: express-session@~1.7.4
    - deps: qs@1.0.2
    - deps: serve-static@~1.5.0
  * deps: send@0.8.1
    - Add `extensions` option

3.15.3
======

  * fix `res.sendfile` regression for serving directory index files
  * deps: connect@2.24.3
    - deps: serve-index@~1.1.5
    - deps: serve-static@~1.4.4
  * deps: send@0.7.4
    - Fix incorrect 403 on Windows and Node.js 0.11
    - Fix serving index files without root dir

3.15.2
======

  * deps: connect@2.24.2
    - deps: body-parser@~1.5.2
    - deps: depd@0.4.4
    - deps: express-session@~1.7.2
    - deps: morgan@~1.2.2
    - deps: serve-static@~1.4.2
  * deps: depd@0.4.4
    - Work-around v8 generating empty stack traces
  * deps: send@0.7.2
    - deps: depd@0.4.4

3.15.1
======

  * deps: connect@2.24.1
    - deps: body-parser@~1.5.1
    - deps: depd@0.4.3
    - deps: express-session@~1.7.1
    - deps: morgan@~1.2.1
    - deps: serve-index@~1.1.4
    - deps: serve-static@~1.4.1
  * deps: depd@0.4.3
    - Fix exception when global `Error.stackTraceLimit` is too low
  * deps: send@0.7.1
    - deps: depd@0.4.3

3.15.0
======

  * Fix `req.protocol` for proxy-direct connections
  * Pass options from `res.sendfile` to `send`
  * deps: connect@2.24.0
    - deps: body-parser@~1.5.0
    - deps: compression@~1.0.9
    - deps: connect-timeout@~1.2.1
    - deps: debug@1.0.4
    - deps: depd@0.4.2
    - deps: express-session@~1.7.0
    - deps: finalhandler@0.1.0
    - deps: method-override@~2.1.2
    - deps: morgan@~1.2.0
    - deps: multiparty@3.3.1
    - deps: parseurl@~1.2.0
    - deps: serve-static@~1.4.0
  * deps: debug@1.0.4
  * deps: depd@0.4.2
    - Add `TRACE_DEPRECATION` environment variable
    - Remove non-standard grey color from color output
    - Support `--no-deprecation` argument
    - Support `--trace-deprecation` argument
  * deps: parseurl@~1.2.0
    - Cache URLs based on original value
    - Remove no-longer-needed URL mis-parse work-around
    - Simplify the "fast-path" `RegExp`
  * deps: send@0.7.0
    - Add `dotfiles` option
    - Cap `maxAge` value to 1 year
    - deps: debug@1.0.4
    - deps: depd@0.4.2

3.14.0
======

 * add explicit "Rosetta Flash JSONP abuse" protection
   - previous versions are not vulnerable; this is just explicit protection
 * deprecate `res.redirect(url, status)` -- use `res.redirect(status, url)` instead
 * fix `res.send(status, num)` to send `num` as json (not error)
 * remove unnecessary escaping when `res.jsonp` returns JSON response
 * deps: basic-auth@1.0.0
   - support empty password
   - support empty username
 * deps: connect@2.23.0
   - deps: debug@1.0.3
   - deps: express-session@~1.6.4
   - deps: method-override@~2.1.0
   - deps: parseurl@~1.1.3
   - deps: serve-static@~1.3.1
  * deps: debug@1.0.3
    - Add support for multiple wildcards in namespaces
  * deps: methods@1.1.0
    - add `CONNECT`
  * deps: parseurl@~1.1.3
    - faster parsing of href-only URLs

3.13.0
======

 * add deprecation message to `app.configure`
 * add deprecation message to `req.auth`
 * use `basic-auth` to parse `Authorization` header
 * deps: connect@2.22.0
   - deps: csurf@~1.3.0
   - deps: express-session@~1.6.1
   - deps: multiparty@3.3.0
   - deps: serve-static@~1.3.0
 * deps: send@0.5.0
   - Accept string for `maxage` (converted by `ms`)
   - Include link in default redirect response

3.12.1
======

 * deps: connect@2.21.1
   - deps: cookie-parser@1.3.2
   - deps: cookie-signature@1.0.4
   - deps: express-session@~1.5.2
   - deps: type-is@~1.3.2
 * deps: cookie-signature@1.0.4
   - fix for timing attacks

3.12.0
======

 * use `media-typer` to alter content-type charset
 * deps: connect@2.21.0
   - deprecate `connect(middleware)` -- use `app.use(middleware)` instead
   - deprecate `connect.createServer()` -- use `connect()` instead
   - fix `res.setHeader()` patch to work with get -> append -> set pattern
   - deps: compression@~1.0.8
   - deps: errorhandler@~1.1.1
   - deps: express-session@~1.5.0
   - deps: serve-index@~1.1.3

3.11.0
======

 * deprecate things with `depd` module
 * deps: buffer-crc32@0.2.3
 * deps: connect@2.20.2
   - deprecate `verify` option to `json` -- use `body-parser` npm module instead
   - deprecate `verify` option to `urlencoded` -- use `body-parser` npm module instead
   - deprecate things with `depd` module
   - use `finalhandler` for final response handling
   - use `media-typer` to parse `content-type` for charset
   - deps: body-parser@1.4.3
   - deps: connect-timeout@1.1.1
   - deps: cookie-parser@1.3.1
   - deps: csurf@1.2.2
   - deps: errorhandler@1.1.0
   - deps: express-session@1.4.0
   - deps: multiparty@3.2.9
   - deps: serve-index@1.1.2
   - deps: type-is@1.3.1
   - deps: vhost@2.0.0

3.10.5
======

 * deps: connect@2.19.6
   - deps: body-parser@1.3.1
   - deps: compression@1.0.7
   - deps: debug@1.0.2
   - deps: serve-index@1.1.1
   - deps: serve-static@1.2.3
 * deps: debug@1.0.2
 * deps: send@0.4.3
   - Do not throw uncatchable error on file open race condition
   - Use `escape-html` for HTML escaping
   - deps: debug@1.0.2
   - deps: finished@1.2.2
   - deps: fresh@0.2.2

3.10.4
======

 * deps: connect@2.19.5
   - fix "event emitter leak" warnings
   - deps: csurf@1.2.1
   - deps: debug@1.0.1
   - deps: serve-static@1.2.2
   - deps: type-is@1.2.1
 * deps: debug@1.0.1
 * deps: send@0.4.2
   - fix "event emitter leak" warnings
   - deps: finished@1.2.1
   - deps: debug@1.0.1

3.10.3
======

 * use `vary` module for `res.vary`
 * deps: connect@2.19.4
   - deps: errorhandler@1.0.2
   - deps: method-override@2.0.2
   - deps: serve-favicon@2.0.1
 * deps: debug@1.0.0

3.10.2
======

 * deps: connect@2.19.3
   - deps: compression@1.0.6

3.10.1
======

 * deps: connect@2.19.2
   - deps: compression@1.0.4
 * deps: proxy-addr@1.0.1

3.10.0
======

 * deps: connect@2.19.1
   - deprecate `methodOverride()` -- use `method-override` npm module instead
   - deps: body-parser@1.3.0
   - deps: method-override@2.0.1
   - deps: multiparty@3.2.8
   - deps: response-time@2.0.0
   - deps: serve-static@1.2.1
 * deps: methods@1.0.1
 * deps: send@0.4.1
   - Send `max-age` in `Cache-Control` in correct format

3.9.0
=====

 * custom etag control with `app.set('etag', val)`
   - `app.set('etag', function(body, encoding){ return '"etag"' })` custom etag generation
   - `app.set('etag', 'weak')` weak tag
   - `app.set('etag', 'strong')` strong etag
   - `app.set('etag', false)` turn off
   - `app.set('etag', true)` standard etag
 * Include ETag in HEAD requests
 * mark `res.send` ETag as weak and reduce collisions
 * update connect to 2.18.0
   - deps: compression@1.0.3
   - deps: serve-index@1.1.0
   - deps: serve-static@1.2.0
 * update send to 0.4.0
   - Calculate ETag with md5 for reduced collisions
   - Ignore stream errors after request ends
   - deps: debug@0.8.1

3.8.1
=====

 * update connect to 2.17.3
   - deps: body-parser@1.2.2
   - deps: express-session@1.2.1
   - deps: method-override@1.0.2

3.8.0
=====

 * keep previous `Content-Type` for `res.jsonp`
 * set proper `charset` in `Content-Type` for `res.send`
 * update connect to 2.17.1
   - fix `res.charset` appending charset when `content-type` has one
   - deps: express-session@1.2.0
   - deps: morgan@1.1.1
   - deps: serve-index@1.0.3

3.7.0
=====

 * proper proxy trust with `app.set('trust proxy', trust)`
   - `app.set('trust proxy', 1)` trust first hop
   - `app.set('trust proxy', 'loopback')` trust loopback addresses
   - `app.set('trust proxy', '10.0.0.1')` trust single IP
   - `app.set('trust proxy', '10.0.0.1/16')` trust subnet
   - `app.set('trust proxy', '10.0.0.1, 10.0.0.2')` trust list
   - `app.set('trust proxy', false)` turn off
   - `app.set('trust proxy', true)` trust everything
 * update connect to 2.16.2
   - deprecate `res.headerSent` -- use `res.headersSent`
   - deprecate `res.on("header")` -- use on-headers module instead
   - fix edge-case in `res.appendHeader` that would append in wrong order
   - json: use body-parser
   - urlencoded: use body-parser
   - dep: bytes@1.0.0
   - dep: cookie-parser@1.1.0
   - dep: csurf@1.2.0
   - dep: express-session@1.1.0
   - dep: method-override@1.0.1

3.6.0
=====

 * deprecate `app.del()` -- use `app.delete()` instead
 * deprecate `res.json(obj, status)` -- use `res.json(status, obj)` instead
   - the edge-case `res.json(status, num)` requires `res.status(status).json(num)`
 * deprecate `res.jsonp(obj, status)` -- use `res.jsonp(status, obj)` instead
   - the edge-case `res.jsonp(status, num)` requires `res.status(status).jsonp(num)`
 * support PURGE method
   - add `app.purge`
   - add `router.purge`
   - include PURGE in `app.all`
 * update connect to 2.15.0
   * Add `res.appendHeader`
   * Call error stack even when response has been sent
   * Patch `res.headerSent` to return Boolean
   * Patch `res.headersSent` for node.js 0.8
   * Prevent default 404 handler after response sent
   * dep: compression@1.0.2
   * dep: connect-timeout@1.1.0
   * dep: debug@^0.8.0
   * dep: errorhandler@1.0.1
   * dep: express-session@1.0.4
   * dep: morgan@1.0.1
   * dep: serve-favicon@2.0.0
   * dep: serve-index@1.0.2
 * update debug to 0.8.0
   * add `enable()` method
   * change from stderr to stdout
 * update methods to 1.0.0
   - add PURGE
 * update mkdirp to 0.5.0

3.5.3
=====

 * fix `req.host` for IPv6 literals
 * fix `res.jsonp` error if callback param is object

3.5.2
=====

 * update connect to 2.14.5
 * update cookie to 0.1.2
 * update mkdirp to 0.4.0
 * update send to 0.3.0

3.5.1
=====

 * pin less-middleware in generated app

3.5.0
=====

 * bump deps

3.4.8
=====

 * prevent incorrect automatic OPTIONS responses #1868 @dpatti
 * update binary and examples for jade 1.0 #1876 @yossi, #1877 @reqshark, #1892 @matheusazzi
 * throw 400 in case of malformed paths @rlidwka

3.4.7
=====

 * update connect

3.4.6
=====

 * update connect (raw-body)

3.4.5
=====

 * update connect
 * res.location: remove leading ./ #1802 @kapouer
 * res.redirect: fix `res.redirect('toString') #1829 @michaelficarra
 * res.send: always send ETag when content-length > 0
 * router: add Router.all() method

3.4.4
=====

 * update connect
 * update supertest
 * update methods
 * express(1): replace bodyParser() with urlencoded() and json() #1795 @chirag04

3.4.3
=====

 * update connect

3.4.2
=====

 * update connect
 * downgrade commander

3.4.1
=====

 * update connect
 * update commander
 * jsonp: check if callback is a function
 * router: wrap encodeURIComponent in a try/catch #1735 (@lxe)
 * res.format: now includes charset @1747 (@sorribas)
 * res.links: allow multiple calls @1746 (@sorribas)

3.4.0
=====

 * add res.vary(). Closes #1682
 * update connect

3.3.8
=====

 * update connect

3.3.7
=====

 * update connect

3.3.6
=====

 * Revert "remove charset from json responses. Closes #1631" (causes issues in some clients)
 * add: req.accepts take an argument list

3.3.4
=====

 * update send and connect

3.3.3
=====

 * update connect

3.3.2
=====

 * update connect
 * update send
 * remove .version export

3.3.1
=====

 * update connect

3.3.0
=====

 * update connect
 * add support for multiple X-Forwarded-Proto values. Closes #1646
 * change: remove charset from json responses. Closes #1631
 * change: return actual booleans from req.accept* functions
 * fix jsonp callback array throw

3.2.6
=====

 * update connect

3.2.5
=====

 * update connect
 * update node-cookie
 * add: throw a meaningful error when there is no default engine
 * change generation of ETags with res.send() to GET requests only. Closes #1619

3.2.4
=====

  * fix `req.subdomains` when no Host is present
  * fix `req.host` when no Host is present, return undefined

3.2.3
=====

  * update connect / qs

3.2.2
=====

  * update qs

3.2.1
=====

  * add app.VERB() paths array deprecation warning
  * update connect
  * update qs and remove all ~ semver crap
  * fix: accept number as value of Signed Cookie

3.2.0
=====

  * add "view" constructor setting to override view behaviour
  * add req.acceptsEncoding(name)
  * add req.acceptedEncodings
  * revert cookie signature change causing session race conditions
  * fix sorting of Accept values of the same quality

3.1.2
=====

  * add support for custom Accept parameters
  * update cookie-signature

3.1.1
=====

  * add X-Forwarded-Host support to `req.host`
  * fix relative redirects
  * update mkdirp
  * update buffer-crc32
  * remove legacy app.configure() method from app template.

3.1.0
=====

  * add support for leading "." in "view engine" setting
  * add array support to `res.set()`
  * add node 0.8.x to travis.yml
  * add "subdomain offset" setting for tweaking `req.subdomains`
  * add `res.location(url)` implementing `res.redirect()`-like setting of Location
  * use app.get() for x-powered-by setting for inheritance
  * fix colons in passwords for `req.auth`

3.0.6
=====

  * add http verb methods to Router
  * update connect
  * fix mangling of the `res.cookie()` options object
  * fix jsonp whitespace escape. Closes #1132

3.0.5
=====

  * add throwing when a non-function is passed to a route
  * fix: explicitly remove Transfer-Encoding header from 204 and 304 responses
  * revert "add 'etag' option"

3.0.4
=====

  * add 'etag' option to disable `res.send()` Etags
  * add escaping of urls in text/plain in `res.redirect()`
    for old browsers interpreting as html
  * change crc32 module for a more liberal license
  * update connect

3.0.3
=====

  * update connect
  * update cookie module
  * fix cookie max-age

3.0.2
=====

  * add OPTIONS to cors example. Closes #1398
  * fix route chaining regression. Closes #1397

3.0.1
=====

  * update connect

3.0.0
=====

  * add `make clean`
  * add "Basic" check to req.auth
  * add `req.auth` test coverage
  * add cb && cb(payload) to `res.jsonp()`. Closes #1374
  * add backwards compat for `res.redirect()` status. Closes #1336
  * add support for `res.json()` to retain previously defined Content-Types. Closes #1349
  * update connect
  * change `res.redirect()` to utilize a pathname-relative Location again. Closes #1382
  * remove non-primitive string support for `res.send()`
  * fix view-locals example. Closes #1370
  * fix route-separation example

3.0.0rc5
========

  * update connect
  * add redis search example
  * add static-files example
  * add "x-powered-by" setting (`app.disable('x-powered-by')`)
  * add "application/octet-stream" redirect Accept test case. Closes #1317

3.0.0rc4
========

  * add `res.jsonp()`. Closes #1307
  * add "verbose errors" option to error-pages example
  * add another route example to express(1) so people are not so confused
  * add redis online user activity tracking example
  * update connect dep
  * fix etag quoting. Closes #1310
  * fix error-pages 404 status
  * fix jsonp callback char restrictions
  * remove old OPTIONS default response

3.0.0rc3
========

  * update connect dep
  * fix signed cookies to work with `connect.cookieParser()` ("s:" prefix was missing) [tnydwrds]
  * fix `res.render()` clobbering of "locals"

3.0.0rc2
========

  * add CORS example
  * update connect dep
  * deprecate `.createServer()` & remove old stale examples
  * fix: escape `res.redirect()` link
  * fix vhost example

3.0.0rc1
========

  * add more examples to view-locals
  * add scheme-relative redirects (`res.redirect("//foo.com")`) support
  * update cookie dep
  * update connect dep
  * update send dep
  * fix `express(1)` -h flag, use -H for hogan. Closes #1245
  * fix `res.sendfile()` socket error handling regression

3.0.0beta7
==========

  * update connect dep for `send()` root normalization regression

3.0.0beta6
==========

  * add `err.view` property for view errors. Closes #1226
  * add "jsonp callback name" setting
  * add support for "/foo/:bar*" non-greedy matches
  * change `res.sendfile()` to use `send()` module
  * change `res.send` to use "response-send" module
  * remove `app.locals.use` and `res.locals.use`, use regular middleware

3.0.0beta5
==========

  * add "make check" support
  * add route-map example
  * add `res.json(obj, status)` support back for BC
  * add "methods" dep, remove internal methods module
  * update connect dep
  * update auth example to utilize cores pbkdf2
  * updated tests to use "supertest"

3.0.0beta4
==========

  * Added `req.auth`
  * Added `req.range(size)`
  * Added `res.links(obj)`
  * Added `res.send(body, status)` support back for backwards compat
  * Added `.default()` support to `res.format()`
  * Added 2xx / 304 check to `req.fresh`
  * Revert "Added + support to the router"
  * Fixed `res.send()` freshness check, respect res.statusCode

3.0.0beta3
==========

  * Added hogan `--hjs` to express(1) [nullfirm]
  * Added another example to content-negotiation
  * Added `fresh` dep
  * Changed: `res.send()` always checks freshness
  * Fixed: expose connects mime module. Closes #1165

3.0.0beta2
==========

  * Added `+` support to the router
  * Added `req.host`
  * Changed `req.param()` to check route first
  * Update connect dep

3.0.0beta1
==========

  * Added `res.format()` callback to override default 406 behaviour
  * Fixed `res.redirect()` 406. Closes #1154

3.0.0alpha5
===========

  * Added `req.ip`
  * Added `{ signed: true }` option to `res.cookie()`
  * Removed `res.signedCookie()`
  * Changed: dont reverse `req.ips`
  * Fixed "trust proxy" setting check for `req.ips`

3.0.0alpha4
===========

  * Added: allow `[]` in jsonp callback. Closes #1128
  * Added `PORT` env var support in generated template. Closes #1118 [benatkin]
  * Updated: connect 2.2.2

3.0.0alpha3
===========

  * Added public `app.routes`. Closes #887
  * Added _view-locals_ example
  * Added _mvc_ example
  * Added `res.locals.use()`. Closes #1120
  * Added conditional-GET support to `res.send()`
  * Added: coerce `res.set()` values to strings
  * Changed: moved `static()` in generated apps below router
  * Changed: `res.send()` only set ETag when not previously set
  * Changed connect 2.2.1 dep
  * Changed: `make test` now runs unit / acceptance tests
  * Fixed req/res proto inheritance

3.0.0alpha2
===========

  * Added `make benchmark` back
  * Added `res.send()` support for `String` objects
  * Added client-side data exposing example
  * Added `res.header()` and `req.header()` aliases for BC
  * Added `express.createServer()` for BC
  * Perf: memoize parsed urls
  * Perf: connect 2.2.0 dep
  * Changed: make `expressInit()` middleware self-aware
  * Fixed: use app.get() for all core settings
  * Fixed redis session example
  * Fixed session example. Closes #1105
  * Fixed generated express dep. Closes #1078

3.0.0alpha1
===========

  * Added `app.locals.use(callback)`
  * Added `app.locals` object
  * Added `app.locals(obj)`
  * Added `res.locals` object
  * Added `res.locals(obj)`
  * Added `res.format()` for content-negotiation
  * Added `app.engine()`
  * Added `res.cookie()` JSON cookie support
  * Added "trust proxy" setting
  * Added `req.subdomains`
  * Added `req.protocol`
  * Added `req.secure`
  * Added `req.path`
  * Added `req.ips`
  * Added `req.fresh`
  * Added `req.stale`
  * Added comma-delimited / array support for `req.accepts()`
  * Added debug instrumentation
  * Added `res.set(obj)`
  * Added `res.set(field, value)`
  * Added `res.get(field)`
  * Added `app.get(setting)`. Closes #842
  * Added `req.acceptsLanguage()`
  * Added `req.acceptsCharset()`
  * Added `req.accepted`
  * Added `req.acceptedLanguages`
  * Added `req.acceptedCharsets`
  * Added "json replacer" setting
  * Added "json spaces" setting
  * Added X-Forwarded-Proto support to `res.redirect()`. Closes #92
  * Added `--less` support to express(1)
  * Added `express.response` prototype
  * Added `express.request` prototype
  * Added `express.application` prototype
  * Added `app.path()`
  * Added `app.render()`
  * Added `res.type()` to replace `res.contentType()`
  * Changed: `res.redirect()` to add relative support
  * Changed: enable "jsonp callback" by default
  * Changed: renamed "case sensitive routes" to "case sensitive routing"
  * Rewrite of all tests with mocha
  * Removed "root" setting
  * Removed `res.redirect('home')` support
  * Removed `req.notify()`
  * Removed `app.register()`
  * Removed `app.redirect()`
  * Removed `app.is()`
  * Removed `app.helpers()`
  * Removed `app.dynamicHelpers()`
  * Fixed `res.sendfile()` with non-GET. Closes #723
  * Fixed express(1) public dir for windows. Closes #866

2.5.9
=====

  * Added support for PURGE request method [pbuyle]
  * Fixed `express(1)` generated app `app.address()` before `listening` [mmalecki]

2.5.8
=====

  * Update mkdirp dep. Closes #991

2.5.7
=====

  * Fixed `app.all` duplicate DELETE requests [mscdex]

2.5.6
=====

  * Updated hamljs dev dep. Closes #953

2.5.5
=====

  * Fixed: set `filename` on cached templates [matthewleon]

2.5.4
=====

  * Fixed `express(1)` eol on 0.4.x. Closes #947

2.5.3
=====

  * Fixed `req.is()` when a charset is present

2.5.2
=====

  * Fixed: express(1) LF -> CRLF for windows

2.5.1
=====

  * Changed: updated connect to 1.8.x
  * Removed sass.js support from express(1)

2.5.0
=====

  * Added ./routes dir for generated app by default
  * Added npm install reminder to express(1) app gen
  * Added 0.5.x support
  * Removed `make test-cov` since it wont work with node 0.5.x
  * Fixed express(1) public dir for windows. Closes #866

2.4.7
=====

  * Added mkdirp to express(1). Closes #795
  * Added simple _json-config_ example
  * Added  shorthand for the parsed request's pathname via `req.path`
  * Changed connect dep to 1.7.x to fix npm issue...
  * Fixed `res.redirect()` __HEAD__ support. [reported by xerox]
  * Fixed `req.flash()`, only escape args
  * Fixed absolute path checking on windows. Closes #829 [reported by andrewpmckenzie]

2.4.6
=====

  * Fixed multiple param callback regression. Closes #824 [reported by TroyGoode]

2.4.5
=====

  * Added support for routes to handle errors. Closes #809
  * Added `app.routes.all()`. Closes #803
  * Added "basepath" setting to work in conjunction with reverse proxies etc.
  * Refactored `Route` to use a single array of callbacks
  * Added support for multiple callbacks for `app.param()`. Closes #801
Closes #805
  * Changed: removed .call(self) for route callbacks
  * Dependency: `qs >= 0.3.1`
  * Fixed `res.redirect()` on windows due to `join()` usage. Closes #808

2.4.4
=====

  * Fixed `res.header()` intention of a set, even when `undefined`
  * Fixed `*`, value no longer required
  * Fixed `res.send(204)` support. Closes #771

2.4.3
=====

  * Added docs for `status` option special-case. Closes #739
  * Fixed `options.filename`, exposing the view path to template engines

2.4.2.
======

  * Revert "removed jsonp stripping" for XSS

2.4.1
=====

  * Added `res.json()` JSONP support. Closes #737
  * Added _extending-templates_ example. Closes #730
  * Added "strict routing" setting for trailing slashes
  * Added support for multiple envs in `app.configure()` calls. Closes #735
  * Changed: `res.send()` using `res.json()`
  * Changed: when cookie `path === null` don't default it
  * Changed; default cookie path to "home" setting. Closes #731
  * Removed _pids/logs_ creation from express(1)

2.4.0
=====

  * Added chainable `res.status(code)`
  * Added `res.json()`, an explicit version of `res.send(obj)`
  * Added simple web-service example

2.3.12
======

  * \#express is now on freenode! come join!
  * Added `req.get(field, param)`
  * Added links to Japanese documentation, thanks @hideyukisaito!
  * Added; the `express(1)` generated app outputs the env
  * Added `content-negotiation` example
  * Dependency: connect >= 1.5.1 < 2.0.0
  * Fixed view layout bug. Closes #720
  * Fixed; ignore body on 304. Closes #701

2.3.11
======

  * Added `npm test`
  * Removed generation of dummy test file from `express(1)`
  * Fixed; `express(1)` adds express as a dep
  * Fixed; prune on `prepublish`

2.3.10
======

  * Added `req.route`, exposing the current route
  * Added _package.json_ generation support to `express(1)`
  * Fixed call to `app.param()` function for optional params. Closes #682

2.3.9
=====

  * Fixed bug-ish with `../' in `res.partial()` calls

2.3.8
=====

  * Fixed `app.options()`

2.3.7
=====

  * Added route `Collection`, ex: `app.get('/user/:id').remove();`
  * Added support for `app.param(fn)` to define param logic
  * Removed `app.param()` support for callback with return value
  * Removed module.parent check from express(1) generated app. Closes #670
  * Refactored router. Closes #639

2.3.6
=====

  * Changed; using devDependencies instead of git submodules
  * Fixed redis session example
  * Fixed markdown example
  * Fixed view caching, should not be enabled in development

2.3.5
=====

  * Added export `.view` as alias for `.View`

2.3.4
=====

  * Added `./examples/say`
  * Fixed `res.sendfile()` bug preventing the transfer of files with spaces

2.3.3
=====

  * Added "case sensitive routes" option.
  * Changed; split methods supported per rfc [slaskis]
  * Fixed route-specific middleware when using the same callback function several times

2.3.2
=====

  * Fixed view hints

2.3.1
=====

  * Added `app.match()` as `app.match.all()`
  * Added `app.lookup()` as `app.lookup.all()`
  * Added `app.remove()` for `app.remove.all()`
  * Added `app.remove.VERB()`
  * Fixed template caching collision issue. Closes #644
  * Moved router over from connect and started refactor

2.3.0
=====

  * Added options support to `res.clearCookie()`
  * Added `res.helpers()` as alias of `res.locals()`
  * Added; json defaults to UTF-8 with `res.send()`. Closes #632. [Daniel   * Dependency `connect >= 1.4.0`
  * Changed; auto set Content-Type in res.attachment [Aaron Heckmann]
  * Renamed "cache views" to "view cache". Closes #628
  * Fixed caching of views when using several apps. Closes #637
  * Fixed gotcha invoking `app.param()` callbacks once per route middleware.
Closes #638
  * Fixed partial lookup precedence. Closes #631
Shaw]

2.2.2
=====

  * Added second callback support for `res.download()` connection errors
  * Fixed `filename` option passing to template engine

2.2.1
=====

  * Added `layout(path)` helper to change the layout within a view. Closes #610
  * Fixed `partial()` collection object support.
    Previously only anything with `.length` would work.
    When `.length` is present one must still be aware of holes,
    however now `{ collection: {foo: 'bar'}}` is valid, exposes
    `keyInCollection` and `keysInCollection`.

  * Performance improved with better view caching
  * Removed `request` and `response` locals
  * Changed; errorHandler page title is now `Express` instead of `Connect`

2.2.0
=====

  * Added `app.lookup.VERB()`, ex `app.lookup.put('/user/:id')`. Closes #606
  * Added `app.match.VERB()`, ex `app.match.put('/user/12')`. Closes #606
  * Added `app.VERB(path)` as alias of `app.lookup.VERB()`.
  * Dependency `connect >= 1.2.0`

2.1.1
=====

  * Added; expose `err.view` object when failing to locate a view
  * Fixed `res.partial()` call `next(err)` when no callback is given [reported by aheckmann]
  * Fixed; `res.send(undefined)` responds with 204 [aheckmann]

2.1.0
=====

  * Added `<root>/_?<name>` partial lookup support. Closes #447
  * Added `request`, `response`, and `app` local variables
  * Added `settings` local variable, containing the app's settings
  * Added `req.flash()` exception if `req.session` is not available
  * Added `res.send(bool)` support (json response)
  * Fixed stylus example for latest version
  * Fixed; wrap try/catch around `res.render()`

2.0.0
=====

  * Fixed up index view path alternative.
  * Changed; `res.locals()` without object returns the locals

2.0.0rc3
========

  * Added `res.locals(obj)` to compliment `res.local(key, val)`
  * Added `res.partial()` callback support
  * Fixed recursive error reporting issue in `res.render()`

2.0.0rc2
========

  * Changed; `partial()` "locals" are now optional
  * Fixed `SlowBuffer` support. Closes #584 [reported by tyrda01]
  * Fixed .filename view engine option [reported by drudge]
  * Fixed blog example
  * Fixed `{req,res}.app` reference when mounting [Ben Weaver]

2.0.0rc

  * Fixed; expose `HTTPSServer` constructor
  * Fixed express(1) default test charset. Closes #579 [reported by secoif]
  * Fixed; default charset to utf-8 instead of utf8 for lame IE [reported by NickP]

2.0.0beta3
==========

  * Added support for `res.contentType()` literal
    The original `res.contentType('.json')`,
    `res.contentType('application/json')`, and `res.contentType('json')`
    will work now.
  * Added `res.render()` status option support back
  * Added charset option for `res.render()`
  * Added `.charset` support (via connect 1.0.4)
  * Added view resolution hints when in development and a lookup fails
  * Added layout lookup support relative to the page view.
    For example while rendering `./views/user/index.jade` if you create
    `./views/user/layout.jade` it will be used in favour of the root layout.
  * Fixed `res.redirect()`. RFC states absolute url [reported by unlink]
  * Fixed; default `res.send()` string charset to utf8
  * Removed `Partial` constructor (not currently used)

2.0.0beta2
==========

  * Added res.render() `.locals` support back to aid in migration process
  * Fixed flash example

2.0.0beta
=========

  * Added HTTPS support
  * Added `res.cookie()` maxAge support
  * Added `req.header()` _Referrer_ / _Referer_ special-case, either works
  * Added mount support for `res.redirect()`, now respects the mount-point
  * Added `union()` util, taking place of `merge(clone())` combo
  * Added stylus support to express(1) generated app
  * Added secret to session middleware used in examples and generated app
  * Added `res.local(name, val)` for progressive view locals
  * Added default param support to `req.param(name, default)`
  * Added `app.disabled()` and `app.enabled()`
  * Added `app.register()` support for omitting leading ".", either works
  * Added `res.partial()`, using the same interface as `partial()` within a view. Closes #539
  * Added `app.param()` to map route params to async/sync logic
  * Added; aliased `app.helpers()` as `app.locals()`. Closes #481
  * Added extname with no leading "." support to `res.contentType()`
  * Added `cache views` setting, defaulting to enabled in "production" env
  * Added index file partial resolution, eg: partial('user') may try _views/user/index.jade_.
  * Added `req.accepts()` support for extensions
  * Changed; `res.download()` and `res.sendfile()` now utilize Connect's
    static file server `connect.static.send()`.
  * Changed; replaced `connect.utils.mime()` with npm _mime_ module
  * Changed; allow `req.query` to be pre-defined (via middleware or other parent
  * Changed view partial resolution, now relative to parent view
  * Changed view engine signature. no longer `engine.render(str, options, callback)`, now `engine.compile(str, options) -> Function`, the returned function accepts `fn(locals)`.
  * Fixed `req.param()` bug returning Array.prototype methods. Closes #552
  * Fixed; using `Stream#pipe()` instead of `sys.pump()` in `res.sendfile()`
  * Fixed; using _qs_ module instead of _querystring_
  * Fixed; strip unsafe chars from jsonp callbacks
  * Removed "stream threshold" setting

1.0.8
=====

  * Allow `req.query` to be pre-defined (via middleware or other parent app)
  * "connect": ">= 0.5.0 < 1.0.0". Closes #547
  * Removed the long deprecated __EXPRESS_ENV__ support

1.0.7
=====

  * Fixed `render()` setting inheritance.
    Mounted apps would not inherit "view engine"

1.0.6
=====

  * Fixed `view engine` setting bug when period is in dirname

1.0.5
=====

  * Added secret to generated app `session()` call

1.0.4
=====

  * Added `qs` dependency to _package.json_
  * Fixed namespaced `require()`s for latest connect support

1.0.3
=====

  * Remove unsafe characters from JSONP callback names [Ryan Grove]

1.0.2
=====

  * Removed nested require, using `connect.router`

1.0.1
=====

  * Fixed for middleware stacked via `createServer()`
    previously the `foo` middleware passed to `createServer(foo)`
    would not have access to Express methods such as `res.send()`
    or props like `req.query` etc.

1.0.0
=====

  * Added; deduce partial object names from the last segment.
    For example by default `partial('forum/post', postObject)` will
    give you the _post_ object, providing a meaningful default.
  * Added http status code string representation to `res.redirect()` body
  * Added; `res.redirect()` supporting _text/plain_ and _text/html_ via __Accept__.
  * Added `req.is()` to aid in content negotiation
  * Added partial local inheritance [suggested by masylum]. Closes #102
    providing access to parent template locals.
  * Added _-s, --session[s]_ flag to express(1) to add session related middleware
  * Added _--template_ flag to express(1) to specify the
    template engine to use.
  * Added _--css_ flag to express(1) to specify the
    stylesheet engine to use (or just plain css by default).
  * Added `app.all()` support [thanks aheckmann]
  * Added partial direct object support.
    You may now `partial('user', user)` providing the "user" local,
    vs previously `partial('user', { object: user })`.
  * Added _route-separation_ example since many people question ways
    to do this with CommonJS modules. Also view the _blog_ example for
    an alternative.
  * Performance; caching view path derived partial object names
  * Fixed partial local inheritance precedence. [reported by Nick Poulden] Closes #454
  * Fixed jsonp support; _text/javascript_ as per mailinglist discussion

1.0.0rc4
========

  * Added _NODE_ENV_ support, _EXPRESS_ENV_ is deprecated and will be removed in 1.0.0
  * Added route-middleware support (very helpful, see the [docs](http://expressjs.com/guide.html#Route-Middleware))
  * Added _jsonp callback_ setting to enable/disable jsonp autowrapping [Dav Glass]
  * Added callback query check on response.send to autowrap JSON objects for simple webservice implementations [Dav Glass]
  * Added `partial()` support for array-like collections. Closes #434
  * Added support for swappable querystring parsers
  * Added session usage docs. Closes #443
  * Added dynamic helper caching. Closes #439 [suggested by maritz]
  * Added authentication example
  * Added basic Range support to `res.sendfile()` (and `res.download()` etc)
  * Changed; `express(1)` generated app using 2 spaces instead of 4
  * Default env to "development" again [aheckmann]
  * Removed _context_ option is no more, use "scope"
  * Fixed; exposing _./support_ libs to examples so they can run without installs
  * Fixed mvc example

1.0.0rc3
========

  * Added confirmation for `express(1)` app generation. Closes #391
  * Added extending of flash formatters via `app.flashFormatters`
  * Added flash formatter support. Closes #411
  * Added streaming support to `res.sendfile()` using `sys.pump()` when >= "stream threshold"
  * Added _stream threshold_ setting for `res.sendfile()`
  * Added `res.send()` __HEAD__ support
  * Added `res.clearCookie()`
  * Added `res.cookie()`
  * Added `res.render()` headers option
  * Added `res.redirect()` response bodies
  * Added `res.render()` status option support. Closes #425 [thanks aheckmann]
  * Fixed `res.sendfile()` responding with 403 on malicious path
  * Fixed `res.download()` bug; when an error occurs remove _Content-Disposition_
  * Fixed; mounted apps settings now inherit from parent app [aheckmann]
  * Fixed; stripping Content-Length / Content-Type when 204
  * Fixed `res.send()` 204. Closes #419
  * Fixed multiple _Set-Cookie_ headers via `res.header()`. Closes #402
  * Fixed bug messing with error handlers when `listenFD()` is called instead of `listen()`. [thanks guillermo]


1.0.0rc2
========

  * Added `app.register()` for template engine mapping. Closes #390
  * Added `res.render()` callback support as second argument (no options)
  * Added callback support to `res.download()`
  * Added callback support for `res.sendfile()`
  * Added support for middleware access via `express.middlewareName()` vs `connect.middlewareName()`
  * Added "partials" setting to docs
  * Added default expresso tests to `express(1)` generated app. Closes #384
  * Fixed `res.sendfile()` error handling, defer via `next()`
  * Fixed `res.render()` callback when a layout is used [thanks guillermo]
  * Fixed; `make install` creating ~/.node_libraries when not present
  * Fixed issue preventing error handlers from being defined anywhere. Closes #387

1.0.0rc

  * Added mounted hook. Closes #369
  * Added connect dependency to _package.json_

  * Removed "reload views" setting and support code
    development env never caches, production always caches.

  * Removed _param_ in route callbacks, signature is now
    simply (req, res, next), previously (req, res, params, next).
    Use _req.params_ for path captures, _req.query_ for GET params.

  * Fixed "home" setting
  * Fixed middleware/router precedence issue. Closes #366
  * Fixed; _configure()_ callbacks called immediately. Closes #368

1.0.0beta2
==========

  * Added more examples
  * Added; exporting `Server` constructor
  * Added `Server#helpers()` for view locals
  * Added `Server#dynamicHelpers()` for dynamic view locals. Closes #349
  * Added support for absolute view paths
  * Added; _home_ setting defaults to `Server#route` for mounted apps. Closes #363
  * Added Guillermo Rauch to the contributor list
  * Added support for "as" for non-collection partials. Closes #341
  * Fixed _install.sh_, ensuring _~/.node_libraries_ exists. Closes #362 [thanks jf]
  * Fixed `res.render()` exceptions, now passed to `next()` when no callback is given [thanks guillermo]
  * Fixed instanceof `Array` checks, now `Array.isArray()`
  * Fixed express(1) expansion of public dirs. Closes #348
  * Fixed middleware precedence. Closes #345
  * Fixed view watcher, now async [thanks aheckmann]

1.0.0beta
=========

  * Re-write
    - much faster
    - much lighter
    - Check [ExpressJS.com](http://expressjs.com) for migration guide and updated docs

0.14.0
======

  * Utilize relative requires
  * Added Static bufferSize option [aheckmann]
  * Fixed caching of view and partial subdirectories [aheckmann]
  * Fixed mime.type() comments now that ".ext" is not supported
  * Updated haml submodule
  * Updated class submodule
  * Removed bin/express

0.13.0
======

  * Added node v0.1.97 compatibility
  * Added support for deleting cookies via Request#cookie('key', null)
  * Updated haml submodule
  * Fixed not-found page, now using charset utf-8
  * Fixed show-exceptions page, now using charset utf-8
  * Fixed view support due to fs.readFile Buffers
  * Changed; mime.type() no longer accepts ".type" due to node extname() changes

0.12.0
======

  * Added node v0.1.96 compatibility
  * Added view `helpers` export which act as additional local variables
  * Updated haml submodule
  * Changed ETag; removed inode, modified time only
  * Fixed LF to CRLF for setting multiple cookies
  * Fixed cookie compilation; values are now urlencoded
  * Fixed cookies parsing; accepts quoted values and url escaped cookies

0.11.0
======

  * Added support for layouts using different engines
    - this.render('page.html.haml', { layout: 'super-cool-layout.html.ejs' })
    - this.render('page.html.haml', { layout: 'foo' }) // assumes 'foo.html.haml'
    - this.render('page.html.haml', { layout: false }) // no layout
  * Updated ext submodule
  * Updated haml submodule
  * Fixed EJS partial support by passing along the context. Issue #307

0.10.1
======

  * Fixed binary uploads.

0.10.0
======

  * Added charset support via Request#charset (automatically assigned to 'UTF-8' when respond()'s
    encoding is set to 'utf8' or 'utf-8').
  * Added "encoding" option to Request#render(). Closes #299
  * Added "dump exceptions" setting, which is enabled by default.
  * Added simple ejs template engine support
  * Added error response support for text/plain, application/json. Closes #297
  * Added callback function param to Request#error()
  * Added Request#sendHead()
  * Added Request#stream()
  * Added support for Request#respond(304, null) for empty response bodies
  * Added ETag support to Request#sendfile()
  * Added options to Request#sendfile(), passed to fs.createReadStream()
  * Added filename arg to Request#download()
  * Performance enhanced due to pre-reversing plugins so that plugins.reverse() is not called on each request
  * Performance enhanced by preventing several calls to toLowerCase() in Router#match()
  * Changed; Request#sendfile() now streams
  * Changed; Renamed Request#halt() to Request#respond(). Closes #289
  * Changed; Using sys.inspect() instead of JSON.encode() for error output
  * Changed; run() returns the http.Server instance. Closes #298
  * Changed; Defaulting Server#host to null (INADDR_ANY)
  * Changed; Logger "common" format scale of 0.4f
  * Removed Logger "request" format
  * Fixed; Catching ENOENT in view caching, preventing error when "views/partials" is not found
  * Fixed several issues with http client
  * Fixed Logger Content-Length output
  * Fixed bug preventing Opera from retaining the generated session id. Closes #292

0.9.0
=====

  * Added DSL level error() route support
  * Added DSL level notFound() route support
  * Added Request#error()
  * Added Request#notFound()
  * Added Request#render() callback function. Closes #258
  * Added "max upload size" setting
  * Added "magic" variables to collection partials (\_\_index\_\_, \_\_length\_\_, \_\_isFirst\_\_, \_\_isLast\_\_). Closes #254
  * Added [haml.js](http://github.com/visionmedia/haml.js) submodule; removed haml-js
  * Added callback function support to Request#halt() as 3rd/4th arg
  * Added preprocessing of route param wildcards using param(). Closes #251
  * Added view partial support (with collections etc.)
  * Fixed bug preventing falsey params (such as ?page=0). Closes #286
  * Fixed setting of multiple cookies. Closes #199
  * Changed; view naming convention is now NAME.TYPE.ENGINE (for example page.html.haml)
  * Changed; session cookie is now httpOnly
  * Changed; Request is no longer global
  * Changed; Event is no longer global
  * Changed; "sys" module is no longer global
  * Changed; moved Request#download to Static plugin where it belongs
  * Changed; Request instance created before body parsing. Closes #262
  * Changed; Pre-caching views in memory when "cache view contents" is enabled. Closes #253
  * Changed; Pre-caching view partials in memory when "cache view partials" is enabled
  * Updated support to node --version 0.1.90
  * Updated dependencies
  * Removed set("session cookie") in favour of use(Session, { cookie: { ... }})
  * Removed utils.mixin(); use Object#mergeDeep()

0.8.0
=====

  * Added coffeescript example app. Closes #242
  * Changed; cache api now async friendly. Closes #240
  * Removed deprecated 'express/static' support. Use 'express/plugins/static'

0.7.6
=====

  * Added Request#isXHR. Closes #229
  * Added `make install` (for the executable)
  * Added `express` executable for setting up simple app templates
  * Added "GET /public/*" to Static plugin, defaulting to `<root>/public`
  * Added Static plugin
  * Fixed; Request#render() only calls cache.get() once
  * Fixed; Namespacing View caches with "view:"
  * Fixed; Namespacing Static caches with "static:"
  * Fixed; Both example apps now use the Static plugin
  * Fixed set("views"). Closes #239
  * Fixed missing space for combined log format
  * Deprecated Request#sendfile() and 'express/static'
  * Removed Server#running

0.7.5
=====

  * Added Request#flash() support without args, now returns all flashes
  * Updated ext submodule

0.7.4
=====

  * Fixed session reaper
  * Changed; class.js replacing js-oo Class implementation (quite a bit faster, no browser cruft)

0.7.3
=====

  * Added package.json
  * Fixed requiring of haml / sass due to kiwi removal

0.7.2
=====

  * Fixed GIT submodules (HAH!)

0.7.1
=====

  * Changed; Express now using submodules again until a PM is adopted
  * Changed; chat example using millisecond conversions from ext

0.7.0
=====

  * Added Request#pass() support (finds the next matching route, or the given path)
  * Added Logger plugin (default "common" format replaces CommonLogger)
  * Removed Profiler plugin
  * Removed CommonLogger plugin

0.6.0
=====

  * Added seed.yml for kiwi package management support
  * Added HTTP client query string support when method is GET. Closes #205

  * Added support for arbitrary view engines.
    For example "foo.engine.html" will now require('engine'),
    the exports from this module are cached after the first require().

  * Added async plugin support

  * Removed usage of RESTful route funcs as http client
    get() etc, use http.get() and friends

  * Removed custom exceptions

0.5.0
=====

  * Added ext dependency (library of js extensions)
  * Removed extname() / basename() utils. Use path module
  * Removed toArray() util. Use arguments.values
  * Removed escapeRegexp() util. Use RegExp.escape()
  * Removed process.mixin() dependency. Use utils.mixin()
  * Removed Collection
  * Removed ElementCollection
  * Shameless self promotion of ebook "Advanced JavaScript" (http://dev-mag.com)  ;)

0.4.0
=====

  * Added flash() example to sample upload app
  * Added high level restful http client module (express/http)
  * Changed; RESTful route functions double as HTTP clients. Closes #69
  * Changed; throwing error when routes are added at runtime
  * Changed; defaulting render() context to the current Request. Closes #197
  * Updated haml submodule

0.3.0
=====

  * Updated haml / sass submodules. Closes #200
  * Added flash message support. Closes #64
  * Added accepts() now allows multiple args. fixes #117
  * Added support for plugins to halt. Closes #189
  * Added alternate layout support. Closes #119
  * Removed Route#run(). Closes #188
  * Fixed broken specs due to use(Cookie) missing

0.2.1
=====

  * Added "plot" format option for Profiler (for gnuplot processing)
  * Added request number to Profiler plugin
  * Fixed binary encoding for multipart file uploads, was previously defaulting to UTF8
  * Fixed issue with routes not firing when not files are present. Closes #184
  * Fixed process.Promise -> events.Promise

0.2.0
=====

  * Added parseParam() support for name[] etc. (allows for file inputs with "multiple" attr) Closes #180
  * Added Both Cache and Session option "reapInterval" may be "reapEvery". Closes #174
  * Added expiration support to cache api with reaper. Closes #133
  * Added cache Store.Memory#reap()
  * Added Cache; cache api now uses first class Cache instances
  * Added abstract session Store. Closes #172
  * Changed; cache Memory.Store#get() utilizing Collection
  * Renamed MemoryStore -> Store.Memory
  * Fixed use() of the same plugin several time will always use latest options. Closes #176

0.1.0
=====

  * Changed; Hooks (before / after) pass request as arg as well as evaluated in their context
  * Updated node support to 0.1.27 Closes #169
  * Updated dirname(__filename) -> __dirname
  * Updated libxmljs support to v0.2.0
  * Added session support with memory store / reaping
  * Added quick uid() helper
  * Added multi-part upload support
  * Added Sass.js support / submodule
  * Added production env caching view contents and static files
  * Added static file caching. Closes #136
  * Added cache plugin with memory stores
  * Added support to StaticFile so that it works with non-textual files.
  * Removed dirname() helper
  * Removed several globals (now their modules must be required)

0.0.2
=====

  * Added view benchmarks; currently haml vs ejs
  * Added Request#attachment() specs. Closes #116
  * Added use of node's parseQuery() util. Closes #123
  * Added `make init` for submodules
  * Updated Haml
  * Updated sample chat app to show messages on load
  * Updated libxmljs parseString -> parseHtmlString
  * Fixed `make init` to work with older versions of git
  * Fixed specs can now run independent specs for those who can't build deps. Closes #127
  * Fixed issues introduced by the node url module changes. Closes 126.
  * Fixed two assertions failing due to Collection#keys() returning strings
  * Fixed faulty Collection#toArray() spec due to keys() returning strings
  * Fixed `make test` now builds libxmljs.node before testing

0.0.1
=====

  * Initial release
