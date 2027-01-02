# Reasons for the surviving mutants

`mutation-baseline.md` lists the mutants no test killed in the mutation workflow's run 52038951481, on commit eb1ff2d0. Each of the 258 is here, by file and line of that commit, with the reason it can't change a response: the code does the same thing with the mutant, or only its speed, memory use or debug output changes. A survivor of a later run that isn't here needs a test or a reason.

Mutants that turned out to be missing tests, added on 2026-12-26 and 2026-12-27:

- `app.param` skipped for the entry with a parameter in a path array whose later paths have none (`test/router/fork-layer-paramless.ts`).
- `res.sendFile`'s callback told of success when the connection closed without an error halfway through the file (`test/fork-res-sendfile-events.ts`).
- `req.accepts()` negotiating a header and a list again on every request, or giving a list the answer remembered for another (`test/fork-req-accepts-remembered.ts`).

### `src/application.ts`

- 41, 259 and 396: the debug namespace and messages: debug is off in the tests, and the text changes no response.
- 192: the name of the private setting that says "trust proxy" is still the default: any name no app sets works the same.
- 366 and 369: `app.use`'s search for a path when the first argument is a function, and into an empty array: the loop finds the same first argument.
- `if (!callback) adoptServer(req, this)` always run (added on 2026-12-29): an app called with a callback isn't the server's own `request` listener, so `adoptServer()` looks at the server and changes nothing.
- In `app.handle()` (added on 2026-12-29): `if (swaps)` in `restoreCaller()` always run gives `req` and `res` the prototypes they still have, and `reqProto !== this.request &&` left out before `isHttp2(req)`: an HTTP/2 request never has `this.request` itself as its prototype.
- 897: `&&` in the array check: it differs only when the old "views" was an array and the new one a string whose length and characters equal the array's entries one by one (`['a', 'b']` then `'ab'`).

### `src/charset.ts`

- 68: the `utf8` half of the check: `TextDecoder` reads `utf8` as UTF-8, so the general decoder gives the same text.
- 136: the shortcut for a string chunk before any bytes: the decoder path returns the same string, and the decoder it starts has nothing left at the end.
- 145 and 156: the chunks array left non-empty: once the decoder exists, or after `end()`, the chunks aren't read again.
- 157 and 158: the shortcuts for no chunk and one chunk: `Buffer.concat` of none or one gives the same bytes.

### `src/flat-query.ts`

- 55 and 56: the checks for an escape or a "+" anywhere in the string, forced true: they only save `decode` a search, which finds nothing.
- 66: when to look for the next `=`: another search from the same place finds the same one, or none again.
- 68: `eq <= end`: an `=` can't be where the `&` or the end of the string is.
- 71: the `__proto__` half: assigning a string to `__proto__` on a plain object does nothing.
- 106 and 107: the shortcuts in `decode`: replacing no "+", or decoding text with no `%`, gives the same text.

### `src/http2.ts`

Only on 6.x, added on 2027-01-01, from pull request 378's run:

- `LOWER_CASE`, its entries, and the wrappers of `getHeader`, `hasHeader` and `removeHeader` that read it: Node makes the name lower-case itself. Speed only.
- In `checkHeader()`, a name of `LOWER_CASE` checked too: these names are all allowed.
- In `end()`, `this.write !== nodeWrite` left out: the two steps are what Node's own `end(chunk)` does.
- In `writeEarlyHints()`, another text for `link`: it's only for the check, and isn't sent.
- `isSeveral()` for a list of one value: joining it gives that value.
- `requestPrototype()` and `responsePrototype()` without the class made before: it's made again, with the same members. Speed only.

### `src/server-classes.ts`

Added on 2026-12-29, by name, since `mutation-baseline.md` is older than this file:

- `FORGETS_PROPERTIES` and the three lines of `changePrototype()` that use it: they only make V8 12 (Node.js 20 to 23) faster, and the mutation run is on Node.js 24. On Node.js 22, `test/fork-change-prototype.ts` counts the hidden classes, and fails when `FORGETS_PROPERTIES` is false or the property isn't set to `true`. Doing it on V8 13 too, or deleting a property that wasn't set, costs a little time and changes nothing else.
- `if (upgrades)` in `returnsUpgrades()` forced true: a request that isn't handed to the `upgrade` listener goes to the app, which gives it the app's prototype again.

