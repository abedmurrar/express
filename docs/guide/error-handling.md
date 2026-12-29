---
title: Error Handling
description: Understand how Express.js handles errors in synchronous and asynchronous code, and learn to implement custom error handling middleware for your applications.
---

# Error Handling

_Error Handling_ refers to how Express catches and processes errors that
occur both synchronously and asynchronously. Express comes with a default error
handler so you don't need to write your own to get started.

## Catching Errors

It's important to ensure that Express catches all errors that occur while
running route handlers and middleware.

### Errors in synchronous code

Errors that occur in synchronous code inside route handlers and middleware
require no extra work. If synchronous code throws an error, then Express will
catch and process it. For example:

::: code-group

```js [JavaScript]
app.get('/', (req, res) => {
  throw new Error('BROKEN'); // Express will catch this on its own.
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.get('/', (req: Request, res: Response) => {
  throw new Error('BROKEN'); // Express will catch this on its own.
});
```

:::

### Errors in asynchronous code

The recommended way to write asynchronous handlers is with `async` functions.
Route handlers and middleware that return a Promise call `next(value)`
automatically when they reject or throw an error, and `async` functions always
return a Promise, so their errors reach Express with no extra work. Only a
native Promise is waited for: an object that only has a `then` method (from an
old promise library) is an ordinary return value, so wrap it in
`Promise.resolve()`. For example:

::: code-group

```js [JavaScript]
app.get('/user/:id', async (req, res) => {
  const user = await getUserById(req.params.id);
  res.json(user);
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.get('/user/:id', async (req: Request, res: Response) => {
  const user = await getUserById(req.params.id);
  res.json(user);
});
```

:::

If `getUserById` throws an error or rejects, `next` will be called with either
the thrown error or the rejected value. If no rejected value is provided, `next`
will be called with a default Error object provided by the Express router.

If you pass anything to the `next()` function (except the string `'route'`),
Express regards the current request as being an error and will skip any
remaining non-error handling routing and middleware functions.

### Working with promise chains

If you build a promise chain instead of using an `async` function, return the
promise from the handler and Express will likewise call `next` automatically
when it rejects:

::: code-group

```js [JavaScript]
app.get('/', (req, res) => {
  return Promise.resolve().then(() => {
    throw new Error('BROKEN'); // Express will catch this and call next.
  });
});
```

```ts [TypeScript]
import { type Request, type Response } from 'express';

app.get('/', (req: Request, res: Response) => {
  return Promise.resolve().then(() => {
    throw new Error('BROKEN'); // Express will catch this and call next.
  });
});
```

:::

If the promise is not returned, Express does not know it exists, and you must
route the error yourself by providing `next` as the final catch handler.
Without it, the rejection would be unhandled and crash the process:

::: code-group

```js [JavaScript]
app.get('/', (req, res, next) => {
  Promise.resolve()
    .then(() => {
      throw new Error('BROKEN');
    })
    .catch(next); // Errors will be passed to Express.
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.get('/', (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve()
    .then(() => {
      throw new Error('BROKEN');
    })
    .catch(next); // Errors will be passed to Express.
});
```

:::

This works because if a callback in the promise chain throws, the chain turns that exception into a rejection, which travels down to the final `.catch`. There, `.catch` calls its handler with the error as the first argument, which is exactly the argument `next` expects, so the error reaches Express.

### Working with callback APIs

Errors produced by callback-based APIs, such as those in `node:fs`, are not
thrown and are not part of any promise. The callback receives them as its first
argument, and you must pass them to the `next()` function yourself, where
Express will catch and process them. For example:

::: code-group

```js [JavaScript]
app.get('/', (req, res, next) => {
  fs.readFile('/file-does-not-exist', (err, data) => {
    if (err) {
      next(err); // Pass errors to Express.
    } else {
      res.send(data);
    }
  });
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.get('/', (req: Request, res: Response, next: NextFunction) => {
  fs.readFile('/file-does-not-exist', (err, data) => {
    if (err) {
      next(err); // Pass errors to Express.
    } else {
      res.send(data);
    }
  });
});
```

