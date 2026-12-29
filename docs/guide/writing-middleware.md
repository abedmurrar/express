---
title: Writing middleware for use in Express apps
description: Learn how to write custom middleware functions for Express.js applications, including examples and best practices for enhancing request and response handling.
---

# Writing middleware for use in Express apps

_Middleware_ functions are functions that have access to the [request object](/api/request) (`req`), the [response object](/api/response) (`res`), and the `next` function in the application's request-response cycle. The `next` function is a function in the Express router which, when invoked, executes the middleware succeeding the current middleware.

Middleware functions can perform the following tasks:

- Execute any code.
- Make changes to the request and the response objects.
- End the request-response cycle.
- Call the next middleware in the stack.

If the current middleware function does not end the request-response cycle, it must call `next()` to pass control to the next middleware function. Otherwise, the request will be left hanging.

The following figure shows the elements of a middleware function call:

![Elements of a middleware function call](/images/express-mw.png)

Starting with Express 5, middleware functions that return a Promise will call `next(value)` when they reject or throw an error. `next` will be called with either the rejected value or the thrown Error.

## Example

Here is an example of a simple "Hello World" Express application.
The remainder of this article will define and add three middleware functions to the application:
one called `myLogger` that prints a simple log message, one called `requestTime` that
displays the timestamp of the HTTP request, and one called `validateCookies` that validates incoming cookies.

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