### `src/request.ts`

- 191: `req.get`'s check for a string value: a string is always the header's own, and `Object.hasOwn` says so too. The check is there for speed.
- 306: the text the key starts as: the first type replaces it.
- 310: `i === 0` forced false: every key starts with a NUL, and two lists still can't have the same one.
- 479: the length check before counting parameters: more than 1,000 parameters need at least 1,000 characters, so a shorter query is counted and doesn't warn.
- 601: the second `trim()` removed: Node's HTTP parser trims header values, and the socket's own protocol has no spaces.
- 734: `at !== -1` forced true: with no "@", `substring(0)` is the whole host.
- 762: the `[` check forced true: a host that passed `req.host` has only digits after its first `:`, so a `]` without `[` comes before it and the offset finds the same `:`.
- 824: the `''` default replaced: any default other than `xmlhttprequest` gives `false`.
- `negotiate()` (added on 2026-12-30): `header.length <= ACCEPT_REMEMBER_LIMIT` forced true or made `<`, `typeof header === 'string'` forced true, and the second `key !== undefined` forced true: they decide which answers are kept, and an answer that isn't kept is worked out again. Each map stays at its 100 entries either way.

### `src/response.ts`

- `encoding === 'latin1'` never true in `res.send()` (added on 2026-12-29): the ETag function counts the body's length itself, and makes the same ETag.
- 97: the Content-Type cache never read: the same type is worked out again each time.
- 105 and 106: the Content-Type cache's bound and its writes: memory and speed only.
- 412: `''` for `'utf8'`: Node reads an empty encoding as UTF-8.
- 422 and 440: `this.type('')` for `this.type('bin')`: `''` has no known type, so `res.type` falls back to `application/octet-stream`, which is the type of `bin` too.
- 432: a Buffer wrapped again: a new Buffer over the same memory has the same bytes.
- 466: a Buffer taken as if it weren't one: it is copied, or measured with `Buffer.byteLength`, and either gives the same bytes and length.
- 469: which small bodies are measured without a copy: converting to a Buffer first gives the same bytes and length.
- 1158: `!isNaN(maxAge)` forced true: the cookie module throws the same `option maxAge is invalid` for NaN, and checks `maxAge` before `expires`.
- 1245: a valid status set early (the condition forced true, and 100 or 999 counted as bad): `res.status` accepts it, and it's set again below.
- 1432: `if (done) return` before `setImmediate`: the function it schedules checks `done` twice itself.
- 1441: `done` left false after the last callback: the response has finished with no body stream, so nothing calls back again.
- `formatTypes` (added on 2026-12-30): its writes, its bound, and whether it is read: without it the same `Content-Type` is put together again each time.
- `redirectBody('html', …)` with another word (added on 2026-12-30): it makes HTML for anything but `'text'`.

### `src/router/index.ts`