:::

If the callback in a sequence provides no data, only errors, you can simplify
this code as follows:

::: code-group

```js [JavaScript]
app.get('/', [
  function (req, res, next) {
    fs.writeFile('/inaccessible-path', 'data', next);
  },
  function (req, res) {
    res.send('OK');
  },
]);
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.get('/', [
  function (req: Request, res: Response, next: NextFunction) {
    fs.writeFile('/inaccessible-path', 'data', next);
  },
  function (req: Request, res: Response) {
    res.send('OK');
  },
]);
```

:::

In the above example, `next` is provided as the callback for `fs.writeFile`,
which is called with or without errors. If there is no error, the second
handler is executed, otherwise Express catches and processes the error.

You could also use a chain of handlers to rely on synchronous error
catching, by reducing the asynchronous code to something trivial. For example:

::: code-group

```js [JavaScript]
app.get('/', [
  function (req, res, next) {
    fs.readFile('/maybe-valid-file', 'utf-8', (err, data) => {
      res.locals.data = data;
      next(err);
    });
  },
  function (req, res) {
    res.locals.data = res.locals.data.split(',')[1];
    res.send(res.locals.data);
  },
]);
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.get('/', [
  function (req: Request, res: Response, next: NextFunction) {
    fs.readFile('/maybe-valid-file', 'utf-8', (err, data) => {
      res.locals.data = data;
      next(err);
    });
  },
  function (req: Request, res: Response) {
    res.locals.data = res.locals.data.split(',')[1];
    res.send(res.locals.data);
  },
]);
```

:::

The above example contains a couple of trivial statements following the `readFile`
call. If `readFile` causes an error, then it passes the error to Express, otherwise you
quickly return to the world of synchronous error handling in the next handler
in the chain. Then, the example above tries to process the data. If this fails, then the
synchronous error handler will catch it. If you had done this processing inside
the `readFile` callback, then the application might exit and the Express error
handlers would not run.

Finally, for asynchronous code that provides no error-first callback, such as a
timer, catch errors inside the asynchronous code itself and pass them to
Express:

::: code-group

```js [JavaScript]
app.get('/', (req, res, next) => {
  setTimeout(() => {
    try {
      throw new Error('BROKEN');
    } catch (err) {
      next(err);
    }
  }, 100);
});
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.get('/', (req: Request, res: Response, next: NextFunction) => {
  setTimeout(() => {
    try {
      throw new Error('BROKEN');
    } catch (err) {
      next(err);
    }
  }, 100);
});
```

:::

The above example uses a `try...catch` block to catch errors in the
asynchronous code and pass them to Express. If the `try...catch`
block were omitted, Express would not catch the error since it is not part of the synchronous
handler code.

Whichever method you use, if you want Express error handlers to be called in and the
application to survive, you must ensure that Express receives the error.

## The default error handler

Express comes with a built-in error handler that takes care of any errors that might be encountered in the app. This default error-handling middleware function is added at the end of the middleware function stack.

If you pass an error to `next()` and you do not handle it in a custom error
handler, it will be handled by the built-in error handler; the error will be
written to the client with the stack trace. The stack trace is not included
in the production environment.

::: info

Express 6 runs in production mode unless `NODE_ENV` says otherwise. Set `NODE_ENV=development` while developing to see the stack trace.

:::

When an error is written, the following information is added to the
response:

- The `res.statusCode` is set from `err.status` (or `err.statusCode`). If
  this value is outside the 4xx or 5xx range, it will be set to 500.
- The `res.statusMessage` is set according to the status code.
- The body will be the HTML of the status code message when in production
  environment, otherwise will be `err.stack`.
- Any headers specified in an `err.headers` object. A header that Node.js
  refuses, such as one with a line break in its value, is left out.
