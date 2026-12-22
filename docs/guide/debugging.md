---
title: Debugging Express
description: Learn how to enable and use debugging logs in Express.js applications by setting the NODE_DEBUG environment variable for enhanced troubleshooting.
---

# Debugging Express

To see all the internal logs used in Express, set the `NODE_DEBUG` environment variable to `express:*,router,router:*` when launching your app. Express 6 logs through Node's built-in [`util.debuglog()`](https://nodejs.org/api/util.html#utildebuglogsection-callback), which reads `NODE_DEBUG`; Express 5 used the [debug](https://www.npmjs.com/package/debug) package and the `DEBUG` variable, which Express 6 no longer reads. The router keeps its own sections, `router`, `router:layer` and `router:route`, which `express:*` doesn't include.

```bash
$ NODE_DEBUG=express:*,router,router:* node index.js
```

On Windows, use the corresponding command.

```bash
> $env:NODE_DEBUG = "express:*,router,router:*"; node index.js
```

`NODE_DEBUG` is read once, when the process starts, so setting it from inside the app has no effect.

Running this command on a small app with a JSON body parser and a mounted router prints the following output:

::: code-group

```js [index.cjs]
const express = require('express');

const app = express();

app.use(express.json());

const users = express.Router();
users.get('/', (req, res) => {
  res.json([]);
});

app.use('/users', users);

app.get('/', (req, res) => {
  res.send('Hello World!');
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';

const app = express();

app.use(express.json());

const users = express.Router();
users.get('/', (req, res) => {
  res.json([]);
});

app.use('/users', users);

app.get('/', (req, res) => {
  res.send('Hello World!');
});

app.listen(3000);
```

:::

```bash
$ NODE_DEBUG=express:*,router,router:* node index.js
EXPRESS:APPLICATION 12345: set "etag" to 'weak'
EXPRESS:APPLICATION 12345: set "etag fn" to [Function: generateETag]
EXPRESS:APPLICATION 12345: set "env" to 'production'
EXPRESS:APPLICATION 12345: set "query parser" to 'simple'
EXPRESS:APPLICATION 12345: set "query parser fn" to [Function: parse]
EXPRESS:APPLICATION 12345: set "subdomain offset" to 2
EXPRESS:APPLICATION 12345: set "trust proxy" to false
EXPRESS:APPLICATION 12345: set "trust proxy fn" to [Function: trustNone]
EXPRESS:APPLICATION 12345: booting in production mode
EXPRESS:APPLICATION 12345: set "view" to [Function: View]
EXPRESS:APPLICATION 12345: set "views" to '/projects/example/views'
EXPRESS:APPLICATION 12345: set "jsonp callback name" to 'callback'
EXPRESS:APPLICATION 12345: set "view cache" to true
ROUTER 12345: use '/' jsonParser
ROUTER:LAYER 12345: new '/'
ROUTER:ROUTE 12345: new '/'
ROUTER:LAYER 12345: new '/'
ROUTER:ROUTE 12345: get /
ROUTER:LAYER 12345: new '/'
ROUTER 12345: use '/users' router
ROUTER:LAYER 12345: new '/users'
ROUTER:ROUTE 12345: new '/'
ROUTER:LAYER 12345: new '/'
ROUTER:ROUTE 12345: get /
ROUTER:LAYER 12345: new '/'
```

Each line starts with the section in capitals and the process id. When a request is then made to the app, you will see the logs specified in the Express code:

```bash
ROUTER 12345: dispatching GET /users
ROUTER 12345: jsonParser  : /users
ROUTER 12345: trim prefix (/users) from url /users
ROUTER 12345: router /users : /users
ROUTER 12345: dispatching GET /
```

To see the logs only from the router implementation, set the value of `NODE_DEBUG` to `router,router:*`. Likewise, to see logs only from the application implementation, set the value of `NODE_DEBUG` to `express:application`, and so on. Section names are case-insensitive, and `*` matches any text.

## Route warnings

This is a fork addition; Express 5.3.0 has no `express:router` section.

With `express:router` enabled (`NODE_DEBUG=express:router`, or `NODE_DEBUG=express:*`), the router
warns when a path or route is registered and can't work as written. Nothing is printed otherwise,
and the checks run only when the section is enabled, so they cost nothing per request, or at
startup when it is off.