app.get('/', (req, res) => {
  res.send('Hello World!');
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';

const app = express();

app.get('/', (req, res) => {
  res.send('Hello World!');
});

app.listen(3000);
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

app.get('/', (req: Request, res: Response) => {
  res.send('Hello World!');
});

app.listen(3000);
```

:::

### Middleware function myLogger

Here is a simple example of a middleware function called "myLogger". This function just prints
"LOGGED" when a request to the app passes through it. The middleware function is assigned to a
variable named `myLogger`.

::: code-group

```js [JavaScript]
const myLogger = function (req, res, next) {
  console.log('LOGGED');
  next();
};
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

const myLogger = function (req: Request, res: Response, next: NextFunction) {
  console.log('LOGGED');
  next();
};
```

:::

Here `myLogger` is defined on its own rather than passed directly to `app.use()`, so TypeScript has
no context to infer its parameters and they are annotated explicitly. You can instead type the whole
function as `RequestHandler`, which types `req`, `res`, and `next` for you. When the middleware is
written inline in the `app.use()` call, Express infers those three parameters and no annotations are
needed.

::: danger

Notice the call above to `next()`. Calling this function invokes the next middleware function in
the app. The `next()` function is not a part of the Node.js or Express API, but is the third
argument that is passed to the middleware function. The `next()` function could be named anything,
but by convention it is always named "next". To avoid confusion, always use this convention.

:::

To load the middleware function, call `app.use()`, specifying the middleware function.
For example, the following code loads the `myLogger` middleware function before the route to the root path (/).

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

const myLogger = function (req, res, next) {
  console.log('LOGGED');
  next();
};

app.use(myLogger);

app.get('/', (req, res) => {
  res.send('Hello World!');
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';

const app = express();

const myLogger = function (req, res, next) {
  console.log('LOGGED');
  next();
};

app.use(myLogger);

app.get('/', (req, res) => {
  res.send('Hello World!');
});

app.listen(3000);
```

```ts [index.ts]
import express, { type Express, type Request, type Response, type NextFunction } from 'express';

const app: Express = express();

const myLogger = function (req: Request, res: Response, next: NextFunction) {
  console.log('LOGGED');
  next();
};

app.use(myLogger);

app.get('/', (req: Request, res: Response) => {
  res.send('Hello World!');
});

app.listen(3000);
```

:::

Every time the app receives a request, it prints the message "LOGGED" to the terminal.

The order of middleware loading is important: middleware functions that are loaded first are also executed first.

If `myLogger` is loaded after the route to the root path, the request never reaches it and the app doesn't print "LOGGED", because the route handler of the root path terminates the request-response cycle.

The middleware function `myLogger` simply prints a message, then passes on the request to the next middleware function in the stack by calling the `next()` function.

### Middleware function requestTime

Next, we'll create a middleware function called "requestTime" and add a property called `requestTime`
to the [request object](/api/request).

:::: danger

Because the middleware adds a property to `req`, extend the request type in TypeScript with
[declaration merging](https://www.typescriptlang.org/docs/handbook/declaration-merging.html). Declare
the property (as optional, since a middleware may not run for every request) in a `.d.ts` file that
is part of your project:

::: code-group

```ts [types/express.d.ts]
declare global {
  namespace Express {
    interface Request {
      requestTime?: number;
    }
  }
}

export {};
```

:::

TypeScript picks up the file automatically, so no `tsconfig.json` change is needed unless you have
set a custom `include` that does not cover its location. See
[Extending the API in TypeScript](/guide/overriding-express-api#extending-the-api-in-typescript) for
adding other custom properties and methods.

::::

::: code-group

```js [JavaScript]
const requestTime = function (req, res, next) {
  req.requestTime = Date.now();
  next();
};
```

```ts [TypeScript]
import { type Request, type Response, type NextFunction } from 'express';

const requestTime = function (req: Request, res: Response, next: NextFunction) {
  req.requestTime = Date.now();
  next();
};
```

:::

The app now uses the `requestTime` middleware function. Also, the callback function of the root path route uses the property that the middleware function adds to `req` (the request object).

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

const requestTime = function (req, res, next) {
  req.requestTime = Date.now();
  next();
};

app.use(requestTime);

app.get('/', (req, res) => {
  let responseText = 'Hello World!<br>';
  responseText += `<small>Requested at: ${req.requestTime}</small>`;
  res.send(responseText);
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';

const app = express();

const requestTime = function (req, res, next) {
  req.requestTime = Date.now();
  next();
};

app.use(requestTime);

app.get('/', (req, res) => {
  let responseText = 'Hello World!<br>';
  responseText += `<small>Requested at: ${req.requestTime}</small>`;
  res.send(responseText);
});

app.listen(3000);
```

```ts [index.ts]
import express, { type Express, type Request, type Response, type NextFunction } from 'express';

const app: Express = express();

const requestTime = function (req: Request, res: Response, next: NextFunction) {
  req.requestTime = Date.now();
  next();
};

app.use(requestTime);

app.get('/', (req: Request, res: Response) => {
  let responseText = 'Hello World!<br>';
  responseText += `<small>Requested at: ${req.requestTime}</small>`;
  res.send(responseText);
});

app.listen(3000);
```

:::

When you make a request to the root of the app, the app now displays the timestamp of your request in the browser.

### Middleware function validateCookies

Finally, we'll create a middleware function that validates incoming cookies and sends a 400 response if cookies are invalid.

Here's an example function that validates cookies with an external async service.

::: code-group

```js [JavaScript]
async function cookieValidator(cookies) {
  try {
    await externallyValidateCookie(cookies.testCookie);
  } catch {
    throw new Error('Invalid cookies');
  }
}
```

```ts [TypeScript]
async function cookieValidator(cookies: Record<string, string>) {
  try {
    await externallyValidateCookie(cookies.testCookie);
  } catch {
    throw new Error('Invalid cookies');
  }
}
```

:::

Here, we use the [`cookie-parser`](https://expressjs.com/en/resources/middleware/cookie-parser/) middleware to parse incoming cookies off the `req` object and pass them to our `cookieValidator` function. The `validateCookies` middleware returns a Promise that upon rejection will automatically trigger our error handler.

::: code-group

```js [index.cjs]
const express = require('express');
const cookieParser = require('cookie-parser');
const cookieValidator = require('./cookieValidator');

const app = express();

async function validateCookies(req, res, next) {
  await cookieValidator(req.cookies);
  next();
}

app.use(cookieParser());

app.use(validateCookies);

// error handler
app.use((err, req, res, next) => {
  res.status(400).send(err.message);
});

app.listen(3000);
```

```js [index.mjs]
import express from 'express';
import cookieParser from 'cookie-parser';
import cookieValidator from './cookieValidator';

const app = express();

async function validateCookies(req, res, next) {
  await cookieValidator(req.cookies);
  next();
}

app.use(cookieParser());

app.use(validateCookies);

// error handler
app.use((err, req, res, next) => {
  res.status(400).send(err.message);
});

app.listen(3000);
```

```ts [index.ts]
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import cookieValidator from './cookieValidator';

const app: Express = express();

async function validateCookies(req: Request, res: Response, next: NextFunction) {
  await cookieValidator(req.cookies);
  next();
}

app.use(cookieParser());

app.use(validateCookies);

// error handler
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  res.status(400).send(err.message);
});

app.listen(3000);
```

:::

::: danger

Note how `next()` is called after `await cookieValidator(req.cookies)`. This ensures that if
`cookieValidator` resolves, the next middleware in the stack will get called. If you pass anything
to the `next()` function (except the string `'route'` or `'router'`), Express regards the current
request as being an error and will skip any remaining non-error handling routing and middleware
functions.

:::

Because you have access to the [request object](/api/request), the [response object](/api/response), the next middleware function in the stack, and the whole [Node.js API](https://nodejs.org/api/), the possibilities with middleware functions are endless.

::: tip Read more

For more information about Express middleware, see the [Using Express middleware](/guide/using-middleware) guide.

:::

## Configurable middleware

If you need your middleware to be configurable, export a function which accepts an options object or other parameters, which, then returns the middleware implementation based on the input parameters.

::: code-group

```js [my-middleware.cjs]
module.exports = function (options) {
  return function (req, res, next) {
    // Implement the middleware function based on the options object
    next();
  };
};
```

```js [my-middleware.mjs]
export default function (options) {
  return function (req, res, next) {
    // Implement the middleware function based on the options object
    next();
  };
}
```

```ts [my-middleware.ts]
import { type Request, type Response, type NextFunction } from 'express';

export default function (options: Record<string, unknown>) {
  return function (req: Request, res: Response, next: NextFunction) {
    // Implement the middleware function based on the options object
    next();
  };
}
```

:::

The middleware can now be used as shown below.

::: code-group

```js [index.cjs]
const mw = require('./my-middleware.cjs');

app.use(mw({ option1: '1', option2: '2' }));
```

```js [index.mjs]
import mw from './my-middleware.mjs';

app.use(mw({ option1: '1', option2: '2' }));
```

:::

Refer to [cookie-session](https://github.com/expressjs/cookie-session) and [compression](https://github.com/expressjs/compression) for examples of configurable middleware.

## Replacing a method of the response

Some middleware replaces a method of `res`, for example to change what is sent. Give the new function a name first, and then assign it:

```js
function addServerTiming(req, res, next) {
  const start = performance.now();
  const { writeHead } = res;

  function timedWriteHead(...args) {
    res.setHeader('Server-Timing', `app;dur=${performance.now() - start}`);
    return writeHead.apply(this, args);
  }

  res.writeHead = timedWriteHead;
  next();
}
```

Don't write the function right after the `=`, as in `res.writeHead = function (...args) {}`. That's how methods are added to a prototype, so V8, the JavaScript engine of Node.js, puts such a function straight into its memory for objects that live long. The function holds `req` and `res`, so every request then stays in memory until V8 cleans up all of it, which takes much longer than a small cleanup. This is so in Node.js 22, 24 and 26.

A middleware that replaces `res.end` that way takes 2% to 6% more CPU time for a small JSON answer than with the function named first. The more functions, the more it costs: [compression](https://github.com/expressjs/compression) 1.8 replaces four methods, and the same app gets 10% to 33% more requests per second when they are named first (Node.js 24.24.0, six of GitHub's runners).

To only know when a response has been sent, replace nothing: listen for its `finish` event, with `res.on('finish', () => {})`. And a method for every response of the app belongs on `app.response`, once: see [Overriding the Express API](/guide/overriding-express-api).