- `Trailer` and `Transfer-Encoding` are removed, as the page is sent whole.

The page is written once the request's body has arrived. If something else
answers in the meantime, such as a timeout, that answer stands and the page
is not written.

An error of `res.sendFile()`, `res.download()` or `res.render()` that comes
after the request has left the app, such as when a handler's slow work ends
after a timeout called `next(err)`, goes to the default error handler too,
which logs it. The exception is a file for a response that has finished:
Express can take that for an aborted request, whose error it drops.

Outside the `test` environment, the default error handler also logs the error with `console.error`, unless the error's own status (`err.status`, or `err.statusCode`, read the same way) is a 4xx: a bad request, a body that is too large or a route parameter that doesn't decode is the client's error, and Express 6 doesn't log it. Express 5 logged every error. To log them all, add your own error handler.

If you call `next()` with an error after you have started writing the
response (for example, if you encounter an error while streaming the
response to the client), the Express default error handler closes the
connection and fails the request. When the response has already ended, it
only logs the error.

So when you add a custom error handler, you must delegate to
the default Express error handler, when the headers
have already been sent to the client:

::: code-group

```js [JavaScript]
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }
  res.status(500);
  res.render('error', { error: err });
}
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

function errorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) {
    return next(err);
  }
  res.status(500);
  res.render('error', { error: err });
}
```

:::

Note that the default error handler can get triggered if you call `next()` with an error
in your code more than once, even if custom error handling middleware is in place.

