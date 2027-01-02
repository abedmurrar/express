# Migrating from Express 5 to this fork's 6.x

The `6.x` line holds the breaking changes planned in ROADMAP.md (Our 6.0). Each section says what changes, why, and what to change in an app. Everything not listed here works as on the fork's 5.x line (`master`).

## Node.js 24 or later is required

The 6.x line runs on Node.js 24 and 26 only: `engines` is `>= 24`, and CI tests those two. Express 5 and the fork's `master` also run on Node.js 22, whose support ends on 2027-04-30; a 6.0.0 that still supported it couldn't drop it before 7.0. npm warns (`EBADENGINE`) when the package is installed on an older Node.js, and fails with `engine-strict=true`.

Move the app to Node.js 24 or 26 first, then to 6.x. Nothing in the app's code changes for this.

## X-Powered-By is no longer sent

Express 6 sends no `X-Powered-By: Express` header, and the `x-powered-by` setting is gone: `app.enable('x-powered-by')` and `app.disable('x-powered-by')` only store a value that nothing reads, and `app.get('x-powered-by')` is `undefined` until the app sets it. The header only told clients which framework answered (from upstream PR #7554 by Ulises Gascón).

An app that wants the header sets it in a middleware:

```js
app.use((req, res, next) => {
  res.set('X-Powered-By', 'Express')
  next()
})
```

On AWS Lambda, `serverless-http` and `@codegenie/serverless-express` read the answer's headers with `res.getHeaders()`. Node.js leaves the headers given to `res.writeHead()` out of it when no header was set before, so a handler or package that only calls `res.writeHead(200, { ... })` loses them. Express 5 hid this by setting `X-Powered-By` first, unless the app disabled it. Set any header in a middleware before the routes:

```js
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  next()
})
```

`helmet` and `cors` set headers too, so an app that uses one of them needs nothing.

## Only native promises are awaited

A handler, error handler or `router.param()` callback that returns a native `Promise` (any `async` function does) still has a rejection passed to `next()`, and so does a `res.format()` callback (the fork forwards its rejection too). A value that only has a `then` method, such as a promise from an old library, is now an ordinary return value: its `then` isn't called, and a rejection is not forwarded. Express 5 warned about these (`handlers that are Promise-like are deprecated`). From pillarjs/router#137 by Jon Koops, with `util.types.isPromise` in place of its `instanceof Promise`, so promises from another `vm` realm (Jest runs tests in one) are still awaited.

Wrap such a value in a native promise:

```js
app.get('/', (req, res) => Promise.resolve(legacyLibrary.fetch()).then((data) => res.json(data)))
```

## env is production when NODE_ENV is unset

Without `NODE_ENV` (or with it empty), `app.get('env')` is `'production'`, where Express 5 used `'development'`. In production mode, the default error handler leaves error details and stack traces out of its page, and `view cache` is on. `NODE_ENV` is still read when it is set, so a deployment that sets `NODE_ENV=production` sees no change.

While developing, set `NODE_ENV=development`, or set it in the app:

```js
app.set('env', 'development')
app.set('view cache', false)
```

Upstream PR #7549 by Ulises Gascón makes `production` the default and stops reading `NODE_ENV`; this fork keeps reading it.

## res.redirect throws on a bad url or status

`res.redirect()` throws a `TypeError` where Express 5 printed a deprecation (`Provide a url argument`, `Url must be a string`, `Status must be a number`) and redirected anyway:

| Call | Error code |
|---|---|
| `res.redirect()`, `res.redirect('')`, `res.redirect(302, undefined)` | `EXPRESS_ERR_REDIRECT_URL_REQUIRED` |
| `res.redirect(42)`, `res.redirect(['/a'])`, `res.redirect('/next', 301)` (read as status `'/next'` and url `301`) | `EXPRESS_ERR_REDIRECT_URL_NOT_STRING` |
| `res.redirect('302', '/next')` | `EXPRESS_ERR_REDIRECT_STATUS_NOT_NUMBER` |

Pass `res.redirect(url)` or `res.redirect(status, url)`, with the status first and as a number. From upstream PR #6404 by Sebastian Beltran.

## req.get('referer') returns Referer first

When a request has both a `Referer` and a `Referrer` header, `req.get('referer')` (and `req.get('referrer')`) returns `Referer`, the header's standard name; Express 5 returned `Referrer` and, in this fork, warned when the two differed. With only one of them, nothing changes. To read a particular one, use `req.headers.referer` or `req.headers.referrer`. From upstream PR #6993 by Sebastian Beltran.

## No ETag for Cache-Control: no-store

`res.send()`, `res.json()`, `res.jsonp()` and `res.format()` don't make an `ETag` for a response whose `Cache-Control` header has `no-store` (in any case, among other directives). A cache doesn't keep such a response, so it has nothing to revalidate, and the server skips hashing the body. Such a response can't get a `304` from an `If-None-Match` either. An `ETag` the app sets itself is kept, and `res.sendFile()` and `express.static()` are unchanged. From upstream PR #6994 by Murat Kirazkaya.

## ETags only where a 304 can follow

`res.send()`, `res.json()`, `res.jsonp()`, `res.format()` and `res.render()` make an `ETag` only for a successful (2xx) response to a `GET`, `HEAD` or `QUERY` request. Express 5 hashed the body of every response, and sent the hash with the answer to a `POST`, `PUT`, `PATCH` or `DELETE`, and with errors, too.

Nothing in Express could use it there: it answers `304 Not Modified` to those three methods only, and only in place of a 2xx. For the others it was also wrong. In the answer to a request that changes something, an `ETag` stands for the new state of the resource ([RFC 9110, section 8.8](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.8)), and Express's was the hash of a body such as `{"ok":true}`. For `PUT`, the RFC says a server must not send one unless it saved exactly what it was given.

An app whose clients read the `ETag` of such a response, for instance to send it back in `If-Match`, sets it itself, and Express keeps it:

```js
app.put('/notes/:id', async (req, res) => {
  const note = await save(req.params.id, req.body)
  res.set('ETag', `"${note.version}"`).json(note)
})
```

`res.sendFile()` and `express.static()` are unchanged: their `ETag` is the file's.

## A replaced res.end always gets a Buffer from res.send

When a middleware replaces `res.end`, `res.send()`, `res.json()` and `res.jsonp()` always call it with a `Buffer`. Express 5 does so too, unless it makes no `ETag`: with `app.disable('etag')`, or an `ETag` the app set, a body of less than 1,000 characters came as a string and its encoding.

So a header with letters outside ASCII, such as `res.set('X-Name', 'José')`, always leaves in Latin-1. In those two cases Express 5 sent it in UTF-8, as Node.js does when the headers leave together with a string, and a client read `JosÃ©`.

A middleware that reads the body in `res.end` has to take both on Express 5, and still works. One that was only tried with `etag` off and takes strings alone needs this:

```js
app.use((req, res, next) => {
  const { end } = res
  res.end = function (chunk, ...rest) {
    if (chunk) console.log(chunk.toString()) // a string or a Buffer
    return end.call(this, chunk, ...rest)
  }
  next()
})
```

## The default error log skips 4xx errors

Outside the `test` environment, the default error handler logs each error with `console.error`. In Express 6 it leaves out an error whose own status is 4xx: `err.status`, or `err.statusCode` when `status` isn't a number from 400 to 599 (the status the error page gets). That covers http-errors' client errors, the body parsers' `400`, `413` and `415`, `res.format()`'s `406`, and the router's `400` for a route parameter that doesn't decode. A plain `Error`, or one with a 5xx status, is still logged. The response is the same as before.

To keep logging every error, add an error handler before the default one:

```js
app.use((err, req, res, next) => {
  console.error(err)
  next(err)
})
```

From #2263 (Doug Wilson asked for it in Express 5; it never landed).

## res.links() takes an array of link objects

New, and not breaking for an app that passes an object: `res.links()` also takes an array of link objects, each with an `href` and any other link parameters:

```js
res.links([
  { href: '/users?page=2', rel: 'next', title: 'next chapter' },
  { href: '/users?page=5', rel: 'last' },
])
// Link: </users?page=2>; rel="next"; title="next chapter", </users?page=5>; rel="last"
```

An entry without an `href`, such as a string, is left out. Express 5 read an array as an object with the keys `0`, `1` and so on, which gave links like `<[object Object]>; rel="0"`. From upstream PR #2738 by leaves4j.

## More than 1,000 query parameters is a 400

The built-in query parsers (`simple`, the default, and `extended`) read at most 1,000 `&`-separated parts, counting empty ones. Express 5 silently dropped the rest, so a handler could act on part of what the client sent. In Express 6, reading `req.query` for such a request throws a `400 Bad Request` error with the code `EXPRESS_ERR_QUERY_TOO_MANY_PARAMETERS`. It reaches your error handler like any other error, and the default error handler doesn't log it. A route that never reads `req.query` isn't affected.

To accept more parameters, set your own parser, which gets the whole string:

```js
const qs = require('qs')
app.set('query parser', (str) => qs.parse(str, { parameterLimit: 5000 }))
```

## Debug logs use NODE_DEBUG

Express's internal logs go through Node's built-in `util.debuglog()` instead of the `debug` package, so they are turned on with `NODE_DEBUG`, not `DEBUG`:

```diff
-DEBUG=express:*,router,router:* node index.js
+NODE_DEBUG=express:*,router,router:* node index.js
```

The section names are the same (`express:application`, `express:router`, `express:view`, `router`, `router:layer`, `router:route`, `send`, `finalhandler`, `body-parser:json` and so on), and `*` still matches any text. Each line looks like `EXPRESS:APPLICATION 12345: set "etag" to 'weak'`: the section in capitals and the process id, without colors or the `+3ms` timings, and the `DEBUG_*` options have no effect. `NODE_DEBUG` is read once, when the process starts. The `debug` package itself still works for your own code.

## res.set('Content-Type') sets the value as given

`res.set('Content-Type', value)`, `res.set({ 'Content-Type': value })` and `res.header()` set the header exactly as given. Express 5 looked a file extension up (`'json'` became `application/json; charset=utf-8`) and added a charset to a type that has one (`'text/html'` became `text/html; charset=utf-8`).

| Call | Express 5 | Express 6 |
|---|---|---|
| `res.set('Content-Type', 'json')` | `application/json; charset=utf-8` | `json` |
| `res.set('Content-Type', 'text/html')`, then `res.end()` or a stream | `text/html; charset=utf-8` | `text/html` |
| `res.set('Content-Type', 'text/plain')`, then `res.send(buffer)` | `text/plain; charset=utf-8` | `text/plain` |
| `res.set('Content-Type', 'text/plain')`, then `res.send('a string')` | `text/plain; charset=utf-8` | `text/plain; charset=utf-8` (res.send adds it) |

To get the old result, use `res.type()`, which still looks the value up and adds the charset: `res.type('json')`, `res.type('text/html')`. `res.format()`, `res.json()` and `res.jsonp()` send the same `Content-Type` as before. From upstream PRs #7146 by Pandey-Krishnaa and #7283 by luvsharma6342.

A value of `undefined`, `null`, `false` or `''` leaves the type unset, so `res.send()`, `res.json()` and `res.sendFile()` use their default, as in Express 5.

## Repeated query keys stay arrays

With the `extended` query parser, a key repeated more than 20 times still gives an array. Express 5 passed qs its default `arrayLimit` of 20, so the 21st value turned the array into an object with numeric keys (#7147):

| Query | Express 5 | Express 6 |
|---|---|---|
| `?id=1&id=2&...&id=20` | `['1', ..., '20']` | `['1', ..., '20']` |
| `?id=1&id=2&...&id=21` | `{ '0': '1', ..., '20': '21' }` | `['1', ..., '21']` |
| `?a[25]=x` | `{ a: { '25': 'x' } }` | `{ a: ['x'] }` |
| `?a[1000]=x` | `{ a: { '1000': 'x' } }` | `{ a: { '1000': 'x' } }` |

The limit is now 1,000, the same as the parameter limit, so a repeated key is always an array. An index below 1,000 gives an array too, with the gaps removed (`?a[25]=x&a[3]=y` gives `['y', 'x']`), so code that read `req.query.a['25']` needs the value's position or a different key. The `simple` parser always gave arrays. From upstream PR #7151 by wwenrr.

## trust proxy no longer takes a hop count

`app.set('trust proxy', n)` with a number throws a `TypeError` with the code `EXPRESS_ERR_TRUST_PROXY_HOP_COUNT` (#6541). A hop count trusted the nearest *n* hops (the connection, then `X-Forwarded-For` from the right), whoever wrote them: a request that reached the app through fewer proxies than *n* (another route in, a misconfigured load balancer, a port left open) could put any address it liked into `req.ip`, `req.protocol` and `req.host`.

Name the proxies instead:

```js
// Express 5
app.set('trust proxy', 1)

// Express 6: a proxy on the same machine (nginx, Caddy)
app.set('trust proxy', 'loopback')

// a load balancer in your private network
app.set('trust proxy', '10.0.0.0/8')
```

If you can't name them, a function still counts hops, the same way `1` did, with the same risk: `app.set('trust proxy', (addr, i) => i < 1)`. A string such as `'1'` (from an environment variable, say) was already read as an address list in Express 5, the IPv4 address `0.0.0.1`, and still is: it trusts no real proxy. Master's 5.x line warns about a number once per call site.

A package that makes the app for you passes your value on. Parse Server's `trustProxy: 1` fails the same way when it starts; its `trustProxy: 'loopback'`, or your load balancer's subnet, works.

## req.query is kept for the request

`req.query` is parsed on the first read, and later reads in the same request return the same object. In Express 5 each read parsed the query string again and returned a new object, so this did nothing:

```js
app.use((req, res, next) => {
  req.query.page ??= '1';
  next();
});
app.get('/items', (req, res) => {
  res.send(req.query.page); // Express 5: undefined without ?page; Express 6: '1'
});
```

Code that changed `req.query` and expected the next read to be fresh (rare) now sees its change. A rewrite of the query string in `req.url` gives a freshly parsed object, and so does a sub-app with a different `query parser`. `req.query` still has no setter: assign properties, not the object. From upstream PR #7517 by Abdel-Monaam-Aouini.

## X-Forwarded-Proto and X-Forwarded-Host come from the trusted hop

When `X-Forwarded-Proto` or `X-Forwarded-Host` has several comma-separated values, `req.protocol`, `req.secure`, `req.host`, `req.hostname` and `req.subdomains` use the value the outermost trusted proxy wrote. Proxies that append put their value on the right, so Express counts as many values from the right as there are trusted proxies, the same count `req.ip` uses with `X-Forwarded-For`. Express 5 always took the first value, which is the client's own when the proxies append:

| `trust proxy` | Request headers | Express 5 | Express 6 |
|---|---|---|---|
| `'loopback'` | `X-Forwarded-Proto: https, http`, `X-Forwarded-For: 1.2.3.4` | `https`, secure | `http`, not secure |
| `'loopback, 10.0.0.2'` | `X-Forwarded-Proto: spoof, https, http`, `X-Forwarded-For: 6.6.6.6, 1.2.3.4, 10.0.0.2` | `spoof` | `https` |
| `'loopback'` | `X-Forwarded-Host: evil.example, good.example`, `X-Forwarded-For: 1.2.3.4` | `evil.example` | `good.example` |
| any | `X-Forwarded-Proto: https` (one value) | `https` | `https` |

A single value, which is what nginx's `proxy_set_header X-Forwarded-Proto $scheme` and most load balancers send, is used as before. If your proxies append and you trust all of them, nothing changes either: the outermost trusted proxy's value is the first one. If you see a change, your `trust proxy` setting trusts fewer proxies than append to these headers; list them all.

## Deprecations are Node warnings

Express's deprecation warnings are Node's own `DeprecationWarning`s, with a code, rather than `depd`'s:

```
Express 5   express deprecated res.send(object): Use res.json(object) instead at app.js:12:7
Express 6   (node:12345) [EXPRESS_DEP_SEND_JSON] DeprecationWarning: res.send(object): Use res.json(object) instead
```

Each prints once per process. To turn them off, use Node's switches in place of depd's:

| Express 5 (`depd`) | Express 6 |
|---|---|
| `NO_DEPRECATION=express` | `node --no-deprecation` (all of them), or `node --disable-warning=EXPRESS_DEP_SEND_JSON` (one) |
| `TRACE_DEPRECATION=express` | `node --trace-deprecation` |
| `process.on('deprecation', fn)` | `process.on('warning', fn)`, where `warning.name === 'DeprecationWarning'` and `warning.code` starts with `EXPRESS_DEP_` |

`node --throw-deprecation` throws the warning on the next tick, which ends the process. The codes are listed under Deprecations in docs/fork/differences.md.

## Cookies are written as cookie 2.0.2 writes them

`res.cookie()` and `res.clearCookie()` serialize with cookie 2.0.2's rules. A value is URL-encoded only when it needs to be, so fewer characters are escaped:

```
res.cookie('email', 'x@y.com')              Express 5: email=x%40y.com           Express 6: email=x@y.com
res.cookie('sid', 'tobi', { signed: true }) Express 5: sid=s%3Atobi.<signature>  Express 6: sid=s:tobi.<signature>
res.cookie('user', { a: 1 })                Express 5 and 6: user=j%3A%7B%22a%22%3A1%7D
```

cookie-parser, and anything else that URL-decodes cookie values, reads both forms the same, so `req.cookies` and `req.signedCookies` don't change. Code that compares a raw `Cookie` or `Set-Cookie` header string with an encoded value needs the new form.

Also:

- A name may hold any visible ASCII character but `;` and `=` (Express 5 took only RFC 7230 token characters, so `res.cookie('a/b', ...)` threw).
- With a custom `encode`, its result may hold any visible ASCII character but `;`.
- `encode` must be a function, `null` or `undefined`: `encode: false`, `0` or `''` throws, where Express 5 used its default.
- An `expires` before the year 1601 or after 9999 throws.
- Error messages read `cookie <option> is invalid: <value>`, such as `cookie maxAge is invalid: foobar`, where Express 5's read `option maxAge is invalid`.
- `maxAge` still takes milliseconds and is sent in whole seconds; `maxAge: null` still sends no `Max-Age`.

## JSON bodies with `__proto__` get a 400

`express.json()` refuses a body that holds a `__proto__` key, or a `constructor` key whose object has a `prototype` key, at any depth, with a 400:

```
POST /  {"user": {"__proto__": {"isAdmin": true}}}
Express 5   req.body.user has an own "__proto__" property; Object.assign or a deep merge copies it onto a prototype
Express 6   400, err.type 'entity.parse.failed', err.message 'Object contains forbidden prototype property'
```

The keys count however their letters are written (`"\u005f_proto__"` is the same key). `{"constructor": "x"}` and `{"constructor": {"name": "x"}}` are parsed as before. This is what [secure-json-parse](https://www.npmjs.com/package/secure-json-parse) does by default; an app that needs such a key has to read the raw body itself (`express.text({ type: 'application/json' })`, then its own `JSON.parse`). An app that refused such keys itself after parsing still answers 400, now with Express's error: Parse Server's code 105 is missing from it.

## Sub-apps follow the routing settings they inherit

A sub-app's routes follow `case sensitive routing`, `strict routing` and `strict mount routing` as the sub-app has them when it is mounted, including the routes it added before the mount:

```js
const blog = express()
blog.get('/Post', handler)       // added before the mount
app.enable('case sensitive routing')
app.use('/blog', blog)

// GET /blog/post
// Express 5   200: blog's router was built case-insensitive, though blog.get('case sensitive routing') is true
// Express 6   404, as for a route blog adds after the mount
```

A sub-app that changed its own routing setting after its router was created, but before the mount, now gets the new value at the mount too. Changes after the mount still do nothing, as for any app's router.

Mounting one sub-app under two parents that disagree on a routing setting the sub-app inherits now throws `EXPRESS_ERR_CONFLICTING_ROUTING_SETTING`: its routes can follow only one. Set the setting on the sub-app itself to mount it under both.

## A mounted app sets req.app instead of changing prototypes

Express 5 gives `req` and `res` the prototypes of a mounted app (`blog.request` and `blog.response`) while that app runs, and the outer app's again afterwards. Express 6 does that only when the mounted app has added something to its `request` or `response`. When it hasn't, `req` and `res` keep the outer app's prototypes, which have the same members, and get the mounted app as their own `app` property:

```js
const blog = express()
blog.get('/', (req, res) => {
  req.app === blog                               // true in both
  Object.getPrototypeOf(req) === blog.request    // Express 5: true. Express 6: false
  Object.keys(req).includes('app')               // Express 5: false. Express 6: true
})
app.use('/blog', blog)
```

The same goes for an app that runs in another without being mounted with `app.use()`: one in a router (`router.use('/blog', blog)`), or one that a function calls with `next`, as [vhost](https://www.npmjs.com/package/vhost) does. Such an app doesn't inherit what the outer app adds to its own `request` and `response`, so there Express 6 changes the prototypes when either of the two has added something.

`req.app`, `res.app` and everything that reads the app's settings (`req.ip`, `req.protocol`, `res.render()` and the rest) give what they did. Compare `req.app` with an app, not prototypes. An `app` property that your own code puts on `req` or `res` is replaced while a mounted app runs, and put back afterwards.

Express 6 makes `app.request` and `app.response` when something first reads them. You can add members to them at any time, as in Express 5. One thing differs: when you replace the outer app's `request` or `response` with another object after mounting an app, and nothing has read the mounted app's own before, the mounted app inherits from the replacement. In Express 5 it keeps inheriting from the old object.

## app.path() doesn't end with a slash

`app.path()` of an app mounted at `/` is `''`, as `req.baseUrl` is there, and the trailing slash of a mount path such as `/blog/` is left out. So a path can always be put behind it:

```js
const site = express()
app.use('/', site)

site.get('/account', (req, res) => {
  res.redirect(req.app.path() + '/login')
})

// Express 5   Location: //login, which a browser reads as a host named "login"
// Express 6   Location: /login
```

Code that compares `app.path()` with `'/'` has to compare it with `''`.

## express.static() takes plain paths only

`express.static()` treats a file as missing when the request's path isn't written the plain way: with an empty segment (`//`), a `.` or `..` segment, a backslash, or an encoded letter, digit, `-`, `.`, `_`, `~`, `/` or `\`.

```js
app.use('/admin', checkLogin)
app.use(express.static('public'))

// GET /admin/report.pdf     both: checkLogin answers
// GET /%61dmin/report.pdf   Express 5: the file, without checkLogin   Express 6: 404
// GET //admin/report.pdf    Express 5: the file, without checkLogin   Express 6: 404
```

Express compares `/admin` with the path as the client wrote it, and `express.static()` looks for the file with the decoded and shortened path. On Express 5 a client could use the difference to get past such a check.

Look for links with a doubled slash, such as `/static//app.css` from joining `'/static/'` and `'/app.css'`: they worked on Express 5 and are a 404 now. Browsers shorten `.` and `..` themselves, and encoded spaces, `%` and letters outside ASCII work as before. With `fallthrough: false` the error is the one of a missing file (`EXPRESS_ERR_SEND_NOT_FOUND`).

`res.sendFile()` with a path taken from the request is not covered. For files that need a login, a folder of their own outside `public` is still the safest: `app.use('/admin', checkLogin, express.static('admin-files'))`.

## Helpers only for the common methods; `method()` for the rest

Apps, routers and routes have a helper (`app.get()`, `router.post()`, `route.put()`, ...) only for `delete`, `get`, `head`, `options`, `patch`, `post`, `put`, `query` and `trace`. Every other method Node supports goes through `method()`, which takes the method in any letter case:

```js
// Express 5
app.propfind('/files', handler)
router['m-search']('/', handler)
app.route('/lock').lock(handler)

// Express 6
app.method('PROPFIND', '/files', handler)
router.method('M-SEARCH', '/', handler)
app.route('/lock').method('LOCK', handler)
```

`app.bind` and `router.bind` are `Function.prototype.bind` again; Express 5 replaced them with the `BIND` helper. `app.all()` still adds every method Node supports. `method()` throws a `TypeError` with the code `EXPRESS_ERR_UNKNOWN_METHOD` for a method that isn't in `http.METHODS`. In TypeScript, `method()` is typed as the helpers are, and takes a method name in any letter case; a name that isn't a method is a type error that lists the methods. `express.HttpMethodName` is the type of a method name in lower or upper case. The removed helpers are still declared, marked `@deprecated` (editors strike them through), because types without them no longer fit `@types/express`'s, which middleware packages are typed with; calling one still throws `TypeError: app.propfind is not a function`. `query` and `route.method` are optional in the types for the same reason, though every app, router and route has them.

## Routes match with path-to-regexp 9

The router uses path-to-regexp 9.0.1 to match route paths, where Express 5 used 8.x. The syntax is the same. What a path matches changes in a few cases:

```js
app.get('/:file.:ext', handler)
// GET /foo.json.html
// Express 5   req.params is { file: 'foo.json', ext: 'html' }: the first parameter took all it could
// Express 6   req.params is { file: 'foo', ext: 'json.html' }: the last one does

app.get('/:a-:b', handler)
// GET /x-y-z
// Express 5   { a: 'x-y', b: 'z' }
// Express 6   { a: 'x', b: 'y-z' }
```

Where two parameters share a segment and the text between them can appear more than once, give the first one only what it should match, or split the value in the handler. Also:

- A path that ends with a `/` no longer gets another optional `/` after it. `app.get('/', handler)` no longer answers `GET //`, which comes from a link that joins `https://example.com/` and `/`, and gets a 404 now.
- An empty array inside a route's array of paths (`app.get(['/a', []], handler)`) matches nothing, where Express 5 matched `/`.
- `req.params` is an instance of path-to-regexp's null-object class: it still has no `hasOwnProperty`, `toString` or other inherited properties, and `JSON.stringify(req.params)` is the same, but `Object.getPrototypeOf(req.params)` is that class's empty prototype, not `null`, and `util.inspect()` prints `C <[Object: null prototype] {}> { id: '1' }`.

## Typed route parameters read all of the path syntax

In TypeScript, `req.params` in a handler given a path string has the names path-to-regexp finds in it, where Express 5's types (and `@types/express`'s) missed some or read them wrongly:

```ts
app.get('/at/:lat,:lng', (req) => {
  req.params.lat // Express 5: a type error (the one name was 'lat,:lng'); Express 6: string
})
app.get('/*splat/:id', (req) => {
  req.params.splat // Express 5: a type error; Express 6: string[]
})
```

The same goes for nested optional groups, quoted names (`/:"my name"`) and an escaped character after a name (`/:id\\:cancel`). No name a path gave before is gone or has another type. A handler written for these names is no longer assignable to the `@types/express` handler type for the same path: type it with Express 6's own types.

## A middleware in front keeps the route's parameter types

In TypeScript, a middleware typed for any route (`RequestHandler`, or a function that takes a plain `Request`) no longer changes `req.params` in the handlers after it:

```ts
app.get('/users/:id', authenticate, (req, res) => {
  req.params.id   // Express 5: string | string[]; Express 6: string
  req.params.org  // Express 5: string | string[]; Express 6: a type error, as without authenticate
})
```

A router with `mergeParams` also gets its parent's parameters, which its own paths don't name. Give their type yourself, as routes without a middleware already had to: `(req: Request<{ org: string; id: string }>, res) => …`. What a middleware says of the body or the query, as a validator does, still reaches the handler.

## Views are looked up asynchronously

A view's file is looked up with `fs.stat` on its first render, where Express 5 used `fs.statSync` when `app.render()` created the view: with `view cache` off, as outside production, that blocked the event loop on every render. A missing view now reaches the render callback after `app.render()` returns, so a callback that throws on it ends the process:

```js
// Express 5   the throw reached the router, which sent a 500
// Express 6   the throw is uncaught and ends the process
res.render('missing', (err, html) => {
  if (err) throw err
  res.send(html)
})

// both
res.render('missing', (err, html) => {
  if (err) return next(err)
  res.send(html)
})
```

`res.render()` without a callback, and a callback that passes the error on, work as before. The compatible line warns with `EXPRESS_DEP_RENDER_CALLBACK_THREW` where this matters.

For code that uses the `view` setting:

- `new View(name, options)` no longer sets `path`: it is `undefined` until the first render looks the file up. A subclass that calls `View` and leaves `path` alone gets that lookup; one that sets `path` to `null` (or any other falsy value) still means the view wasn't found, as does a custom class that sets no `path`.
- `view.lookup(name, callback)` and `view.resolve(dir, file, callback)` call back with `(err, path)` instead of returning the path. An override that returns a path must call the callback instead.
- With the `view engines` setting, a missing engine module for the file found reaches the render callback instead of being thrown from `app.render()`.


## Apps run on HTTP/2

Express 5 couldn't route a request from Node's HTTP/2 compatibility API: it replaced the request's prototype with `app.request`, and `Http2ServerRequest` keeps `url`, `method` and `headers` on its prototype. An app can now be given to `http2.createServer(app.serverOptions(), app)` or `http2.createSecureServer({ allowHTTP1: true, ...app.serverOptions(), ... }, app)` directly ([HTTP/2 in the `app.listen()` docs](docs/api/application.md#http2)). Code that worked around that, for example by calling `app(req, res, next)` and answering on `res.stream`, can be dropped.

For an HTTP/2 request:

- Its prototype is made from `app.request`, with `Http2ServerRequest`'s own members over it, so `Object.getPrototypeOf(req) === app.request` is false; `Object.getPrototypeOf(Object.getPrototypeOf(req))` is `app.request`. The same goes for the response and `app.response`.
- The host comes from the `:authority` pseudo-header, also in `req.headers.host` and `req.get('host')`, unless `req.host` finds a trusted `X-Forwarded-Host`.
- `cookie-session` and the `cookies` package can't set a cookie over HTTP/2. Use `express-session`.
- The body parsers read a body sent without `Content-Length`.
- `res.set()`, `res.setHeader()` and `res.writeHead()` drop the headers about an HTTP/1 connection, such as `Transfer-Encoding` and `Keep-Alive`, which HTTP/2 doesn't allow.
- A header's value leaves without spaces and tabs around it, so `res.set('Content-Security-Policy', "default-src 'self'; ")` arrives. HTTP/2 doesn't allow them, and some clients, such as Node.js's own, leave the whole header out. Over HTTP/1.1 the client takes them off.
- Several values of a header that has one, such as `Location`, are joined with commas. HTTP/1.1 sends a line for each.
- A header with a name or value that isn't allowed throws, as over HTTP/1.1: `ERR_INVALID_HTTP_TOKEN` or `ERR_INVALID_CHAR`. Node.js itself checks that over HTTP/1.1 only.
- An answer that breaks off because a handler failed closes the stream with `INTERNAL_ERROR`. The other streams of the connection go on.

HTTP/1.1 requests, including those on an HTTP/2 server with `allowHTTP1: true`, are handled as before.

## Express's errors are not instances of the npm http-errors classes

Express's 4xx and 5xx errors (a body the parsers can't read, a file `res.sendFile()` and `express.static()` can't send, the 406 from `res.format()`) come from Express's own copy of `http-errors` instead of the npm package, so the package and its five dependencies are no longer installed. The errors have the same class names, properties, messages and serialisation as before, but they are instances of the copy's classes:

```js
const createError = require('http-errors')

app.use(function (err, req, res, next) {
  // a body over the limit
  err instanceof createError.HttpError         // Express 5: true; Express 6: false
  err instanceof createError.PayloadTooLarge   // Express 5: true; Express 6: false
  createError.isHttpError(err)                 // true in both
  err.status                                   // 413 in both
})
```

Some of these errors were never instances on Express 5 either: the ones made from another error, such as the 404 of a missing file and the 400 of broken JSON. `createError.isHttpError(err)` is true for them too, in both.

Check an error with `createError.isHttpError(err)`, or read `err.status` (or `err.statusCode`) and `err.expose`, instead of `instanceof`. Errors an app makes itself with `require('http-errors')` are unchanged.

## 404 and error pages don't wait for the request's end

When no route answers, or an error reaches no error handler, the page is written at once if the whole request has arrived: a request with no body (no `Transfer-Encoding` and no `Content-Length` other than `0`, or an HTTP/2 stream the client ended with its headers), or one whose body the server has received. Express 5 wrote it in the request's `'end'` event, after resuming the request. The status, headers and body are the same, and a request whose body is still arriving still waits for it.

What changes is the order: a `req.on('end')` listener now runs after the page is sent, unless something read the request before, such as a body parser or `req.resume()`. One that sets a header or writes to the response throws `ERR_HTTP_HEADERS_SENT`; do that work in the handler before calling `next()`.

## Some security and monitoring tools stop at Express 5

These tools support Express 4 and 5 only and check the version, so they do less on 6.x. Sentry, Datadog (with its App and API Protection and its Code Security) and New Relic do the same as on Express 5.

**Aikido's firewall (Zen) doesn't protect an app on 6.x.** It still finds an attack in the URL's query, but not one in a body or a route parameter. If you rely on it, stay on 5.x.

**Elastic** names a route in a router without the path the router is mounted at: `/users/:id` for `/api/users/:id`.

**OpenTelemetry** records no routes: on 6.x a trace has the HTTP request without its route and middleware. Until it supports 6, a subscriber to the `express.router.request` [diagnostics channel](https://abedmurrar.github.io/express/api/diagnostics) sees every middleware and handler with the path it matched (`ctx.route`), and `ctx.req.originalRoute` has the whole route, such as `/api/users/:id`, once one has matched.