- **A path no request can match** (expressjs/express#2511): the router matches the path of
  `req.url` as Node's HTTP server gives it, still percent-encoded. So a path whose literal text has
  a space, a control character or a non-ASCII character (clients send those percent-encoded, and
  Node rejects them raw), a `?` (it starts the query string) or a `#` (it starts the fragment), or
  that doesn't start with `/`, never matches. The warning names the character and its encoded form.
  Text inside an optional `{...}` group isn't checked, since a request can match without it.
- **A duplicate route**: the same method and the same path registered twice on the same router. The
  warning names both, by their index in the router's stack and their handler's name. The second only
  runs when the first calls `next()`, which may be what you want, so it is a warning.

```bash
$ NODE_DEBUG=express:router node index.js
EXPRESS:ROUTER 12345: route path '/foo bar' can never match: " " (U+0020) is never sent unencoded: clients percent-encode it and Node rejects it raw; write "%20"
EXPRESS:ROUTER 12345: duplicate route GET '/users/:id': registered at stack index 1 (getUser) and again at stack index 3 (getUserAgain); the second runs only when the first calls next()
```

## Debug logs in your own code

Node's [`util.debuglog()`](https://nodejs.org/api/util.html#utildebuglogsection-callback), which Express uses, is available to your application code too, with nothing to install. Create one or more loggers for a section of your choosing, and call them wherever you would otherwise use `console.log`:

::: code-group

```js [index.cjs]
const express = require('express');
const { debuglog } = require('node:util');

const debug = debuglog('myapp:server');
const app = express();

app.get('/', (req, res) => {
  debug('handling request from %s', req.ip);
  res.send('Hello World!');
});

app.listen(3000, () => {
  debug('listening on port 3000');
});
```

```js [index.mjs]
import express from 'express';
import { debuglog } from 'node:util';

const debug = debuglog('myapp:server');
const app = express();

app.get('/', (req, res) => {
  debug('handling request from %s', req.ip);
  res.send('Hello World!');
});

app.listen(3000, () => {
  debug('listening on port 3000');
});
```

:::

These statements print nothing by default. Enable them through the same `NODE_DEBUG` environment variable, using your own section:

```bash
$ NODE_DEBUG=myapp:* node index.js
```

You can enable more than one section with a comma-separated list:

```bash
$ NODE_DEBUG=myapp:*,router node index.js
```

The [debug](https://www.npmjs.com/package/debug) package still works for your own code, with its `DEBUG` variable, colors and timings; it just no longer shows Express's logs.

## Setting NODE_DEBUG in your IDE

The `NODE_DEBUG` environment variable can be set by any process launcher that supports environment variables, including the run and debug configurations of your IDE. For example, in VS Code you can set it in the `env` property of a launch configuration:

::: code-group

```json [.vscode/launch.json]
{
  "type": "node",
  "request": "launch",
  "name": "Launch Express app",
  "program": "${workspaceFolder}/index.js",
  "env": { "NODE_DEBUG": "express:*,router,router:*" }
}
```

:::

See [Node.js debugging in VS Code](https://code.visualstudio.com/docs/nodejs/nodejs-debugging) for the full list of launch options.

## Using the Node.js inspector

Debug logs show what the app did; for stepping through your code with breakpoints, use the built-in Node.js inspector. Start your app with the `--inspect` flag:

```bash
$ node --inspect index.js
```

Then attach a debugging client, such as Chrome DevTools (open `chrome://inspect`), VS Code, or any other inspector-capable tool, to set breakpoints in your route handlers and middleware, step through code, and inspect variables.

If you need to debug something that happens during startup, use `--inspect-brk` instead, which pauses execution on the first line until a debugger attaches. See the [Node.js debugging guide](https://nodejs.org/learn/getting-started/debugging) for details.

## Debugging the HTTP layer

Express runs on top of the Node.js `http` module, which has its own debugging facilities that work with any Express app.

Setting the `NODE_DEBUG` environment variable to `http` makes Node.js print internal logs from the HTTP layer, such as connection handling and socket events:

```bash
$ NODE_DEBUG=http node index.js
```

You can combine it with other subsystems, such as `net` or `stream`, and with Express's own sections (`NODE_DEBUG=http,express:*`), in a comma-separated list. Be aware that this output can expose sensitive data such as authentication headers, so use it only in development.

## Diagnostics channels

Node.js publishes an event for every HTTP request through the [diagnostics_channel](https://nodejs.org/api/diagnostics_channel.html#http) module, which you can subscribe to without patching Express or adding middleware:

::: code-group

```js [index.cjs]
const { subscribe } = require('node:diagnostics_channel');

subscribe('http.server.request.start', ({ request }) => {
  console.log(`${request.method} ${request.url}`);
});
```

```js [index.mjs]
import { subscribe } from 'node:diagnostics_channel';

subscribe('http.server.request.start', ({ request }) => {
  console.log(`${request.method} ${request.url}`);
});
```

:::

Other built-in channels cover the rest of the request lifecycle, such as `http.server.response.finish`, and the client side of `http.request` calls. See the [diagnostics_channel documentation](https://nodejs.org/api/diagnostics_channel.html#http) for the full list.

## Output format

`util.debuglog()` writes each line to standard error as `SECTION PID: message`, with no colors or timings, and formats the message with [`util.format()`](https://nodejs.org/api/util.html#utilformatformat-args). Express 5's `DEBUG_COLORS`, `DEBUG_DEPTH`, `DEBUG_FD` and `DEBUG_SHOW_HIDDEN` variables have no effect.