Other error handling middleware can be found at [Express middleware](https://expressjs.com/en/resources/middleware/).

## Writing error handlers

Define error-handling middleware functions in the same way as other middleware functions,
except error-handling functions have four arguments instead of three:
`(err, req, res, next)`. For example:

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

You define error-handling middleware last, after other `app.use()` and routes calls; for example:

::: code-group

```js [index.cjs]
const bodyParser = require('body-parser');
const methodOverride = require('method-override');

app.use(
  bodyParser.urlencoded({
    extended: true,
  })
);
app.use(bodyParser.json());
app.use(methodOverride());
app.use((err, req, res, next) => {
  // logic
});
```

```js [index.mjs]
import bodyParser from 'body-parser';
import methodOverride from 'method-override';

app.use(
  bodyParser.urlencoded({
    extended: true,
  })
);
app.use(bodyParser.json());
app.use(methodOverride());
app.use((err, req, res, next) => {
  // logic
});
```

```ts [index.ts]
import { type Request, type Response, type NextFunction } from 'express';
import bodyParser from 'body-parser';
import methodOverride from 'method-override';

app.use(
  bodyParser.urlencoded({
    extended: true,
  })
);
app.use(bodyParser.json());
app.use(methodOverride());
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  // logic
});
```

:::

Responses from within a middleware function can be in any format, such as an HTML error page, a simple message, or a JSON string.

For organizational (and higher-level framework) purposes, you can define
several error-handling middleware functions, much as you would with
regular middleware functions. For example, to define an error-handler
for requests made by using `XHR` and those without:

::: code-group

```js [index.cjs]
const bodyParser = require('body-parser');
const methodOverride = require('method-override');

app.use(
  bodyParser.urlencoded({
    extended: true,
  })
);
app.use(bodyParser.json());
app.use(methodOverride());
app.use(logErrors);
app.use(clientErrorHandler);
app.use(errorHandler);
```

```js [index.mjs]
import bodyParser from 'body-parser';
import methodOverride from 'method-override';

app.use(
  bodyParser.urlencoded({
    extended: true,
  })
);
app.use(bodyParser.json());
app.use(methodOverride());
app.use(logErrors);
app.use(clientErrorHandler);
app.use(errorHandler);
```

:::

In this example, the generic `logErrors` might write request and
error information to `stderr`, for example:

::: code-group

```js [JavaScript]
function logErrors(err, req, res, next) {
  console.error(err.stack);
  next(err);
}
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

function logErrors(err: Error, req: Request, res: Response, next: NextFunction) {
  console.error(err.stack);
  next(err);
}
```

:::

Also in this example, `clientErrorHandler` is defined as follows; in this case, the error is explicitly passed along to the next one.

Notice that when you do not call `next` in an error-handling function, you are responsible for writing (and ending) the response. Otherwise, those requests will "hang" and will not be eligible for garbage collection.

::: code-group

```js [JavaScript]
function clientErrorHandler(err, req, res, next) {
  if (req.xhr) {
    res.status(500).send({ error: 'Something failed!' });
  } else {
    next(err);
  }
}
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

function clientErrorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
  if (req.xhr) {
    res.status(500).send({ error: 'Something failed!' });
  } else {
    next(err);
  }
}
```

:::

Implement the "catch-all" `errorHandler` function as follows (for example):

::: code-group

```js [JavaScript]
function errorHandler(err, req, res, next) {
  res.status(500);
  res.render('error', { error: err });
}
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

function errorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
  res.status(500);
  res.render('error', { error: err });
}
```

:::

If you have a route handler with multiple callback functions, you can use the `route` parameter to skip to the next route handler. For example:

::: code-group

```js [JavaScript]
app.get(
  '/a_route_behind_paywall',
  (req, res, next) => {
    if (!req.user.hasPaid) {
      // continue handling this request
      next('route');
    } else {
      next();
    }
  },
  (req, res, next) => {
    PaidContent.find((err, doc) => {
      if (err) return next(err);
      res.json(doc);
    });
  }
);
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

app.get(
  '/a_route_behind_paywall',
  (req: Request, res: Response, next: NextFunction) => {
    if (!req.user.hasPaid) {
      // continue handling this request
      next('route');
    } else {
      next();
    }
  },
  (req: Request, res: Response, next: NextFunction) => {
    PaidContent.find((err, doc) => {
      if (err) return next(err);
      res.json(doc);
    });
  }
);
```

:::

In this example, the `getPaidContent` handler will be skipped but any remaining handlers in `app` for `/a_route_behind_paywall` would continue to be executed.

::: info

Calls to `next()` and `next(err)` indicate that the current handler is complete and in what state.
`next(err)` will skip all remaining handlers in the chain except for those that are set up to
handle errors as described above.

:::

### Error handlers whose length isn't 4

This is a fork addition; Express 5.3.0 has no `app.error()`.

`app.use()` tells an error handler from a middleware by the number of parameters the function
declares, its `length`: four means an error handler. A function can declare four and still have
another `length`, and then it silently becomes a normal middleware that runs on every request,
while errors pass it by. That happens when:

- a linter or a reviewer removes the unused `next` parameter;
- `next` has a default value, `(err, req, res, next = noop)`, or the parameters are a rest
  parameter, `(err, ...args)`;
- the handler is wrapped, for logging, tracing or async error handling, in a function such as
  `(...args) => handler(...args)`, or bound with `bind`;
- a compiler or a minifier rewrites the parameter list.

Add these with `app.error()` (or `router.error()` on a router) instead of `app.use()`. They then run
only for an error, whatever their `length`, at the same place in the order and with the same
optional path as `app.use()`:

::: code-group

```js [JavaScript]
// before: with three parameters, app.use() runs this as a normal middleware
app.use((err, req, res) => {
  res.status(500).send('Something broke!');
});

// after
app.error((err, req, res) => {
  res.status(500).send('Something broke!');
});

app.error('/api', withTracing(apiErrorHandler));
```

```ts [TypeScript]
import { type ErrorRequestHandler } from 'express';

const onError: ErrorRequestHandler = (err, req, res) => {
  res.status(500).send('Something broke!');
};

app.error(onError);
```

:::

Handlers of four parameters added with `app.use()`, including those inside a route's list of
handlers, keep working as before, so nothing has to move at once.