- 296: the `debugging` guard: debug is off in the tests, and with it off a debug call does nothing. The guard is there for speed (#235).
- 317: a small stack given an index too (and one of exactly `MIN_GROUP` layers left without one): the index only skips layers whose path can't match, so the same layers run.
- 329 and 505: the traced route restored and set without tracing: only tracing reads that property, a private symbol.
- 335: the OPTIONS responder added for every method: `methods` is filled only for an OPTIONS request (472), and with none it calls the next function as it is.
- 368: the flag after forgetting the added slash: left true, the next pass deletes a map entry that is already gone.
- 397: the break in a long synchronous run taken one layer sooner: the same layers in the same order.
- 472: `method === 'OPTIONS'` forced true: `methods` exists only for an OPTIONS request (line 334), so the condition's last part is false for any other.
- 515: the shortcut for a layer without parameters: `runParams` calls back at once when there are none, and the callback does the same.
- 562: the `debugging` guard: debug is off in the tests, and with it off a debug call does nothing. The guard is there for speed (#235).
- 592: a "/" mount recorded for `req.originalRoute`: its pattern without the trailing slash is empty, so it adds nothing to the route.
- 593 and 602: `noSlash` true for a mount or middleware: it only makes an array path try "" first, and no mount or middleware pattern matches "" (`use(['/x', '/'])` gives the same `req.originalRoute` either way).
- 597: the `debugging` guard: debug is off in the tests, and with it off a debug call does nothing. The guard is there for speed (#235).
- 634 and 637: `router.use`'s search for a path when the first argument is a function, and into an empty array: the loop finds the same first argument.
- 674: the debug message: debug is off in the tests, and the text changes no response.
- 841: the empty catch in `getPathname`: an empty block returns undefined too.
- 854: `url.length === 0` forced false: an empty string has no first character and no "://", so the answer is undefined too.
- 859, 860 and 862: the search for "://" (the query left in, or `fqdnIndex !== -1` forced true): it matters only for a URL with no leading slash that still matches a mount path, such as `x:/foo`. Node's HTTP parser refuses that URL, so only code that rewrites `req.url` could make one.
- 889: the parent's type: the parent params are an object or undefined, and `!parent` alone covers undefined.
- 897: the shortcut when either side has no numeric params: the numeric merge then moves nothing, and gives the same object.
- 919: holes made for every moved index: going down from the top, an index at or above the parent's count is written again by a later step.
- 993: one step past the keys: the key is undefined, its value is undefined, and the next step ends.
- 1047: `noSlash` true for a parameter's pattern: the path of a route's "" entry has no parameters, so the "" entry is never the one with the parameter.
- 1119 and 1121: the saved values array (its length, one extra slot): restoring reads only the first `props.length` slots.
- 1146: the value in the OPTIONS map: the Allow list is made from its keys.

### `src/router/lib/layer.ts`

- 20 and 107: the debug namespace and message: debug is off in the tests, and the text changes no response.
- 173: a whole path indexed as if it were a mount's: the router tries more layers, and each one's own pattern still decides.
- 460: the shortcut for a path without parameters (never taken, or its block empty): `Object.keys` of its params gives the same empty list.
- 493: `val.length === 0` forced false: an empty string has no "%" either, so the next check returns it.
- 517: the shortcut for "/": without its trailing slash the path is empty, and `loose || str` gives "/" back.

### `src/router/lib/list-routes.ts`

- 45 and 47: an app without its own `router` accessor: every app gets one in `init()`, so the descriptor is always there.

### `src/router/lib/path-index.ts`

Every survivor here changes how much the index skips, never which layer runs: the index only skips a layer whose path can't match, and runs a layer when it can't tell.

- 144, 148, 150 and 182: whether a group is indexed (its size, `MIN_GROUP`, the largest bucket): a group left out is scanned layer by layer, and `used` true only gives a cursor that skips nothing.
- 199 and 202: the lookup keys of a request path: the mutants add keys (a path without a trailing slash also looked up without its last character, or prefixes at every character), which only make the next candidate earlier.
- 213: `>>` for `>>>`: they differ from 2^31 layers up.
- 217: the binary search's last step: past the end, or at `best`, it returns `best` either way.
- 232 and 234: the index kept per router: building it again for every request gives the same index.
- 245 and 266: the keys kept per path: making them again gives the same keys.
- 275 and 276: one step past the key lists: no bucket has the key `undefined`.
- 281: the layer itself compared: a replaced layer has other matchers, which the same condition compares, and one sharing the old matchers matches the same paths.

### `src/router/lib/route.ts`

- 18, 120 and 327: the debug namespace and messages: debug is off in the tests, and the text changes no response.
- 190: the shortcut for a route with no handlers: such a route handles no method, so the router never sends it a request.
- 221: `next('route')` passed on instead of ending: the router treats "route" from a route as no error.
- 299 and 329: the "/" given to a handler's layer: a route runs its handlers in order and never matches their paths.

### `src/router/lib/tracing.ts`

- 129: recording the incoming error for any handler: a handler that isn't an error handler has no incoming error, and recording undefined does nothing.

### `src/router/lib/warnings.ts`

- 42: the shortcut while the warnings are off, forced past: the paths are checked for nothing, since `warn()` prints nothing while they're off. The path was compiled just before, so parsing it again can't throw.
- 48: one step past the paths: the extra entry is undefined, which is neither a string nor a regular expression, so it isn't checked.
- 68: a route tracked while the warnings are off: if they are turned on later, a method added to that route can be reported as a duplicate. Only debug output changes, and the tracking doesn't keep the route in memory (a `WeakMap`).
- 91: the space between the method and the path key: the key starts with "s", "r" or "a", and no method name is another method name followed by one of those letters.
- 127 and 130: the "r" and "a" prefixes: a regular expression's text starts with "/", and an array key with "[", while a string key always starts with "s", so none of them can meet another kind's key. The "s" prefix and the regular expression check are tested.
- 190: the empty catch around `encodeURIComponent`: `encoded` stays undefined either way.

### `src/send/index.ts`

- 20, 425, 439, 585, 598, 612, 672, 719, 725, 742, 792, 813, 841, 909, 928, 939, 945 and 951: the debug namespace and messages: debug is off in the tests, and the text changes no response.
- 219: `Stream.call(this)`: Node's emitter also sets up its listeners on the first `on()`.
- 243: `normalizeList` called for undefined: it gives an empty list too.
- 245: the default `extensions`: the mutant's one extension, `.Stryker was here`, is on no file, so the lookup ends in the same 404.
- 247: `Boolean(undefined)` is false, the default.
- 277 and 280: the remembered root: without it the root is resolved again, to the same path.
- 354 and 690: the conditional checks run for a request without conditions: `isPreconditionFailure` and `fresh` then both answer false.
- 453: `statusCode >= 200` forced true: a 1xx is never a file's final status.
- 619: the `'ignore'` case label: `default` is the same case.
- 704: `options.end !== undefined` forced true: the length is compared with NaN, which is never smaller.
- `!text.includes('%')` in `decode()` (added 2026-12-30, by name): decoding a path with no `%` gives the same path, more slowly.
- 706: `len >= bytes`: when they're equal, setting `len` to `bytes` changes nothing.
- 720 and 741: -2, for a range to ignore: the number has no `length`, so `ranges.length === 1` is false for -2 and 2 alike.
- 881: the early `cleanup()` on a read error: the error ends the response, which runs the same cleanup.
- 977: one step past the path: the character is undefined, which isn't a slash, so the loop ends there.
- 983: `i >= 1`: with one leading slash, the slash plus the rest is the same path.
- 1089: the second argument beside an error: the caller returns on the error first.
- 1158: a made-up first token in the list: it equals no ETag.
- 1162: one step past the header: the last token gets one character more to read, and there is none. Node trims the header, so it can't end in a space.
- 1170 and 1182: empty tokens kept: an empty token equals no ETag.

### `src/utils.ts`

- 63: `{}` for `{ weak: false }`: a missing `weak` is false too.
- 123, 125, 129, 132 and 162: `acceptParams` and `paramEnd` bounds: the same parameters by a longer scan.
- 306: which trust lists are remembered: remembering gives the same decision for an address, and an empty list trusts none.
- 329, 331, 334, 370, 372, 374, 414 and 415: cache bounds and cache writes: memory only.
- 393: the remembered Content-Type never used: the same type is worked out again each time.
- 437 and 438: the UTF-8 string shortcut for the ETag: the Buffer path hashes the same bytes, and `''` as an encoding is UTF-8.
- 459: the empty-body shortcut: the SHA-1 of an empty body, computed.
- 485: `typeof str === 'string'` forced true: a query that isn't a string (null, for a URL with no `?`) returns `{}` just before, and parseurl gives only strings or null.

### `src/view.ts`

- 19, 171, 199, 307 and 416: the debug namespace and messages: debug is off in the tests, and the text changes no result.
- 203 and 216: an asynchronous engine's callback put off by one more tick: the same arguments, a moment later.
- 272: one step past the extensions: it looks for the view's name followed by `undefined`, which is no file.
- 367: the shortcut for a name with no extension: no engine and no listed extension is `''` (each has its dot), so the checks below answer false.
- 420: the empty catch: an empty block returns undefined too.

## Since that commit

By line of commit 784af313 (#322).

### `src/router/index.ts`

- 321: a small stack given an index too, or one of exactly `MIN_INDEXED` layers left without one: the index only skips layers whose path can't match.

### `src/router/lib/path-index.ts`

- 109: the pattern of a path without a slash at its start kept: such a path matches no request, so whether it's skipped makes no difference, and the empty one is found in the tree for the requests it does match.
- 169: a layer without a pattern not marked as one that always runs: it's in the root's `open` list, so the lookup stops at it all the same.
- 177: whether a table with few layers to skip is indexed: only the speed.
- 191: one step past the positions, where `undefined < best` is false, and `<=` for two equal positions.
- 207: the early return before the rest of the path is read: reading on can only find an earlier layer to try, which its own `match` then decides.
- 233 and 235: the index built again for every request: the same index.
- 286: a request path without a slash at its start, such as `*`, looked up in the tree: it finds nothing there, and no path in the tree matches it.
- 292: every skipped layer checked, where the first one answers for all of them: the same answer, slower.

### `src/router/lib/stack-watch.ts`

- 87 and 94: the shortcut from the router to its watch: without it, the WeakMap gives the same one.

By line of commit dbb65519 (#323).

### `src/router/lib/layer.ts`

- 617: the check for an empty text left out: every path starts with it, at any place, so `startsWith()` says the same.

### `src/utils.ts`

- 66: `{ weak: false }` replaced with `{}`: `etag()` makes a strong tag of a string or a Buffer by default.
- 438: a UTF-8 string not hashed as it is: it goes through a Buffer below, which has the same bytes and gives the same tag, slower.

By line of commit 7d442432 (#324).

### `src/router/lib/layer.ts`

- 629: the look at one character left out: the text before the first parameter ends with a slash, so comparing it says no as well, later.

### `src/send/index.ts`

- 981 and 982: when the remembered dates and types are emptied, and remembering them at all: the same text is worked out again.

By line of commit d008c154 (#350). Lines 199, 214, 223, 226 and 248 of the path index had checks that couldn't matter, and are simpler since #351.

### `src/router/index.ts`

- 338: `!watch.touched`, or all but `!debugging`, left out of `lookInside`: once a tool has had the layers in hand, the cursor skips no router, and only drops the index at each request.
- 340: as line 321 above.
- 711: `sharedMount` true for a router mounted at a path of its own: the index only skips layers that can't match.

### `src/router/lib/path-index.ts`

- 243: the mount paths looked for without a `handle`: no router has `undefined` as its `handle`, so there are none; and a list with one other text in it has no path twice.
- 281: whether a table with few layers to skip is indexed: only the speed, as on line 177 above.
- 385 and 386: routers checked that the request doesn't skip: the index is made again for a change that this request needn't know of.
- 426: the look at the URL when no layer is skipped: the answer is `from` either way.
- 433: every skipped layer checked, or the next one too: the same answer, slower.

### `src/router/lib/stack-watch.ts`

- 42: `sharedMount` true from the start: a router with few layers gets an index too, which only skips layers that can't match.

By line of commit b257fe1f (#351). Line 226 had a mutant that could skip a router mounted at a path with an optional part; #352 has the test.

### `src/router/index.ts`

- 311 and 312: what `whole` and `trimmed` start with: they are read only when a mount path has been removed, which sets both.
- 336 and 337: the matched pattern kept for every request, as router 2.3.0 does: nothing reads it without a subscriber or a tool.
- 385: `req.url` always joined from its parts: the same text, only slower to read.

### `src/router/lib/path-index.ts`

- 155: a path indexed when one of its texts starts with a slash, not all: a text without one matches no request, so the tree only tries that layer once more.
- 163: how many optional groups are looked inside, and that there is a limit: only how large the tree gets.
- 274: an array without its length to start with: it gets the same entries.
- 276: as line 243 of #350 above.
- 412: any URL that starts with the path taken as whole: since the router puts back the URL that it was, going into a router and out again leaves it alone. Kept, as a skipped router is the worse mistake.
- 459: the look at the next layer's mount path before the tree: only the speed.

By line of commit aba3b2e5 (#352). Line 479 had a mutant that could set `X-Powered-By` again for an app the request had already passed; `test/router/fork-shared-apps.ts` has the test since.

### `src/router/index.ts`

- 734: `sharedMount` true for middleware too: as line 711 of #350 above, the index only skips layers that can't match.

### `src/router/lib/path-index.ts`

- 250: an app with a `handle` of its own put in the tree: `innerUnchanged` looks at `handle` before any app is skipped, so the index is made again for each request, which goes into the app.
- 475: the way out for a response that has the header already: without it the header is set to the value it has.
- 480: the app at `to` counted as skipped: the request goes into it next, and it sets the same header.
- 547: `passApps` asked when no app is skipped: `from` and `to` are the same position.

By line of commit 95a61457 (#359). Two mutants of line 689 of the router's index sent a request round without end, and the failed test's message then took all the memory of the job; `test/router/fork-shared-mounts.ts` stops such a request since. Four of lines 687 and 745 let the stack grow without a break: the tests run in worker threads, whose stack is too large to overflow there, so the test counts its calls since.

### `src/router/index.ts`

- 378: `lookInside` true for all but debug output: as line 338 of #350 above.
- 687 and 745: the break in a long synchronous run taken one router or middleware sooner: the same ones in the same order.
- 748: `debugging` true for a request that a middleware rewrote: with debug off a debug call does nothing.

### `src/router/lib/path-index.ts`

- 352: an array without its length to start with: it gets the same entries.
- 399: a group with too few routers to pass through kept: `passedUntil` answers 0 for it, so the request goes into each router.
- 412: whether a table with few layers to skip is indexed: only the speed, as on line 177 above.
- 657 and 682: the watch, and the index, taken as there: only a stack with both has such routers. And the look for the next layer made for one that is there already: `next()` answers `from` for it.

By line of commit d89f121c (#361).

### `src/send/index.ts`

- 444: `removeHeader()` called for a header that isn't set too, on a real response: it changes nothing there, and only costs time.

By line of commit b54a81ed (#368). The mutant with `&&` for the `||` of line 547 set `X-Powered-By` after the headers were sent, when the app around the mounted ones has it off; `test/router/fork-shared-apps.ts` has that case since.

### `src/router/lib/path-index.ts`

- 547: the way out for a response that has the header already: as line 475 of #352 above, without it the header is set to the value it has.

By line of commit 9a3f25b0 (#372). Three more had no test: a body made a Buffer with a strong `ETag`, `res.end()` called with an argument, and the error page for a file that got shorter while nothing listened for errors, which throws. `test/fork-res-send-one-write.ts`, `test/send/fork-refused-headers.ts` and `test/send/fork-changed-file.ts` have them since.

### `src/send/index.ts`

- 763: `len >= bytes`: when they're equal, setting `len` to `bytes` changes nothing (line 706 above).
- 972: a file of unknown size compared too: no number is less than `undefined`, so it never counts as cut off. The check is there for TypeScript.

By line of commit d032f48e (#376), which didn't change the router: these four timed out before, on slower machines.

### `src/router/index.ts`

- 348 and 349: other texts to start with: both are read only after a mount path was removed, which sets them first.
- 367 and 368: the matched pattern kept, and restored, for every request: router 2.3.0 does that always. Only the speed.

By line of commit 950e339f (#377), which changed tests only: both timed out before, on slower machines.

### `src/router/index.ts`

- 370: the matched pattern restored for every request: router 2.3.0 does that always. Only the speed.
- 1037: `url.length === 0` forced false: as line 854 above, an empty string has no first character and no "://".

Added on 2027-01-02, by name:

### `src/router/index.ts`

- In `passThrough()`, `walk()` told that debugging is on: the router's messages go to `debug()`, which is off, and the routers that follow are entered one by one, which finds the same layers. Only the speed.

### `src/router/lib/layer.ts`

- In `loosen()`, the check for `'/'` left out: the path `/` loses its slash, and the line that keeps paths of slashes only gives it back.

### `src/router/lib/path-index.ts`

- In `describe()`, `some` for `every`: a path whose optional group holds its first slash is indexed too. The form without that slash matches no request, as every path in the index is asked for with its first slash.
- In `expand()`, no limit on the groups: paths with more of them are indexed too. Only the speed.
