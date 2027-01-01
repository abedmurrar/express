---
title: Application Object
description: Learn about the properties of the Express application object.
---

# Application Object

The `app` object conventionally denotes the Express application.
Create it by calling the top-level `express()` function exported by the Express module:

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

app.get('/', function (req, res) {
  res.send('hello world');
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';

const app = express();

app.get('/', function (req, res) {
  res.send('hello world');
});

app.listen(3000);
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

app.get('/', function (req: Request, res: Response) {
  res.send('hello world');
});

app.listen(3000);
```

:::

The `app` object has methods for

- Routing HTTP requests; see for example, [app.METHOD](#appmethod) and [app.param](#appparam).
- Configuring middleware; see [app.route](#approute).
- Rendering HTML views; see [app.render](#apprender).
- Registering a template engine; see [app.engine](#appengine).

It also has settings (properties) that affect how the application behaves;
for more information, see [Application settings](#application-settings).

::: info

The Express application object can be referred from the [request object](/api/request) and the [response object](/api/response) as `req.app`, and `res.app`, respectively.

:::

## Properties

### app.locals

**Type:** `Object`

The `app.locals` object has properties that are local variables within the application,
and will be available in templates rendered with [res.render](/api/response#resrender).

::: warning

The `locals` object is used by view engines to render a response. The object keys may be
particularly sensitive and should not contain user-controlled input, as it may affect the
operation of the view engine or provide a path to cross-site scripting. Consult the documentation
for the used view engine for additional considerations.

:::

```js
console.dir(app.locals.title);
// => 'My App'

console.dir(app.locals.email);
// => 'me@myapp.com'
```

Once set, the value of `app.locals` properties persist throughout the life of the application,
in contrast with [res.locals](/api/response#reslocals) properties that
are valid only for the lifetime of the request.

You can access local variables in templates rendered within the application.
This is useful for providing helper functions to templates, as well as application-level data.
Local variables are available in middleware via `req.app.locals` (see [req.app](/api/request#reqapp))

```js
app.locals.title = 'My App';
app.locals.strftime = require('strftime');
app.locals.email = 'me@myapp.com';
```

### app.mountpath

**Type:** `String | String[]`

The `app.mountpath` property contains one or more path patterns on which a sub-app was mounted.

::: info

A sub-app is an instance of `express` that may be used for handling the request to a route.

:::

::: code-group

```js [index.cjs]
const express = require('express');

const app = express(); // the main app
const admin = express(); // the sub app

admin.get('/', (req, res) => {
  console.log(admin.mountpath); // /admin
  res.send('Admin Homepage');
});

app.use('/admin', admin); // mount the sub app
```

```js [index.mjs]
import express from 'express';

const app = express(); // the main app
const admin = express(); // the sub app

admin.get('/', (req, res) => {
  console.log(admin.mountpath); // /admin
  res.send('Admin Homepage');
});

app.use('/admin', admin); // mount the sub app
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express(); // the main app
const admin: Express = express(); // the sub app

admin.get('/', (req: Request, res: Response) => {
  console.log(admin.mountpath); // /admin
  res.send('Admin Homepage');
});

app.use('/admin', admin); // mount the sub app
```

:::

It is similar to the [baseUrl](/api/request#reqbaseurl) property of the `req` object, except `req.baseUrl`
returns the matched URL path, instead of the matched patterns.

If a sub-app is mounted on multiple path patterns, `app.mountpath` returns the list of
patterns it is mounted on, as shown in the following example.

::: code-group

```js [JavaScript]
const admin = express();

admin.get('/', (req, res) => {
  console.log(admin.mountpath); // [ '/adm{*splat}n', '/manager' ]
  res.send('Admin Homepage');
});

const secret = express();
secret.get('/', (req, res) => {
  console.log(secret.mountpath); // /secr{*splat}t
  res.send('Admin Secret');
});

admin.use('/secr{*splat}t', secret); // load the 'secret' router on '/secr{*splat}t', on the 'admin' sub app
app.use(['/adm{*splat}n', '/manager'], admin); // load the 'admin' router on '/adm{*splat}n' and '/manager', on the parent app
```

```ts [TypeScript]
import express, { type Express, type Request, type Response } from 'express';

const admin: Express = express();

admin.get('/', (req: Request, res: Response) => {
  console.log(admin.mountpath); // [ '/adm{*splat}n', '/manager' ]
  res.send('Admin Homepage');
});

const secret: Express = express();
secret.get('/', (req: Request, res: Response) => {
  console.log(secret.mountpath); // /secr{*splat}t
  res.send('Admin Secret');
});

admin.use('/secr{*splat}t', secret); // load the 'secret' router on '/secr{*splat}t', on the 'admin' sub app
app.use(['/adm{*splat}n', '/manager'], admin); // load the 'admin' router on '/adm{*splat}n' and '/manager', on the parent app
```

:::

### app.router

**Type:** `Router`

The application's in-built instance of router. This is created lazily, on first access.

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();
const router = app.router;

router.get('/', (req, res) => {
  res.send('hello world');
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';

const app = express();
const router = app.router;

router.get('/', (req, res) => {
  res.send('hello world');
});

app.listen(3000);
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();
const router = app.router;

router.get('/', (req: Request, res: Response) => {
  res.send('hello world');
});

app.listen(3000);
```

:::

You can add middleware and HTTP method routes to the `router` just like an application.

For more information, see [Router](/api/router).

## Events

### app.on('mount')

**Parameters**

- **`callback`** · `Function`

  The listener called when the `mount` event fires. It receives the parent app as its only
  argument: `callback(parent)`.

The `mount` event is fired on a sub-app, when it is mounted on a parent app. The parent app is passed to the callback function.

::: info

Sub-apps will:

- Not inherit the value of settings that have a default value. You must set the value in the sub-app.
- Inherit the value of settings with no default value.
- Inherit `case sensitive routing`, `strict routing` and `strict mount routing` unless those settings are explicitly set on the sub-app. These values configure the sub-app's router when it is created; mounting does not reconfigure an existing router. If a parent uses path-specific middleware to protect a sub-app, apply that middleware to the full mount path of the sub-app rather than to a narrower path inside it.

For details, see [Application settings](#application-settings).

:::

::: code-group

```js [JavaScript]
const admin = express();

admin.on('mount', (parent) => {
  console.log('Admin Mounted');
  console.log(parent); // refers to the parent app
});

admin.get('/', (req, res) => {
  res.send('Admin Homepage');
});

app.use('/admin', admin);
```

```ts [TypeScript]
import express, { type Express, type Application, type Request, type Response } from 'express';

const admin: Express = express();

admin.on('mount', (parent: Application) => {
  console.log('Admin Mounted');
  console.log(parent); // refers to the parent app
});

admin.get('/', (req: Request, res: Response) => {
  res.send('Admin Homepage');
});

app.use('/admin', admin);
```

:::

## Methods

### app.all()

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

This method is like the standard [app.METHOD()](#appmethod) methods,
except it matches all HTTP verbs.

#### Examples

The following callback is executed for requests to `/secret` whether using
GET, POST, PUT, DELETE, or any other HTTP request method:

::: code-group

```js [JavaScript]
app.all('/secret', (req, res, next) => {
  console.log('Accessing the secret section ...');
  next(); // pass control to the next handler
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.all('/secret', (req: Request, res: Response, next: NextFunction) => {
  console.log('Accessing the secret section ...');
  next(); // pass control to the next handler
});
```

:::

The `app.all()` method is useful for mapping "global" logic for specific path prefixes or arbitrary matches. For example, if you put the following at the top of all other
route definitions, it requires that all routes from that point on
require authentication, and automatically load a user. Keep in mind
that these callbacks do not have to act as end-points: `loadUser`
can perform a task, then call `next()` to continue matching subsequent
routes.

```js
app.all('{*splat}', requireAuthentication, loadUser);
```

Or the equivalent:

```js
app.all('{*splat}', requireAuthentication);
app.all('{*splat}', loadUser);
```

Another example is white-listed "global" functionality.
The example is similar to the ones above, but it only restricts paths that start with
"/api":

```js
app.all('/api/{*splat}', requireAuthentication);
```

### app.delete()

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Routes HTTP DELETE requests to the specified path with the specified callback functions.
For more information, see the [routing guide](/guide/routing).

#### Example

::: code-group

```js [JavaScript]
app.delete('/', (req, res) => {
  res.send('DELETE request to homepage');
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.delete('/', (req: Request, res: Response) => {
  res.send('DELETE request to homepage');
});
```

:::

### app.disable()

**Parameters**

- **`name`** · `String`

  The name of the Boolean setting to disable; one of the properties from the [app settings
  table](#application-settings).

**Returns:** `Application`

Sets the Boolean setting `name` to `false`, where `name` is one of the properties from the [app settings table](#application-settings).
Calling `app.set('foo', false)` for a Boolean property is the same as calling `app.disable('foo')`.

For example:

```js
app.disable('trust proxy');
app.get('trust proxy');
// => false
```

### app.disabled()

**Parameters**

- **`name`** · `String`

  The name of the Boolean setting to test; one of the properties from the [app settings
  table](#application-settings).

**Returns:** `Boolean`

Returns `true` if the Boolean setting `name` is disabled (`false`), where `name` is one of the properties from
the [app settings table](#application-settings).

```js
app.disabled('trust proxy');
// => true

app.enable('trust proxy');
app.disabled('trust proxy');
// => false
```

### app.enable()

**Parameters**

- **`name`** · `String`

  The name of the Boolean setting to enable; one of the properties from the [app settings
  table](#application-settings).

**Returns:** `Application`

Sets the Boolean setting `name` to `true`, where `name` is one of the properties from the [app settings table](#application-settings).
Calling `app.set('foo', true)` for a Boolean property is the same as calling `app.enable('foo')`.

```js
app.enable('trust proxy');
app.get('trust proxy');
// => true
```

### app.enabled()

**Parameters**

- **`name`** · `String`

  The name of the setting to test; one of the properties from the [app settings
  table](#application-settings).

**Returns:** `Boolean`

Returns `true` if the setting `name` is enabled (`true`), where `name` is one of the
properties from the [app settings table](#application-settings).

```js
app.enabled('trust proxy');
// => false

app.enable('trust proxy');
app.enabled('trust proxy');
// => true
```

### app.engine()

**Parameters**

- **`ext`** · `String`

  The file extension the template engine is registered for (for example, `pug` or `html`).

- **`callback`** · `Function`

  The template engine function used to render files with the given extension.

**Returns:** `Application`

Registers the given template engine `callback` as `ext`.

By default, Express will `require()` the engine based on the file extension.
For example, if you try to render a "foo.pug" file, Express invokes the
following internally, and caches the `require()` on subsequent calls to increase
performance.

```js
app.engine('pug', require('pug').__express);
```

Use this method for engines that do not provide `.__express` out of the box,
or if you wish to "map" a different extension to the template engine.

For example, to map the EJS template engine to ".html" files:

```js
app.engine('html', require('ejs').renderFile);
```

In this case, EJS provides a `.renderFile()` method with
the same signature that Express expects: `(path, options, callback)`,
though note that it aliases this method as `ejs.__express` internally
so if you're using ".ejs" extensions you don't need to do anything.

The extension of a view matches a registered engine whatever its case: an engine
registered as `HTML` renders `user.html`, and one registered as `html` renders
`page.HTML`. An engine registered in the same case wins. File names keep their case,
so with `app.set('view engine', 'Html')`, `res.render('page')` looks for `page.Html`.
Express 5.3.0 matched the case exactly and tried `require()` for any other case.

Some template engines do not follow this convention. The
[consolidate.js](https://github.com/tj/consolidate.js) library maps Node template engines to follow this convention,
so they work seamlessly with Express.

::: code-group

```js [index.cjs]
const engines = require('consolidate');
app.engine('haml', engines.haml);
app.engine('html', engines.hogan);
```

```js [index.mjs]
import engines from 'consolidate';

app.engine('haml', engines.haml);
app.engine('html', engines.hogan);
```

:::

#### Several template engines

This is a fork addition; Express 5.3.0 has no `view engines` setting.

Without it, a view name with no extension uses the `view engine` extension, and
`res.render('page')` throws "No default engine was specified" when `view engine` is not set,
whatever engines are registered. To render views of several engines by name alone, list their
extensions in the `view engines` setting:

```js
app.engine('pug', require('pug').__express);
app.engine('html', require('ejs').renderFile);
app.set('view engine', 'pug');
app.set('view engines', ['html', 'ejs']);

app.render('page', callback); // page.pug, else page.html, else page.ejs
```

A name without a known extension then tries these extensions, in this order, and renders the
first file found:

1. the `view engine` extension, when set: an app that renders a file today renders the same one;
2. each extension in `view engines`, in the order listed (with or without the leading dot;
   one already tried is skipped).

Each extension is tried in every `views` folder, in order, before the next extension, so the
`view engine` file in the second folder wins over a `view engines` file in the first. A folder's
`index` file counts for its extension, as with `view engine`.

An extension is known when an engine is registered for it (in any case), or when it is the
`view engine` extension or one in `view engines` (in any case). A name with a known extension
is looked up as before. Any other extension is part of the name: with
`app.set('view engines', ['pug'])`, `res.render('user.profile')` renders `user.profile.pug`,
where Express 5.3.0 tries to load a `profile` module.

The engine of the file found is the registered one, matched in any case, or else the module
named after the extension, loaded with `require()`, as for `view engine`. Only the found file's
engine is loaded.

When no file is found, the error lists the extensions tried, in order:

```
Failed to lookup view "page" in views directory "/app/views" with extension ".pug", ".html" or ".ejs"
```

With the `view cache` setting on, the file found is cached under the view name, so adding a
file for an earlier extension later has no effect until restart. A failed lookup is not cached.
Sub-apps inherit `view engines` and the parent's engines, but not `views`, which has a default.

### app.error()

**Parameters**

- **`path`** · `String | RegExp | Array` · _optional_, default `'/'`

  The path the error handlers are mounted at, as for [`app.use()`](#appuse).

- **`callback`** · `Function | Function[]`

  One or more error handlers, called as `(err, req, res, next)`.

**Returns:** `Application`

This is a fork addition; Express 5.3.0 has no `app.error()`.

Adds error handlers, mounted at `path` as `app.use()` mounts middleware. They run only when there
is an error, whatever the number of parameters the function declares, so a handler that leaves out
`next`, or that a wrapper, `bind`, a default or rest parameter, a compiler or a minifier gave a
different `length`, still handles errors, and never runs as a normal middleware:

```js
app.get('/', (req, res) => {
  throw new Error('boom');
});

// three parameters: with app.use(), this would run as a normal middleware
app.error((err, req, res) => {
  res.status(500).send('Something broke!');
});
```

Handlers run in the order they were added, among the middleware and routes: an error goes to the
next error handler after the point it was raised, whether it was added with `app.error()` or with
`app.use()` and four parameters. A handler calls `next(err)` to pass the error on, or `next()` to
go back to the normal middleware and routes after it. A path is matched and trimmed as for
`app.use()`, so `app.error('/api', handler)` handles errors raised under `/api` only, with
`req.baseUrl` set to `/api`. A sub-app or router passes the errors it doesn't handle to its
parent, where the parent's error handlers get them.

An error handler of four parameters added with `app.use()` keeps working as before. Routers and
Express apps can't take an error, so `app.error()` throws a `TypeError` with the code
`EXPRESS_ERR_ERROR_HANDLER_IS_ROUTER` for one (any function with a `handle` method counts as one);
a missing handler or one that isn't a function throws as `app.use()` does. See
[Writing error handlers](/guide/error-handling#writing-error-handlers).

### app.get(name)

**Parameters**

- **`name`** · `String`

  The name of the setting to read; one of the strings in the [app settings
  table](#application-settings).

**Returns:** `any`

Returns the value of `name` app setting, where `name` is one of the strings in the
[app settings table](#application-settings). For example:

```js
app.get('title');
// => undefined

app.set('title', 'My Site');
app.get('title');
// => 'My Site'
```

### app.get()

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Routes HTTP GET requests to the specified path with the specified callback functions.

For more information, see the [routing guide](/guide/routing).

#### Example

::: code-group

```js [JavaScript]
app.get('/', (req, res) => {
  res.send('GET request to homepage');
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.get('/', (req: Request, res: Response) => {
  res.send('GET request to homepage');
});
```

:::

### app.listen()

**Parameters**

- **`port`** · `Number` · optional

  The TCP port to listen on. If omitted or `0`, the OS assigns an arbitrary unused port.

- **`host`** · `String` · optional

  The host on which to accept connections.

- **`backlog`** · `Number` · optional

  The maximum length of the queue of pending connections.

- **`path`** · `String` · optional

  The path of a UNIX socket to listen on, as an alternative to host and port.

- **`callback`** · `Function` · optional

  A function called once the server is listening. If the server fails to start listening (for
  example with `EADDRINUSE`), the error is passed to this callback as its argument. Errors
  after the server is listening are not: they go to the server's own `error` listeners, as on
  a server made with `http.createServer()`. (Express 5.3.0 left its listener attached, so the
  first later error was silently dropped.)

**Returns:** `http.Server`

Binds and listens for connections on the specified host and port, or starts a
UNIX socket and listens for connections on the given path. This method is
identical to Node's [http.Server.listen()](https://nodejs.org/api/http.html#serverlisten).

If port is omitted or is 0, the operating system will assign an arbitrary unused
port, which is useful for cases like automated tasks (tests, etc.).

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

app.listen(3000); // bind and listen on a TCP port
app.listen('/tmp/sock'); // or listen on a UNIX socket
```

```js [index.mjs]
import express from 'express';

const app = express();

app.listen(3000); // bind and listen on a TCP port
app.listen('/tmp/sock'); // or listen on a UNIX socket
```

```ts [index.ts]
import express, { type Express } from 'express';

const app: Express = express();

app.listen(3000); // bind and listen on a TCP port
app.listen('/tmp/sock'); // or listen on a UNIX socket
```

:::

::: info

When the server emits an `error` event (such as `EADDRINUSE`), the error is passed to the provided
`callback`. Handle it inside the callback:

:::

```js
const server = app.listen(8080, '0.0.0.0', (error) => {
  if (error) {
    throw error; // e.g. EADDRINUSE
  }
  console.log(`Listening on ${JSON.stringify(server.address())}`);
});
```

The `app` returned by `express()` is in fact a JavaScript
`Function`, designed to be passed to Node's HTTP servers as a callback
to handle requests. This makes it easy to provide both HTTP and HTTPS versions of
your app with the same code base, as the app does not inherit from these
(it is simply a callback):

::: code-group

```js [index.cjs]
const express = require('express');
const https = require('https');
const http = require('http');
const app = express();

http.createServer(app.serverOptions(), app).listen(80);
https.createServer({ ...options, ...app.serverOptions() }, app).listen(443);
```

```js [index.mjs]
import express from 'express';
import https from 'https';
import http from 'http';

const app = express();

http.createServer(app.serverOptions(), app).listen(80);
https.createServer({ ...options, ...app.serverOptions() }, app).listen(443);
```

```ts [index.ts]
import express, { type Express } from 'express';
import https from 'https';
import http from 'http';

const app: Express = express();

http.createServer(app.serverOptions(), app).listen(80);
https.createServer({ ...options, ...app.serverOptions() }, app).listen(443);
```

:::

`app.serverOptions()` gives the server the classes `app.listen()` uses, so each `req` and `res` is made with
the app's prototypes. `http.createServer(app)` works too, and is as fast from its second request on. When
a function of yours calls the app, you need them: see [app.serverOptions()](#appserveroptions).

The `app.listen()` method returns an [http.Server](https://nodejs.org/api/http.html#class-httpserver) object and (for HTTP) is a convenience method for the following:

```js
app.listen = function () {
  const server = http.createServer(this.serverOptions(), this);
  return server.listen.apply(server, arguments);
};
```

::: info

All the forms of Node's
[http.Server.listen()](https://nodejs.org/api/http.html#serverlisten) method are in fact
actually supported.

:::

#### HTTP/2

On 6.x, an app can be given to Node's HTTP/2 servers, which call it with the
[compatibility API](https://nodejs.org/api/http2.html#compatibility-api)'s
`Http2ServerRequest` and `Http2ServerResponse`. Browsers speak HTTP/2 only over
TLS, and `allowHTTP1: true` answers clients that only speak HTTP/1.1 on the same
port. Express 5.3.0 can't route an HTTP/2 request.

```js
const http2 = require('node:http2');
const fs = require('node:fs');

http2
  .createSecureServer(
    {
      key: fs.readFileSync('key.pem'),
      cert: fs.readFileSync('cert.pem'),
      allowHTTP1: true,
      ...app.serverOptions(),
    },
    app
  )
  .listen(443);
```

[`app.serverOptions()`](#appserveroptions) may be left out. The answers are the same then, and take the
server longer.

An HTTP/2 request gets a prototype made from `app.request`, with
`Http2ServerRequest`'s own members (`url`, `method`, `headers`, `stream`,
`authority` and the rest) on it. Its response gets one made the same way from
`app.response`, with `Http2ServerResponse`'s own members, such as
`createPushResponse()`. Members added to `app.request` and `app.response`
show on both, at any time. The differences from HTTP/1.1:

- The host comes from the `:authority` pseudo-header, which HTTP/2 clients send
  instead of `Host`. Express puts it in `req.headers.host` as well, so
  `req.get('host')` and middleware find it there. It replaces a `Host` that a
  client sends too.
- The body parsers read a body that comes without `Content-Length`, which
  HTTP/2 doesn't require: a request has one unless the client ended the
  stream with its headers.
- `res.set()`, `res.setHeader()` and `res.writeHead()` drop the headers about an
  HTTP/1 connection (`Connection`, `Transfer-Encoding`, `Keep-Alive`, `Upgrade`,
  `Proxy-Connection`, `HTTP2-Settings` and `TE`), which HTTP/2 doesn't allow. So
  `res.writeHead(upstream.statusCode, upstream.headers)` can pass on the answer of
  another server.
- The answer to a `HEAD` request drops what is written or piped to it, as over
  HTTP/1.1. Node.js leaves the stream that's piped open. `req.signal` aborts once the
  client has the headers, as nobody waits for the rest.
- `req.destroy()` only stops reading the body, as Node.js does it, and the client keeps
  waiting. Answer the request, or call `res.destroy()`.
- Several values of a header that has one, such as `Location` or `ETag`, are joined
  with commas, where HTTP/1.1 sends a line for each. Node.js throws for them, unless
  the server has its `strictSingleValueFields` option set to `false`.
- When a handler fails after it has sent a part of its answer, Express closes
  the stream with `INTERNAL_ERROR`, so the client sees that the answer isn't
  whole, where it closes an HTTP/1.1 connection. To break off an answer of your
  own, use `res.stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR)`:
  `res.destroy()` without an error ends the stream as a whole answer does.
- When the client has left before its answer, `res.socket` stays and isn't writable, as
  over HTTP/1.1. Node.js takes it away. Packages such as `on-finished` and `send` ask
  for it, and left files open without it.
- `res.setHeaders()`, `res.getRawHeaderNames()`, `req.headersDistinct` and
  `req.trailersDistinct` are there, and `res.addTrailers()` takes a list of pairs, as over
  HTTP/1.1. Node's HTTP/2 classes don't have them. The names of headers are lower-case.
- `req.httpVersion` is `'2.0'`. The HTTP/1 internals Node's HTTP/2 classes
  don't have, such as `req._dump` and `res.assignSocket`, are those classes'
  own (`undefined`, or what they inherit). `req instanceof
  http.IncomingMessage` and `res instanceof http.ServerResponse` are still true,
  through `app.request` and `app.response`. `res._implicitHeader()` is there, as
  `express-session` needs it.

`express-session`, `compression`, `helmet`, `cors`, `morgan`, `passport`, `cookie-parser`,
`express-rate-limit`, `vhost` and `http-proxy-middleware` give the same answers over
HTTP/2 as over HTTP/1.1. These packages don't always:

- **`cookies`, and `cookie-session`, which uses it,** can't set a cookie over HTTP/2.
  They call the `setHeader()` of Node's HTTP/1 response on every response of an
  Express app. `cookies` throws, and `cookie-session` loses the session without an
  error. Use `express-session`.
- **`multer`, `express-fileupload` and `formidable`** read a form only when the request
  has a `Content-Length`, which browsers send. Without one, the first two find no form,
  and `formidable` fails.
- **`express-minify`** sends no body.
- **Packages that make a Fetch `Request` or `Headers` from `req.headers`,** such as
  `@react-router/express` and `better-sse`, throw: `Headers` refuses the names Node.js adds
  for HTTP/2, such as `:method`. This hides them from a copy, and `req.headers[':method']`
  still works:

  ```js
  app.use((req, res, next) => {
    for (const name of Object.keys(req.headers)) {
      if (name[0] === ':') Object.defineProperty(req.headers, name, { enumerable: false });
    }
    next();
  });
  ```

Some monitoring tools see less of an app on an HTTP/2 server than on an HTTP/1.1 one. The
reasons are in the tools (tried on 2026-12-31 with `@sentry/node` 11.28.0, `dd-trace` 6.31.0,
`elastic-apm-node` 4.20.0 and `@opentelemetry/instrumentation-http` 0.303.0):

- **Sentry** records the same routes, spans and errors.
- **Datadog** loses the trace of a request that a handler answers without calling `next()`,
  unless its spans for middleware are off: `tracer.use('router', { middleware: false })`.
  Its App and API Protection blocks the same requests.
- **Elastic APM** records each request as `GET unknown route`.
- **OpenTelemetry**'s HTTP instrumentation doesn't watch HTTP/2 servers.

Behind a proxy that speaks HTTP/2 with the browser and HTTP/1.1 with the app, none of this
applies.

### app.listRoutes()

**Returns:** `Array`

This is a fork addition; Express 5.3.0 has no `app.listRoutes()`.

Lists the routes registered on the app, and the routers and apps mounted on it, in the order they
were added: one `{ path, methods, router }` object per path. See
[`router.listRoutes()`](/api/router#routerlistroutes) for what each property is, and what is left
out.

```js
const app = express();
const admin = express();

app.get('/', home);
app.use('/admin', admin);
admin.get('/users', listUsers);

console.log(app.listRoutes());
// [
//   { path: '/', methods: ['GET', 'HEAD'], router: undefined },
//   { path: '/admin', methods: undefined, router: admin }
// ]
```

Nested routes are not expanded. To list a whole app, call `listRoutes()` on each `router`:

```js
function list(app, prefix = '') {
  return app.listRoutes().flatMap(({ path, methods, router }) => {
    const full = `${prefix}${path}`;
    if (!router) return methods.map((method) => `${method} ${full}`);
    // a router or an app of another package may have no listRoutes()
    return router.listRoutes ? list(router, full) : [];
  });
}
```

A mounted app's `router` is the app itself. Its own router is neither created nor read, so listing
an app never fixes its `case sensitive routing`, `strict routing` and `strict mount routing`
settings: an app that has no routes yet is listed as having none, and can still be set up.

`app.all()` adds a handler for each HTTP method, so its entry lists them all; `app.route(path).all()`
is listed as `'*'`.

### app.METHOD()

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Routes an HTTP request, where METHOD is the HTTP method of the request, such as GET,
PUT, POST, and so on, in lowercase. Thus, the actual methods are `app.get()`,
`app.post()`, `app.put()`, and so on. See [Routing methods](#routing-methods) below for the complete list.

String route patterns match the whole request path. For example, `app.get('/apple', ...)` matches
`/apple`, but not `/apple/images`. With the same path, [app.use()](#appuse) matches both.

Regular expressions can match part of the path. `app.get(/apple/, ...)` matches `/apple/images`.
Use `^` and `$` for a full match: `app.get(/^\/apple$/, ...)` matches only `/apple`.

#### Routing methods

Express has a routing method for each of these HTTP methods: the methods HTTP itself defines that reach a request handler (RFC 9110; Node handles `CONNECT` itself), `PATCH` and `QUERY`:

<div class="columns-2">

- [`delete`](#appdelete)
- [`get`](#appget)
- `head`
- `options`
- `patch`
- [`post`](#apppost)
- [`put`](#appput)
- [`query`](#appquery)
- `trace`

</div>

Any other method Node supports (`http.METHODS`: `PROPFIND`, `MKCOL`, `M-SEARCH`, `LOCK`, ...) goes through `app.method(method, path, callback [, callback ...])`, which takes the method in any letter case and otherwise works as the routing methods do. A method Node doesn't support throws a `TypeError` with the code `EXPRESS_ERR_UNKNOWN_METHOD`. Express 5 had a routing method for every method Node supports, and `app.bind()` for `BIND` replaced `Function.prototype.bind` on the app (6.x, [pillarjs/router#129](https://github.com/pillarjs/router/issues/129)).

The API documentation has explicit entries only for the most popular HTTP methods `app.get()`,
`app.post()`, `app.put()`, `app.delete()`, and `app.query()`.
However, the other methods listed above work in exactly the same way.

::: code-group

```js [JavaScript]
app.get('/', (req, res) => {
  res.send('GET request to homepage');
});

app.post('/', (req, res) => {
  res.send('POST request to homepage');
});

// any other method Node supports
app.method('M-SEARCH', '/', (req, res) => { // [!code ++]
  res.send('M-SEARCH request to homepage');
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.get('/', (req: Request, res: Response) => {
  res.send('GET request to homepage');
});

app.post('/', (req: Request, res: Response) => {
  res.send('POST request to homepage');
});

// any other method Node supports
app.method('M-SEARCH', '/', (req: Request, res: Response) => {
  res.send('M-SEARCH request to homepage');
});
```

:::

::: info

The `app.get()` function is automatically called for the HTTP `HEAD` method in addition to the
`GET` method if `app.head()` was not called for the path before `app.get()`.

:::

The method, `app.all()`, is not derived from any HTTP method and loads middleware at
the specified path for _all_ HTTP request methods.
For more information, see [app.all](#appall).

For more information on routing, see the [routing guide](/guide/routing).

### app.param()

**Parameters**

- **`name`** · `String | String[]`

  The name of the route parameter, or an array of names.

- **`callback`** · `Function`

  The trigger called as `callback(req, res, next, value, name)`: the request object, the
  response object, the next middleware, the value of the parameter, and the name of the
  parameter, in that order.

Add callback triggers to [route parameters](/guide/routing#route-parameters), where `name` is the name of the parameter or an array of them, and `callback` is the callback function. The parameters of the callback function are the request object, the response object, the next middleware, the value of the parameter and the name of the parameter, in that order.

If `name` is an array, the `callback` trigger is registered for each parameter declared in it, in the order in which they are declared. Furthermore, for each declared parameter except the last one, a call to `next` inside the callback will call the callback for the next declared parameter. For the last parameter, a call to `next` will call the next middleware in place for the route currently being processed, just like it would if `name` were just a string.

For example, when `:user` is present in a route path, you may map user loading logic to automatically provide `req.user` to the route, or perform validations on the parameter input.

```js
app.param('user', (req, res, next, id) => {
  // try to get the user details from the User model and attach it to the request object
  User.find(id, (err, user) => {
    if (err) {
      next(err);
    } else if (user) {
      req.user = user;
      next();
    } else {
      next(new Error('failed to load user'));
    }
  });
});
```

Param callback functions are local to the router on which they are defined. They are not inherited by mounted apps or routers, nor are they triggered for route parameters inherited from parent routers. Hence, param callbacks defined on `app` will be triggered only by route parameters defined on `app` routes.

All param callbacks will be called before any handler of any route in which the param occurs, and they will each be called only once in a request-response cycle, even if the parameter is matched in multiple routes, as shown in the following examples.

::: code-group

```js [JavaScript]
app.param('id', (req, res, next, id) => {
  console.log('CALLED ONLY ONCE');
  next();
});

app.get('/user/:id', (req, res, next) => {
  console.log('although this matches');
  next();
});

app.get('/user/:id', (req, res) => {
  console.log('and this matches too');
  res.end();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.param('id', (req: Request, res: Response, next: NextFunction, id: string) => {
  console.log('CALLED ONLY ONCE');
  next();
});

app.get('/user/:id', (req: Request, res: Response, next: NextFunction) => {
  console.log('although this matches');
  next();
});

app.get('/user/:id', (req: Request, res: Response) => {
  console.log('and this matches too');
  res.end();
});
```

:::

On `GET /user/42`, the following is printed:

```
CALLED ONLY ONCE
although this matches
and this matches too
```

::: code-group

```js [JavaScript]
app.param(['id', 'page'], (req, res, next, value) => {
  console.log('CALLED ONLY ONCE with', value);
  next();
});

app.get('/user/:id/:page', (req, res, next) => {
  console.log('although this matches');
  next();
});

app.get('/user/:id/:page', (req, res) => {
  console.log('and this matches too');
  res.end();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.param(['id', 'page'], (req: Request, res: Response, next: NextFunction, value: string) => {
  console.log('CALLED ONLY ONCE with', value);
  next();
});

app.get('/user/:id/:page', (req: Request, res: Response, next: NextFunction) => {
  console.log('although this matches');
  next();
});

app.get('/user/:id/:page', (req: Request, res: Response) => {
  console.log('and this matches too');
  res.end();
});
```

:::

On `GET /user/42/3`, the following is printed:

```
CALLED ONLY ONCE with 42
CALLED ONLY ONCE with 3
although this matches
and this matches too
```

### app.path()

**Returns:** `String`

Returns the canonical path of the app, a string.

::: code-group

```js [index.js]
const app = express();
const blog = express();
const blogAdmin = express();

app.use('/blog', blog);
blog.use('/admin', blogAdmin);

console.log(app.path()); // ''
console.log(blog.path()); // '/blog'
console.log(blogAdmin.path()); // '/blog/admin'
```

```ts [index.ts]
import express, { type Express } from 'express';

const app: Express = express();
const blog: Express = express();
const blogAdmin: Express = express();

app.use('/blog', blog);
blog.use('/admin', blogAdmin);

console.log(app.path()); // ''
console.log(blog.path()); // '/blog'
console.log(blogAdmin.path()); // '/blog/admin'
```

:::

The path never ends with a slash, so you can put another path behind it, as in `res.redirect(req.app.path() + '/login')`:
an app mounted at `/` has the path `''`, and an app mounted at `/admin` inside it has the path `/admin`.

The behavior of this method can become very complicated in complex cases of mounted apps:
it is usually better to use [req.baseUrl](/api/request#reqbaseurl) to get the canonical path of the app.

### app.post()

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Routes HTTP POST requests to the specified path with the specified callback functions.
For more information, see the [routing guide](/guide/routing).

#### Example

::: code-group

```js [JavaScript]
app.post('/', (req, res) => {
  res.send('POST request to homepage');
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.post('/', (req: Request, res: Response) => {
  res.send('POST request to homepage');
});
```

:::

### app.put()

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Routes HTTP PUT requests to the specified path with the specified callback functions.

#### Example

::: code-group

```js [JavaScript]
app.put('/', (req, res) => {
  res.send('PUT request to homepage');
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.put('/', (req: Request, res: Response) => {
  res.send('PUT request to homepage');
});
```

:::

### app.query()

**Requires:** Node.js >=22.2.0 for QUERY requests to arrive; `app.query()` itself always exists (6.x)

**Parameters**

- **`path`** · `String | RegExp | Array`

  The path to match for this route: a string, a regular expression, or an array of either.
  String patterns match the whole request path. See [Path examples](#path-examples) for syntax.

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Routes HTTP QUERY requests to the specified path with the specified callback functions.
For more information, see the [routing guide](/guide/routing).

::: danger

The HTTP QUERY method was standardized on June 15, 2026 as [RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html).
Client and intermediary support is still limited. Verify that your target environments support the QUERY verb before relying on it in production.

:::

The HTTP QUERY method ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008.html)) is designed for
queries whose input is too large or too sensitive to encode in the URL. Unlike `GET`, a QUERY
request carries a body containing the query input. Unlike `POST`, it is explicitly **safe and
idempotent**, intermediaries and caches can retry it automatically, and the response is cacheable
(with the request body included in the cache key).

Use `app.query()` when query parameters would exceed URL length limits, contain sensitive data that
should not appear in server logs or browser history, or are too complex to express cleanly as a URL
query string, such as deeply nested filters or structured criteria.

Because the query input travels in the request body, `req.body` is `undefined` until you mount a
body-parsing middleware such as [`express.json()`](/api/express#expressjson) or
[`express.urlencoded()`](/api/express#expressurlencoded) that matches the request's `Content-Type`.

#### Example

::: code-group

```js [index.js]
app.use(express.json()); // populate req.body for application/json payloads

app.query('/search', (req, res) => {
  // complex filter criteria arrive in req.body, not the URL
  const results = db.search(req.body);
  res.json(results);
});
```

```ts [index.ts]
import express, { type Request, type Response } from 'express';

app.use(express.json()); // populate req.body for application/json payloads

app.query('/search', (req: Request, res: Response) => {
  // complex filter criteria arrive in req.body, not the URL
  const results = db.search(req.body);
  res.json(results);
});
```

:::

### app.render()

**Parameters**

- **`view`** · `String`

  The name of the view to render.

- **`locals`** · `Object` · optional

  An object whose properties define local variables for the view.

- **`callback`** · `Function`

  The callback invoked as `callback(err, html)` with the rendered HTML.

  The view's file is looked up with `fs.stat` on its first render, so a missing view reaches the callback after `app.render()` returns: pass the error on (`next(err)` in a route), since a throw from the callback ends the process. Express 5 looked it up before `app.render()` returned.

Returns the rendered HTML of a view via the `callback` function. It accepts an optional parameter
that is an object containing local variables for the view. It is like [res.render()](/api/response#resrender),
except it cannot send the rendered view to the client on its own.

::: info

Think of `app.render()` as a utility function for generating rendered view strings. Internally
`res.render()` uses `app.render()` to render views.

:::

::: warning

The `view` argument performs file system operations like reading a file from disk and evaluating
Node.js modules, and as so for security reasons should not contain input from the end-user.

:::

::: warning

The `locals` object is used by view engines to render a response. The object keys may be
particularly sensitive and should not contain user-controlled input, as it may affect the
operation of the view engine or provide a path to cross-site scripting. Consult the documentation
for the used view engine for additional considerations.

:::

::: danger

The local variable `cache` is reserved for enabling view cache. Set it to `true`, if you want to
cache view during development; view caching is enabled in production by default.

A cached view is looked up again when what it was found with changes: `app.engine()` replacing the
engine for its extension (in this app or, for a mounted app, its parent), or the `views`,
`view engine`, `view engines` or `view` setting. Express 5.3.0 kept using the old engine and file.

:::

```js
app.render('email', (err, html) => {
  // ...
});

app.render('email', { name: 'Tobi' }, (err, html) => {
  // ...
});
```

### app.route()

**Parameters**

- **`path`** · `String`

  The path of the route to create.

**Returns:** `Route`

Returns an instance of a single route, which you can then use to handle HTTP verbs with optional middleware.
Use `app.route()` to avoid duplicate route names (and thus typo errors).

::: code-group

```js [JavaScript]
const app = express();

app
  .route('/events')
  .all((req, res, next) => {
    // runs for all HTTP verbs first
    // think of it as route specific middleware!
  })
  .get((req, res, next) => {
    res.json({});
  })
  .post((req, res, next) => {
    // maybe add a new event...
  });
```

```ts [TypeScript]
import express, { type Express, type Request, type Response, type NextFunction } from 'express';

const app: Express = express();

app
  .route('/events')
  .all((req: Request, res: Response, next: NextFunction) => {
    // runs for all HTTP verbs first
    // think of it as route specific middleware!
  })
  .get((req: Request, res: Response, next: NextFunction) => {
    res.json({});
  })
  .post((req: Request, res: Response, next: NextFunction) => {
    // maybe add a new event...
  });
```

:::

### app.serverOptions()

**Returns:** `Object`

This is a fork addition; Express 5.3.0 has no `app.serverOptions()`.

Returns `{ IncomingMessage, ServerResponse, Http2ServerRequest, Http2ServerResponse }`: classes that make
each request's `req` and `res` with the app's prototypes. `app.listen()` gives its server the first two,
and the last two are for HTTP/2 (6.x). Pass them all to the function that makes your server, along with
the app; it takes the ones it needs:

```js
const http = require('node:http');
const https = require('node:https');

http.createServer(app.serverOptions(), app).listen(80);
https.createServer({ key, cert, ...app.serverOptions() }, app).listen(443);
```

```js
const http2 = require('node:http2');

http2.createSecureServer({ key, cert, allowHTTP1: true, ...app.serverOptions() }, app).listen(443);
```

Without them, Node.js makes `req` and `res` with its own classes, and the app changes their prototypes
on every request. On Node.js 24 that takes about 2.5 µs per request: timed on a CI runner on 2026-12-27
(Node.js 24.24, without the network or HTTP parsing), a route that sends "Hello World!" took 7.8 µs,
against 5.3 µs with the app's classes. On Node.js 20 to 23 it makes a small app
[about four times slower](/fork/benchmarks#on-nodejs-22). Responses are the same either way.

`http.createServer(app)` needs no options: the app gives the server its classes on the first request. It
does that only when it is the server's one `request` listener. An HTTP/2 server always needs them, as
Node.js looks at its options once, before the first request. So use `app.serverOptions()` for HTTP/2, and
when a function of yours calls the app:

```js
http.createServer(app.serverOptions(), (req, res) => {
  // something of your own first
  app(req, res);
}).listen(80);
```

Do the same for Socket.IO, which puts a function of its own in front of the app:

```js
const server = http.createServer(app.serverOptions(), app);
const io = new Server(server);
```

A request that Node.js gives to the server's `upgrade` listener, as for a WebSocket, has Node.js's own
class, as in Express 5.3.0.

### app.set()

**Parameters**

- **`name`** · `String`

  The name of the setting to assign. Certain names configure the server's behavior; see the [app
  settings table](#application-settings).

- **`value`** · `any`

  The value to assign to the setting.

**Returns:** `Application`

Assigns setting `name` to `value`. You may store any value that you want,
but certain names can be used to configure the behavior of the server. These
special names are listed in the [app settings table](#application-settings).

Calling `app.set('foo', true)` for a Boolean property is the same as calling
`app.enable('foo')`. Similarly, calling `app.set('foo', false)` for a Boolean
property is the same as calling `app.disable('foo')`.

Retrieve the value of a setting with [`app.get()`](#appgetname).

```js
app.set('title', 'My Site');
app.get('title'); // "My Site"
```

#### Application Settings

The following table lists application settings.

::: info

Sub-apps will:

- Not inherit the value of settings that have a default value. You must set the value in the sub-app.
- Inherit the value of settings with no default value; these are explicitly noted in the table below.
- Inherit `case sensitive routing`, `strict routing` and `strict mount routing` unless those settings are explicitly set on the sub-app. These values configure the sub-app's router when it is created; mounting does not reconfigure an existing router. If a parent uses path-specific middleware to protect a sub-app, apply that middleware to the full mount path of the sub-app rather than to a narrower path inside it.

Exceptions: Sub-apps will inherit the value of `trust proxy` even though it has a default value (for backward-compatibility);
Sub-apps will not inherit the value of `view cache` in production (when `NODE_ENV` is "production").

:::

**Settings**

- **`case sensitive routing`** · `Boolean` · default: N/A (undefined)

  Enable case sensitivity. When enabled, "/Foo" and "/foo" are different routes. When disabled, "/Foo" and "/foo" are treated the same.

  This setting is read when the app first creates its router, and again when the app is mounted with `parent.use()`. Adding a route or middleware, calling `app.param()`, accessing `app.router`, or handling a request can create the router. Set it before any of these operations, or before the mount. Changing it afterwards has no effect on routing, including routes added later.

  ::: info

  Sub-apps inherit this setting unless they explicitly set their own value. All of a sub-app's routes follow the value it has when it is mounted, including the routes it added before the mount (6.x; Express 5 kept the value the sub-app's router was created with, though `subApp.get('case sensitive routing')` reported the inherited one). A sub-app that is already mounted can't be mounted under another app whose value differs, unless it sets its own: `app.use()` throws `EXPRESS_ERR_CONFLICTING_ROUTING_SETTING`.

  :::

- **`env`** · `String` · default: process.env.NODE_ENV (NODE_ENV environment variable) or "production" if NODE_ENV is not set.

  Environment mode. Without `NODE_ENV`, Express 6 runs in production mode (Express 5 ran in development mode); set `NODE_ENV=development` while developing to get stack traces in error pages and templates read on every render. See [Production best practices: performance and reliability](/advanced/best-practice-performance#things-to-do-in-your-environment--setup).

- **`etag`** · `Boolean | String | Function` · default: `weak`

  Set the ETag response header, on successful responses to `GET`, `HEAD` and `QUERY` requests (6.x; 5.x on every response). For possible values, see the `etag` options table below. [More about the HTTP ETag header](https://en.wikipedia.org/wiki/HTTP_ETag).

- **`jsonp callback name`** · `String` · default: `"callback"`

  Specifies the default JSONP callback name.

- **`json escape`** · `Boolean` · default: N/A (undefined)

  Enable escaping JSON responses from the `res.json`, `res.jsonp`, and `res.send` APIs. This will escape the characters `<`, `>`, and `&` as Unicode escape sequences in JSON. The purpose of this is to assist with [mitigating certain types of persistent XSS attacks](https://blog.mozilla.org/security/2017/07/18/web-service-audits-firefox-accounts/) when clients sniff responses for HTML.

  ::: info

  Sub-apps will inherit the value of this setting.

  :::

- **`json replacer`** · `Function | Array` · default: N/A (undefined)

  The ['replacer' argument used by `JSON.stringify`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#the_replacer_parameter). Not used when `json serializer` is set.

  ::: info

  Sub-apps will inherit the value of this setting.

  :::

- **`json serializer`** · `Function` · default: N/A (undefined)

  A function that turns the value given to `res.json()`, `res.jsonp()` or `res.send(object)` into the JSON text sent, in place of `JSON.stringify`. It is called as `serializer(value, res)` and returns a string (or `undefined`, for no body, as `JSON.stringify(undefined)` does). `json escape` still applies to what it returns; `json replacer` and `json spaces` are not used. What it throws goes to the error handler.

  A schema-compiled serializer such as [fast-json-stringify](https://www.npmjs.com/package/fast-json-stringify) skips the type checks `JSON.stringify` makes on every value, and drops properties the schema doesn't list. `res` gives the serializer the request (`res.req`) and `res.locals`, for output that depends on them.

  ```js
  const fastJson = require('fast-json-stringify');
  const stringifyUser = fastJson({
    type: 'object',
    properties: { id: { type: 'integer' }, name: { type: 'string' } }
  });

  app.set('json serializer', (value, res) =>
    res.locals.schema === 'user' ? stringifyUser(value) : JSON.stringify(value));
  ```

  `JSON.stringify` itself can be the setting: it takes `res` as its replacer argument and ignores it, as it ignores any object that is not a function or an array.

  ::: info

  Sub-apps will inherit the value of this setting. This fork's 6.x only; Express 5 has no such setting.

  :::

- **`json spaces`** · `Number | String` · default: N/A (undefined)

  The ['space' argument used by `JSON.stringify`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#the_space_parameter). This is typically set to the number of spaces to use to indent prettified JSON. Not used when `json serializer` is set.

  ::: info

  Sub-apps will inherit the value of this setting.

  :::

- **`query parser`** · `Boolean | String | Function` · default: `"simple"`

  Disable query parsing by setting the value to `false`, or set the query parser to use either "simple" or "extended" or a custom query string parsing function. The simple query parser is based on Node's native query parser, [querystring](https://nodejs.org/api/querystring.html). The extended query parser is based on [qs](https://github.com/abedmurrar/qs). A custom query string parsing function will receive the complete query string, and must return an object of query keys and their values.

- **`strict routing`** · `Boolean` · default: N/A (undefined)

  Enable strict routing. When enabled, the router treats "/foo" and "/foo/" as different. Otherwise, the router treats "/foo" and "/foo/" as the same.

  This setting is read when the app first creates its router, and again when the app is mounted with `parent.use()`. Adding a route or middleware, calling `app.param()`, accessing `app.router`, or handling a request can create the router. Set it before any of these operations, or before the mount. Changing it afterwards has no effect on routing, including routes added later.

  ::: info

  Sub-apps inherit this setting unless they explicitly set their own value. All of a sub-app's routes follow the value it has when it is mounted, including the routes it added before the mount (6.x; Express 5 kept the value the sub-app's router was created with, though `subApp.get('strict routing')` reported the inherited one). A sub-app that is already mounted can't be mounted under another app whose value differs, unless it sets its own: `app.use()` throws `EXPRESS_ERR_CONFLICTING_ROUTING_SETTING`.

  :::

- **`strict mount routing`** · `Boolean` · default: N/A (undefined)

  With `strict routing`, be strict about the mount path too. When the app is mounted with `parent.use('/blog', app)`, a request for `/blog` (nothing after the mount path) matches only the app's routes for `''`, so `app.get('/')` answers `/blog/` and not `/blog`. Without it, the app's `/` route answers both, as in Express 5.3.0 ([#2281](https://github.com/expressjs/express/issues/2281)). It gives the app's router the [`strictMount`](/api/router#router) option, and is read when the router is created and when the app is mounted, like `strict routing`. Without `strict routing` it does nothing. Not in Express 5.3.0.

  ::: info

  Sub-apps inherit this setting unless they explicitly set their own value, and follow the value they have when they are mounted, as with `strict routing`.

  :::

- **`subdomain offset`** · `Number` · default: `2`

  The number of dot-separated parts of the host to remove to access subdomain.

- **`trust proxy`** · `Boolean | String | Number | Function | Array` · default: false (disabled)

  Indicates the app is behind a front-facing proxy, and to use the `X-Forwarded-*` headers to determine the connection and the IP address of the client.

  ::: info

  `X-Forwarded-*` headers are easily spoofed and the detected IP addresses are unreliable.

  :::

  When enabled, Express attempts to determine the IP address of the client connected through the front-facing proxy, or series of proxies. The `req.ips` property, then contains an array of IP addresses the client is connected through. To enable it, use the values described in the trust proxy options table below. The `trust proxy` setting is implemented using the [proxy-addr](https://github.com/abedmurrar/proxy-addr) package. For more information, see its documentation.

  ::: info

  Sub-apps _will_ inherit the value of this setting, even though it has a default value.

  :::

- **`views`** · `String | Array` · default: process.cwd() + '/views'

  A directory or an array of directories for the application's views. If an array, the views are looked up in the order they occur in the array.

- **`view cache`** · `Boolean` · default: true in production, otherwise undefined.

  Enables view template compilation caching.

  ::: info

  Sub-apps will not inherit the value of this setting in production (when `NODE_ENV` is "production").

  :::

- **`view engine`** · `String` · default: N/A (undefined)

  The default engine extension to use when omitted.

  ::: info

  Sub-apps will inherit the value of this setting.

  :::

- **`view engines`** · `String | Array` · default: N/A (undefined) · fork addition

  More engine extensions to try, in order, for a view name without a known extension.
  Off unless it lists at least one extension. See [Several template engines](#several-template-engines).

  ::: info

  Sub-apps will inherit the value of this setting.

  :::

#### Options for `trust proxy` setting

Read [Express behind proxies](/guide/behind-proxies) for more information.

**Boolean**: If `true`, the client's IP address is understood as the left-most entry in the `X-Forwarded-*` header. If `false`, the app is understood as directly facing the Internet and the client's IP address is derived from `req.connection.remoteAddress`. This is the default setting.

**String / String containing comma-separated values / Array of strings**: An IP address, subnet, or an array of IP addresses, and subnets to trust. Pre-configured subnet names are:

- loopback - `127.0.0.1/8`, `::1/128`
- linklocal - `169.254.0.0/16`, `fe80::/10`
- uniquelocal - `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`

Set IP addresses in any of the following ways:

Specify a single subnet:

```js
app.set('trust proxy', 'loopback');
```

Specify a subnet and an address:

```js
app.set('trust proxy', 'loopback, 123.123.123.123');
```

Specify multiple subnets as CSV:

```js
app.set('trust proxy', 'loopback, linklocal, uniquelocal');
```

Specify multiple subnets as an array:

```js
app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);
```

When specified, the IP addresses or the subnets are excluded from the address determination process, and the untrusted IP address nearest to the application server is determined as the client's IP address.

**Number**: not supported. `app.set('trust proxy', 1)` throws a `TypeError` with the code `EXPRESS_ERR_TRUST_PROXY_HOP_COUNT`. Express 5 trusted the nearest *n* hops (the connection, then `X-Forwarded-For` from the right), whoever wrote them, so a client that reached the app through fewer proxies than that could choose `req.ip`. List the proxies' addresses or subnets instead, as above (`'loopback'` for a proxy on the same machine), or use a function.

**Function**: Custom trust implementation. Use this only if you know what you are doing.

```js
app.set('trust proxy', (ip) => {
  if (ip === '127.0.0.1' || ip === '123.123.123.123')
    return true; // trusted IPs
  else return false;
});
```

#### Options for `etag` setting

::: info

These settings apply only to dynamic files, not static files. The `express.static` middleware ignores these settings.

:::

The ETag functionality is implemented using the [etag](https://github.com/abedmurrar/etag) package. For more information, see its documentation.

**Values**

- **`Boolean`**

  `true` enables weak ETag. This is the default setting. `false` disables ETag altogether.

- **`String`**

- **`Function`**

  Custom ETag function implementation. Use this only if you know what you are doing.

```js
app.set('etag', (body, encoding) => {
  return generateHash(body, encoding); // consider the function is defined
});
```

### app.use()

**Parameters**

- **`path`** · `String | RegExp | Array` · optional

  The path for which the middleware function is invoked; can be any of: a string representing a
  path, a path pattern, a regular expression pattern to match paths, or an array of combinations
  of any of the above. For examples, see [Path examples](#path-examples).

- **`callback`** · `Function | Function[]`

  Callback functions; can be: a middleware function, a series of middleware functions (separated
  by commas), an array of middleware functions, or a combination of all of the above. You can
  provide multiple callback functions that behave just like middleware, except that these
  callbacks can invoke `next('route')` to bypass the remaining route callback(s). You can use
  this mechanism to impose pre-conditions on a route, then pass control to subsequent routes if
  there is no reason to proceed with the current route. Since [router](/api/router) and
  [app](/api/application) implement the middleware interface, you can use them as you would any
  other middleware function. For examples, see [Middleware callback function
  examples](#middleware-callback-function-examples).

Mounts the specified [middleware](/guide/using-middleware) function or functions
at the specified path:
the middleware function is executed when the base of the requested path matches `path`.

#### Description

With a string path, `app.use()` matches that path and its subpaths. For example,
`app.use('/apple', ...)` matches `/apple`, `/apple/images`, and `/apple/images/news`,
but not `/apples`.

Since `path` defaults to "/", middleware mounted without a path will be executed for every request to the app.
For example, this middleware function will be executed for _every_ request to the app:

::: code-group

```js [JavaScript]
app.use((req, res, next) => {
  console.log('Time: %d', Date.now());
  next();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use((req: Request, res: Response, next: NextFunction) => {
  console.log('Time: %d', Date.now());
  next();
});
```

:::

::: info

Sub-apps will:

- Not inherit the value of settings that have a default value. You must set the value in the sub-app.
- Inherit the value of settings with no default value.

For details, see [Application settings](#application-settings).

:::

Middleware functions are executed sequentially, therefore the order of middleware inclusion is important.

::: code-group

```js [JavaScript]
// this middleware will not allow the request to go beyond it
app.use((req, res, next) => {
  res.send('Hello World');
});

// requests will never reach this route
app.get('/', (req, res) => {
  res.send('Welcome');
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

// this middleware will not allow the request to go beyond it
app.use((req: Request, res: Response, next: NextFunction) => {
  res.send('Hello World');
});

// requests will never reach this route
app.get('/', (req: Request, res: Response) => {
  res.send('Welcome');
});
```

:::

**Error-handling middleware**

Error-handling middleware always takes _four_ arguments. You must provide four arguments to identify it as an error-handling middleware function. Even if you don't need to use the `next` object, you must specify it to maintain the signature. Otherwise, the `next` object will be interpreted as regular middleware and will fail to handle errors. For details about error-handling middleware, see: [Error handling](/guide/error-handling).

Define error-handling middleware functions in the same way as other middleware functions, except with four arguments instead of three, specifically with the signature `(err, req, res, next)`):

::: code-group

```js [JavaScript]
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).send('Something broke!');
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  console.error(err.stack);
  res.status(500).send('Something broke!');
});
```

:::

#### Path examples

The following table provides some simple examples of valid `path` values for
mounting middleware.

**Path**: Matches the exact path `/abcd` and any sub-paths starting with `/abcd/` (for example, `/abcd/foo`):

::: code-group

```js [JavaScript]
app.use('/abcd', (req, res, next) => {
  next();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use('/abcd', (req: Request, res: Response, next: NextFunction) => {
  next();
});
```

:::

**Path Pattern**: This will match paths starting with `/abcd` and `/abd`:

::: code-group

```js [JavaScript]
app.use('/ab{c}d', (req, res, next) => {
  next();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use('/ab{c}d', (req: Request, res: Response, next: NextFunction) => {
  next();
});
```

:::

**Regular Expression**: This will match paths starting with `/abc` and `/xyz`:

::: code-group

```js [JavaScript]
app.use(/\/abc|\/xyz/, (req, res, next) => {
  next();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use(/\/abc|\/xyz/, (req: Request, res: Response, next: NextFunction) => {
  next();
});
```

:::

**Array**: This will match paths starting with `/abcd`, `/xyza`, `/lmn`, and `/pqr`:

::: code-group

```js [JavaScript]
app.use(['/abcd', '/xyza', /\/lmn|\/pqr/], (req, res, next) => {
  next();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use(['/abcd', '/xyza', /\/lmn|\/pqr/], (req: Request, res: Response, next: NextFunction) => {
  next();
});
```

:::

#### Middleware callback function examples

The following table provides some simple examples of middleware functions that
can be used as the `callback` argument to `app.use()`, `app.METHOD()`, and `app.all()`.

**Single Middleware**: You can define and mount a middleware function locally.

::: code-group

```js [JavaScript]
app.use((req, res, next) => {
  next();
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.use((req: Request, res: Response, next: NextFunction) => {
  next();
});
```

:::

A router is valid middleware.

::: code-group

```js [JavaScript]
const router = express.Router();
router.get('/', (req, res, next) => {
  next();
});
app.use(router);
```

```ts [TypeScript]
import express, { type Request, type Response, type NextFunction } from 'express';

const router = express.Router();
router.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});
app.use(router);
```

:::

An Express app is valid middleware.

::: code-group

```js [JavaScript]
const subApp = express();
subApp.get('/', (req, res, next) => {
  next();
});
app.use(subApp);
```

```ts [TypeScript]
import express, { type Express, type Request, type Response, type NextFunction } from 'express';

const subApp: Express = express();
subApp.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});
app.use(subApp);
```

:::

**Series of Middleware**: You can specify more than one middleware function at the same mount path.

::: code-group

```js [JavaScript]
const r1 = express.Router();
r1.get('/', (req, res, next) => {
  next();
});

const r2 = express.Router();
r2.get('/', (req, res, next) => {
  next();
});

app.use(r1, r2);
```

```ts [TypeScript]
import express, { type Request, type Response, type NextFunction } from 'express';

const r1 = express.Router();
r1.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

const r2 = express.Router();
r2.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

app.use(r1, r2);
```

:::

**Array**: Use an array to group middleware logically.

::: code-group

```js [JavaScript]
const r1 = express.Router();
r1.get('/', (req, res, next) => {
  next();
});

const r2 = express.Router();
r2.get('/', (req, res, next) => {
  next();
});

app.use([r1, r2]);
```

```ts [TypeScript]
import express, { type Request, type Response, type NextFunction } from 'express';

const r1 = express.Router();
r1.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

const r2 = express.Router();
r2.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

app.use([r1, r2]);
```

:::

**Combination**: You can combine all the above ways of mounting middleware.

::: code-group

```js [JavaScript]
function mw1(req, res, next) {
  next();
}
function mw2(req, res, next) {
  next();
}

const r1 = express.Router();
r1.get('/', (req, res, next) => {
  next();
});

const r2 = express.Router();
r2.get('/', (req, res, next) => {
  next();
});

const subApp = express();
subApp.get('/', (req, res, next) => {
  next();
});

app.use(mw1, [mw2, r1, r2], subApp);
```

```ts [TypeScript]
import express, { type Express, type Request, type Response, type NextFunction } from 'express';

function mw1(req: Request, res: Response, next: NextFunction) {
  next();
}
function mw2(req: Request, res: Response, next: NextFunction) {
  next();
}

const r1 = express.Router();
r1.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

const r2 = express.Router();
r2.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

const subApp: Express = express();
subApp.get('/', (req: Request, res: Response, next: NextFunction) => {
  next();
});

app.use(mw1, [mw2, r1, r2], subApp);
```

:::

Following are some examples of using the [express.static](/guide/using-middleware#built-in-middleware)
middleware in an Express app.

Serve static content for the app from the "public" directory in the application directory:

```js
// GET /style.css etc
app.use(express.static(path.join(__dirname, 'public')));
```

Mount the middleware at "/static" to serve static content only when their request path is prefixed with "/static":

```js
// GET /static/style.css etc.
app.use('/static', express.static(path.join(__dirname, 'public')));
```

Disable logging for static content requests by loading the logger middleware after the static middleware:

```js
app.use(express.static(path.join(__dirname, 'public')));
app.use(logger());
```

Serve static files from multiple directories, but give precedence to "./public" over the others:

```js
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, 'files')));
app.use(express.static(path.join(__dirname, 'uploads')));
```
