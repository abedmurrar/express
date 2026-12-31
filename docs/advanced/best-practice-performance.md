---
title: 'Production best practices: performance and reliability'
description: Discover performance and reliability best practices for Express apps in production, covering code optimizations and environment setups for optimal performance.
---

# Production best practices: performance and reliability

This article discusses performance and reliability best practices for Express applications deployed to production.

This topic clearly falls into the "devops" world, spanning both traditional development and operations. Accordingly, the information is divided into two parts: [things to do in your code](#things-to-do-in-your-code) (the dev part), and [things to do in your environment / setup](#things-to-do-in-your-environment--setup) (the ops part).

## Things to do in your code

Here are some things you can do in your code to improve your application's performance.

### Use gzip compression

Gzip compressing can greatly decrease the size of the response body and hence increase the speed of a web app. Use the [compression](https://www.npmjs.com/package/compression) middleware for gzip compression in your Express app. For example:

::: code-group

```js [index.cjs]
const compression = require('compression');
const express = require('express');
const app = express();

app.use(compression());
```

```js [index.mjs]
import compression from 'compression';
import express from 'express';

const app = express();

app.use(compression());
```

:::

For a high-traffic website in production, the best way to put compression in place is to implement it at a reverse proxy level (see [Use a reverse proxy](#use-a-reverse-proxy)). In that case, you do not need to use compression middleware. For details on enabling gzip compression in Nginx, see [Module ngx_http_gzip_module](https://nginx.org/en/docs/http/ngx_http_gzip_module.html) in the Nginx documentation.

### Turn off the headers you don't use

By default, Express adds an `ETag` to every response made with `res.send()` and `res.json()` (in 6.x, to the successful ones to `GET`, `HEAD` and `QUERY` requests), and `X-Powered-By` to every response. The `ETag` is a SHA-1 hash of the whole body, made for each response. If no client uses them, turn both off:

```js
app.disable('etag');
app.disable('x-powered-by');
```

In our [benchmark](/fork/benchmarks), this gives 10% to 21% more requests per second, depending on the scenario and the CPU (four scenarios on each of four machines on 2026-12-28). It's the work Fastify does by default, which sends neither header.

The larger the body, the more its `ETag` costs, because the hash reads all of it. Without the two headers, JSON answers of 10 KB get 12% to 16% more requests per second, and of 100 KB 19% to 24% (six of GitHub's runners). Since 5.5.20 it's another 4% to 8% for such bodies in plain ASCII, which then leave in one piece with their headers.

With [helmet](/advanced/best-practice-security#use-helmet), turn `x-powered-by` off even if you keep the `ETag`:

```js
app.disable('x-powered-by');
app.use(helmet());
```

The responses stay the same, because helmet takes the header away. But taking a header away makes Node.js keep the others in a slower kind of object. In an app with helmet, cors and a JSON API, not setting it in the first place gives 7% to 14% more requests per second (Node.js 24.24.0, six of GitHub's runners). The same goes for your own middleware: set a header when you know you want it, not to remove it later.

In 6.x, which has no `X-Powered-By`, `res.send()` and `res.json()` are also faster when no header has been set on the response before: Node then gets all of them in one call, which gave 6% to 11% more requests per second in the same benchmark. Middleware that sets a header on every response, such as helmet or cors, turns that off.

Keep the `ETag` when clients ask for the same resource again, as browsers do with `GET` requests: a body that hasn't changed is then answered with an empty `304 Not Modified`, which saves more than the hash costs. `express.static()` has [its own `etag` option](/api/express#expressstatic), which this doesn't change.

### Add middleware only where it's needed

Middleware added with `app.use(handler)` runs for every request that gets to it, whether the request needs it or not. In an app with a few packages, they take more time than Express does. This is what each of them adds to a small JSON answer from a router, which takes 15 to 45 µs of CPU time without any (Node.js 24.24.0, six of GitHub's runners, 5 rounds each; the middle result, and the range):

| Package | Adds |
|---|---|
| [express-session](https://github.com/expressjs/session), for a visitor without a session | 105% (94% to 155%) |
| [compression](https://github.com/expressjs/compression), for an answer too small to compress | 65% (62% to 97%) |
| [express-rate-limit](https://express-rate-limit.github.io/) | 59% (45% to 69%) |
| [morgan](https://github.com/expressjs/morgan), without writing the line anywhere | 40% (33% to 49%) |
| [helmet](https://helmet.js.org/) | 39% (37% to 44%) |
| [cookie-parser](https://github.com/expressjs/cookie-parser), with three cookies | 8% (6% to 10%) |
| [cors](https://github.com/expressjs/cors) | 7% (5% to 9%) |

So give a package only to the routes that use it. Here the API, which has no sessions, doesn't pay for them:

```js
app.use(helmet());
app.use('/api', apiRouter);
app.use(session({ secret, resave: false, saveUninitialized: false }));
app.use(pagesRouter);
```

If you write middleware yourself, [name the functions you put on `res`](/guide/writing-middleware#replacing-a-method-of-the-response) before you assign them. Most of what compression costs above comes from not doing so.

A handler that waits for a database takes milliseconds, and then these microseconds hardly count. Don't leave out a package that protects your app, such as helmet or a rate limit, to save them.

### Look for files last

`express.static()` looks on the disk for every `GET` and `HEAD` request that gets to it, to see if there's a file with that name. Before the routes, it does so for each request to your API too. A small JSON answer then takes twice the CPU time of the same answer with the files after the route (1.6 to 2.6 times, on six of GitHub's runners with Node.js 24.24.0 on 2026-12-30). Put it after the routes, or give the files a path of their own:

```js
app.use('/static', express.static('public')); // only looks for requests to /static
app.use('/api', apiRouter);
app.use(express.static('public')); // or here, once no route has answered
app.use(notFoundHandler);
```

After the routes, a route wins over a file with the same path: with an `app.get('/')`, the folder's `index.html` is no longer sent for `/`. Keep the files before a route that matches everything, such as the one that sends a single-page app's HTML, and before your 404 handler. If the files come after a middleware that asks for a login, visitors who aren't logged in don't get them.

### Let Node.js skip the body of requests without one

Node.js 24.12 has an option for its server that gives a request without a body, such as a `GET`, a stream that has already ended, which saves the work of ending it. `app.listen()` doesn't set it. On a server you make yourself:

```js
const http = require('node:http');

const options = { ...app.serverOptions(), optimizeEmptyRequests: true };
http.createServer(options, app).listen(3000);
```

In our benchmark on four machines, the smallest `GET` got 3% to 5% more requests per second. With ten middleware, three machines gained as much and one lost 5%. JSON `POST`s gained nothing, and lost 5% on that same machine. So measure it with your own app.

The catch: such a request never emits `data` or `end`. Code that waits for `end` on every request then waits forever, in your app or in middleware. Check `req.readableEnded` first, and test your middleware with the option before you use it. Express's body parsers and its default 404 and error pages work with it since 5.5.9; in Express 5.3.0, a `GET` that ends in one of these pages gets no answer.

### Write paths as strings

The router tries your routes in the order you added them, and skips the ones whose path can't match without running their regular expressions, however many there are: in our [benchmark](/fork/benchmarks#apps-with-many-routes), an app with 500 routes serves as many requests per second as one with 100. It can only do that for a path that is a string. These are tried for every request that gets to them:

- a RegExp, such as `app.get(/^\/users\/(\d+)$/, handler)`
- a path that starts with a wildcard, such as `/*path`
- middleware without a path, such as `app.use(handler)`, which has to run

Any other string can be skipped, with parameters too: `/repos/:owner/:repo/issues/:id` is only tried for a path with that `repos` and that `issues` in it. Since 5.5.15 that also goes for a path with an optional part, such as `/orders{/:id}` or `{/:lang}/about`.

Routers that you mount at the same path are skipped by the paths of their own routes, since 5.5.15:

```js
app.use('/api', usersRouter); // has /users and /users/:id
app.use('/api', ordersRouter); // has /orders and /orders/:id
```

A request for `/api/orders/7` doesn't go into `usersRouter`. It does when that router has middleware for every path, as in `usersRouter.use(checkLogin)`: Express has to run it, and so it runs for the requests of every router that comes after it too. If it's meant for the users only, give it their path: mount the router with `app.use('/api/users', usersRouter)`, and its routes become `/` and `/:id`.

The same goes for whole apps mounted at the same path, `app.use('/api', usersApp)`.

### Don't use synchronous functions

Synchronous functions and methods tie up the executing process until they return. A single call to a synchronous function might return in a few microseconds or milliseconds, however in high-traffic websites, these calls add up and reduce the performance of the app. Avoid their use in production.

Although Node and many modules provide synchronous and asynchronous versions of their functions, always use the asynchronous version in production. The only time when a synchronous function can be justified is upon initial startup.

You can use the `--trace-sync-io` command-line flag to print a warning and a stack trace whenever your application uses a synchronous API. Of course, you wouldn't want to use this in production, but rather to ensure that your code is ready for production. See the [node command-line options documentation](https://nodejs.org/api/cli.html#--trace-sync-io) for more information.

### Do logging correctly

In general, there are two reasons for logging from your app: For debugging and for logging app activity (essentially, everything else). Using `console.log()` or `console.error()` to print log messages to the terminal is common practice in development. But [these functions are synchronous](https://nodejs.org/api/console.html#console) when the destination is a terminal or a file, so they are not suitable for production, unless you pipe the output to another program.

#### For debugging

If you're logging for purposes of debugging, then instead of using `console.log()`, use a special debugging module like [debug](https://www.npmjs.com/package/debug). This module enables you to use the DEBUG environment variable to control what debug messages are sent to `console.error()`, if any. To keep your app purely asynchronous, you'd still want to pipe `console.error()` to another program. But then, you're not really going to debug in production, are you?

#### For app activity

If you're logging app activity (for example, tracking traffic or API calls), instead of using `console.log()`, use a logging library like [Pino](https://www.npmjs.com/package/pino), which is the fastest and most efficient option available.

### Handle exceptions properly

Node apps crash when they encounter an uncaught exception. Not handling exceptions and taking appropriate actions will make your Express app crash and go offline. If you follow the advice in [Ensure your app automatically restarts](#ensure-your-app-automatically-restarts) below, then your app will recover from a crash. Fortunately, Express apps typically have a short startup time. Nevertheless, you want to avoid crashing in the first place, and to do that, you need to handle exceptions properly.

To ensure you handle all exceptions, use the following techniques:

- [Use try-catch](#use-try-catch)
- [Use promises](#use-promises)

Before diving into these topics, you should have a basic understanding of Node/Express error handling: using error-first callbacks, and propagating errors in middleware. Node uses an "error-first callback" convention for returning errors from asynchronous functions, where the first parameter to the callback function is the error object, followed by result data in succeeding parameters. To indicate no error, pass null as the first parameter. The callback function must correspondingly follow the error-first callback convention to meaningfully handle the error. And in Express, the best practice is to use the next() function to propagate errors through the middleware chain.

For more on the fundamentals of error handling, see:

- [Error Handling in Node.js](https://web.archive.org/web/20210619211351/https://www.joyent.com/node-js/production/design/errors)

#### Use try-catch

Try-catch is a JavaScript language construct that you can use to catch exceptions in synchronous code. Use try-catch, for example, to handle JSON parsing errors as shown below.

Here is an example of using try-catch to handle a potential process-crashing exception.
This middleware function accepts a query field parameter named "params" that is a JSON object.

```js
app.get('/search', (req, res) => {
  // Simulating async operation
  setImmediate(() => {
    const jsonStr = req.query.params;
    try {
      const jsonObj = JSON.parse(jsonStr);
      res.send('Success');
    } catch (e) {
      res.status(400).send('Invalid JSON string');
    }
  });
});
```

However, try-catch works only for synchronous code. Because the Node platform is primarily asynchronous (particularly in a production environment), try-catch won't catch a lot of exceptions.

#### Use promises

When an error is thrown in an `async` function or a rejected promise is awaited inside an `async` function, those errors will be passed to the error handler as if calling `next(err)`

```js
app.get('/', async (req, res, next) => {
  const data = await userData(); // If this promise fails, it will automatically call `next(err)` to handle the error.

  res.send(data);
});

app.use((err, req, res, next) => {
  res.status(err.status ?? 500).send({ error: err.message });
});
```

Also, you can use asynchronous functions for your middleware, and the router will handle errors if the promise fails, for example:

```js
app.use(async (req, res, next) => {
  req.locals.user = await getUser(req);

  next(); // This will be called if the promise does not throw an error.
});
```

Best practice is to handle errors as close to the site as possible. So while this is now handled in the router, it’s best to catch the error in the middleware and handle it without relying on separate error-handling middleware.

#### What not to do

One thing you should _not_ do is to listen for the `uncaughtException` event, emitted when an exception bubbles all the way back to the event loop. Adding an event listener for `uncaughtException` will change the default behavior of the process that is encountering an exception; the process will continue to run despite the exception. This might sound like a good way of preventing your app from crashing, but continuing to run the app after an uncaught exception is a dangerous practice and is not recommended, because the state of the process becomes unreliable and unpredictable.

Additionally, using `uncaughtException` is officially recognized as [crude](https://nodejs.org/api/process.html#event-uncaughtexception). So listening for `uncaughtException` is just a bad idea. This is why we recommend things like multiple processes and supervisors: crashing and restarting is often the most reliable way to recover from an error.

We also don't recommend using [domains](https://nodejs.org/api/domain.html). It generally doesn't solve the problem and is a deprecated module.

### Use worker threads for CPU-intensive tasks

Node.js runs your JavaScript on a single thread, so a CPU-intensive operation (such as image processing, parsing or transforming large payloads, or cryptographic operations) can block the event loop and slow down every request your Express app is handling. If your app does CPU-bound work, you can run it in [worker threads](https://nodejs.org/api/worker_threads.html), which execute JavaScript in parallel within the same process, keeping the main thread free to serve requests.

Each worker thread runs in its own JavaScript engine instance, so the data you pass to it through `workerData` or `postMessage` is copied, not shared. Copying large payloads has a cost of its own, which you can avoid by transferring objects such as `ArrayBuffer`s or by sharing memory explicitly with `SharedArrayBuffer`. Worker threads are not a replacement for [running your app in a cluster](#run-your-app-in-a-cluster), which scales your app across CPU cores by running multiple instances of it in separate processes.

This example offloads an image-resizing task to a worker, where `resize-worker.js` receives the image via `workerData` and posts the result back when it's done:

```js
const { Worker } = require('node:worker_threads');

app.post('/resize', (req, res, next) => {
  const worker = new Worker('./resize-worker.js', { workerData: req.body.image });

  worker.once('message', (result) => res.send(result));
  worker.once('error', next);
});
```

Note that this example is kept simple for illustration: creating a worker thread is relatively expensive, so [the Node.js documentation recommends using a pool of workers](https://nodejs.org/api/worker_threads.html#worker-threads) instead of spawning a new one for every request. Create a fixed pool of workers at startup and dispatch tasks to them as requests come in, for example with a library like [piscina](https://www.npmjs.com/package/piscina):

```js
const path = require('node:path');
const Piscina = require('piscina');

const pool = new Piscina({ filename: path.resolve(__dirname, 'resize-worker.js') });

app.post('/resize', async (req, res, next) => {
  try {
    res.send(await pool.run(req.body.image));
  } catch (err) {
    next(err);
  }
});
```

Here `resize-worker.js` simply exports the function to run in the pool, and piscina takes care of creating the workers, queueing tasks, and reusing threads across requests.

For more guidance on keeping the event loop responsive, including when offloading work is worth its communication costs, see [Don't Block the Event Loop](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop) in the Node.js documentation.

## Things to do in your environment / setup

Here are some things you can do in your system environment to improve your app's performance.

### Set NODE_ENV to "production"

The NODE_ENV environment variable specifies the environment in which an application is running (usually, development or production). One of the simplest things you can do to improve performance is to set NODE_ENV to `production`. Express 6 also runs in production mode when NODE_ENV isn't set at all, so this matters most for other libraries that read it, and for keeping development settings off a production server.

Setting NODE_ENV to "production" makes Express:

- Cache view templates.
- Cache CSS files generated from CSS extensions.
- Generate less verbose error messages.

[Tests indicate](https://web.archive.org/web/20250814011110/https://www.dynatrace.com/news/blog/the-drastic-effects-of-omitting-node-env-in-your-express-js-applications/) that just doing this can improve app performance by a factor of three!

If you need to write environment-specific code, you can check the value of NODE_ENV with `process.env.NODE_ENV`. Be aware that checking the value of any environment variable incurs a performance penalty, and so should be done sparingly.

In development, you typically set environment variables in your interactive shell, for example by using `export` or your `.bash_profile` file. But in general, you shouldn't do that on a production server; instead, use your OS's init system (systemd). The next section provides more details about using your init system in general, but setting `NODE_ENV` is so important for performance (and easy to do), that it's highlighted here.

With systemd, use the `Environment` directive in your unit file. For example:

```sh

Environment=NODE_ENV=production
```

For more information, see [Using Environment Variables In systemd Units](https://www.flatcar.org/docs/latest/setup/systemd/environment-variables/).

### Let the server make the app's requests

`app.listen()` and `http.createServer(app)` make a server that creates each `req` and `res` for the app. Two things take that away, and the app then changes the prototypes of both on every request, as Express 5.3.0 does:

* **A function that calls the app.** A small app gets 14% to 20% fewer requests per second for it. That can be your own function, or Socket.IO's: on a server made with `http.createServer(app)`, it puts its own in front of the app. Give the server the classes with [`app.serverOptions()`](/api/application#appserveroptions):

  ```js
  const server = http.createServer(app.serverOptions(), app);
  const io = new Server(server);
  ```

  A server that `app.listen()` returned has them already. On 6.x, give them to an HTTP/2 server too: `http2.createSecureServer({ key, cert, allowHTTP1: true, ...app.serverOptions() }, app)`.
* **An app mounted in another app** with `app.use()`, when it adds members to its own `app.request` or `app.response`. A small one gets 21% to 25% fewer requests per second. Add the members to the outer app's instead: the mounted app inherits them. In Express 5, every mounted app costs that. An app in a router (`router.use('/blog', blog)`), or one that a function calls, as `vhost` does, costs it too when either app adds members: such an app doesn't inherit the outer one's.

Measured on 2026-12-29 with Node.js 24.24.0, on six of GitHub's runners with four kinds of CPU. On Node.js 22 [both cost more](/fork/benchmarks#on-nodejs-22).

### Use the latest LTS version of Node.js

Running your app on a recent Node.js release is one of the easiest ways to improve performance. Each new version of Node.js ships with cumulative improvements to the V8 JavaScript engine and the runtime itself, so the same Express app can handle significantly more requests simply by upgrading. Benchmarks such as NodeSource's [Node.js Performance Report](https://nodesource.com/pages/content-node-performance-report-wb.html) show how much throughput can improve from one Node.js version to the next. For production, use the latest [LTS release](https://nodejs.org/en/about/previous-releases) of Node.js, and keep it up to date as new versions come out.

### Keep the compiled code between starts

Node.js compiles every JavaScript file an app loads, each time it starts. It can keep the result on disk and use it the next time. That helps where processes start often: serverless functions, command-line tools, tests, or a cluster that restarts its workers. Set a folder for it in the environment:

```sh
NODE_COMPILE_CACHE=/var/cache/my-app node app.js
```

Or turn it on in code, before the first `require()` of anything else:

```js
require('node:module').enableCompileCache()

const express = require('express')
```

Without a folder, that call uses `NODE_COMPILE_CACHE`, or a folder in the system's temporary directory.

Node.js writes the files when the process ends by itself. A server that `SIGTERM` or `SIGKILL` stops writes none, unless it [shuts down gracefully](./healthcheck-graceful-shutdown.md). To write them earlier, call `flushCompileCache()` once everything is loaded:

```js
const { flushCompileCache } = require('node:module')

app.listen(3000, () => flushCompileCache())
```

In a container, the folder has to be part of the image or on a volume, or it is empty at every start: start the app once while building the image. The cache only works for the version of Node.js that wrote it, with the app at the same path. On Node.js 24, `NODE_COMPILE_CACHE_PORTABLE=1` lets the app and the folder move together.

Express itself is a small part of what most apps load, and the more code an app loads, the more this saves. For a "Hello World" app on this fork it takes about 6 ms of 50 off: see [Starting](../fork/benchmarks.md#starting).

### Ensure your app automatically restarts

In production, you don't want your application to be offline, ever. This means you need to make sure it restarts both if the app crashes and if the server itself crashes. Although you hope that neither of those events occurs, realistically you must account for both eventualities by:

- Using a process manager to restart the app (and Node) when it crashes.
- Using the init system provided by your OS to restart the process manager when the OS crashes. It's also possible to use the init system without a process manager.

Node applications crash if they encounter an uncaught exception. The foremost thing you need to do is to ensure your app is well-tested and handles all exceptions (see [handle exceptions properly](#handle-exceptions-properly) for details). But as a fail-safe, put a mechanism in place to ensure that if and when your app crashes, it will automatically restart.

#### Use a process manager

In development, you started your app simply from the command line with `node server.js` or something similar. But doing this in production is a recipe for disaster. If the app crashes, it will be offline until you restart it. To ensure your app restarts if it crashes, use a process manager. A process manager is a "container" for applications that facilitates deployment, provides high availability, and enables you to manage the application at runtime.

In addition to restarting your app when it crashes, a process manager can enable you to:

- Gain insights into runtime performance and resource consumption.
- Modify settings dynamically to improve performance.
- Control clustering (pm2).

Historically, it was popular to use a Node.js process manager like [PM2](https://github.com/Unitech/pm2). See their documentation if you wish to do this. However, we recommend using your init system for process management.

#### Use an init system

The next layer of reliability is to ensure that your app restarts when the server restarts. Systems can still go down for a variety of reasons. To ensure that your app restarts if the server crashes, use the init system built into your OS. The main init system in use today is [systemd](https://wiki.debian.org/systemd).

There are two ways to use init systems with your Express app:

- Run your app in a process manager, and install the process manager as a service with the init system. The process manager will restart your app when the app crashes, and the init system will restart the process manager when the OS restarts. This is the recommended approach.
- Run your app (and Node) directly with the init system. This is somewhat simpler, but you don't get the additional advantages of using a process manager.

##### Systemd

Systemd is a Linux system and service manager. Most major Linux distributions have adopted systemd as their default init system.

A systemd service configuration file is called a _unit file_, with a filename ending in `.service`. Here's an example unit file to manage a Node app directly. Replace the values enclosed in `<angle brackets>` for your system and app:

```sh
[Unit]
Description=<Awesome Express App>

[Service]
Type=simple
ExecStart=/usr/local/bin/node </projects/myapp/index.js>
WorkingDirectory=</projects/myapp>

User=nobody
Group=nogroup

Environment=NODE_ENV=production

LimitNOFILE=infinity

LimitCORE=infinity

StandardInput=null
StandardOutput=syslog
StandardError=syslog
Restart=always

[Install]
WantedBy=multi-user.target
```

For more information on systemd, see the [systemd reference (man page)](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html).

### Run your app in a cluster

In a multi-core system, you can increase the performance of a Node app by many times by launching a cluster of processes. A cluster runs multiple instances of the app, ideally one instance on each CPU core, thereby distributing the load and tasks among the instances.

![Balancing between application instances using the cluster API](/images/clustering.png)

IMPORTANT: Since the app instances run as separate processes, they do not share the same memory space. That is, objects are local to each instance of the app. Therefore, you cannot maintain state in the application code. However, you can use an in-memory datastore like [Redis](https://redis.io/) to store session-related data and state. This caveat applies to essentially all forms of horizontal scaling, whether clustering with multiple processes or multiple physical servers.

In clustered apps, worker processes can crash individually without affecting the rest of the processes. Apart from performance advantages, failure isolation is another reason to run a cluster of app processes. Whenever a worker process crashes, always make sure to log the event and spawn a new process using cluster.fork().

#### Using Node's cluster module

Clustering is made possible with Node's [cluster module](https://nodejs.org/api/cluster.html). This enables a master process to spawn worker processes and distribute incoming connections among the workers.

#### Using PM2

If you deploy your application with PM2, then you can take advantage of clustering _without_ modifying your application code. You should ensure your [application is stateless](https://pm2.keymetrics.io/docs/usage/specifics/#stateless-apps) first, meaning no local data is stored in the process (such as sessions, websocket connections and the like).

When running an application with PM2, you can enable **cluster mode** to run it in a cluster with a number of instances of your choosing, such as the matching the number of available CPUs on the machine. You can manually change the number of processes in the cluster using the `pm2` command line tool without stopping the app.

To enable cluster mode, start your application like so:

```bash

$ pm2 start npm --name my-app -i 4 -- start

$ pm2 start npm --name my-app -i max -- start
```

This can also be configured within a PM2 process file (`ecosystem.config.js` or similar) by setting `exec_mode` to `cluster` and `instances` to the number of workers to start.

Once running, the application can be scaled like so:

```bash

$ pm2 scale my-app +3

$ pm2 scale my-app 2
```

For more information on clustering with PM2, see [Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/) in the PM2 documentation.

### Cache request results

Another strategy to improve the performance in production is to cache the result of requests, so that your app does not repeat the operation to serve the same request repeatedly.

Use a caching server like [Varnish](https://www.varnish.org/) or [Nginx](https://blog.nginx.org/blog/nginx-caching-guide) (see also [Nginx Caching](https://serversforhackers.com/c/nginx-caching)) to greatly improve the speed and performance of your app.

### Use a load balancer

No matter how optimized an app is, a single instance can handle only a limited amount of load and traffic. One way to scale an app is to run multiple instances of it and distribute the traffic via a load balancer. Setting up a load balancer can improve your app's performance and speed, and enable it to scale more than is possible with a single instance.

A load balancer is usually a reverse proxy that orchestrates traffic to and from multiple application instances and servers. You can easily set up a load balancer for your app by using [Nginx](https://nginx.org/en/docs/http/load_balancing.html) or [HAProxy](https://www.digitalocean.com/community/tutorials/an-introduction-to-haproxy-and-load-balancing-concepts).

With load balancing, you might have to ensure that requests that are associated with a particular session ID connect to the process that originated them. This is known as _session affinity_, or _sticky sessions_, and may be addressed by the suggestion above to use a data store such as Redis for session data (depending on your application). For a discussion, see [Using multiple nodes](https://socket.io/docs/v4/using-multiple-nodes/).

### Use a reverse proxy

A reverse proxy sits in front of a web app and performs supporting operations on the requests, apart from directing requests to the app. It can handle error pages, compression, caching, serving files, and load balancing among other things.

Handing over tasks that do not require knowledge of application state to a reverse proxy frees up Express to perform specialized application tasks. For this reason, it is recommended to run Express behind a reverse proxy like [Nginx](https://nginx.org/) or [HAProxy](https://www.haproxy.org/) in production.
