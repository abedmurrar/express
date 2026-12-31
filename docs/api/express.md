---
title: Express Object
description: Learn about the methods available on the top-level Express object.
---

# Express Object

Creates an Express application. The `express()` function is a top-level function exported by the `express` module.

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();
```

```js [index.mjs]
import express from 'express';

const app = express();
```

```ts [index.ts]
import express, { type Express } from 'express';

const app: Express = express();
```

:::

## Methods

The Express object has the following methods that can be used to create middleware functions, routers and have some built-in middleware:

### express.json()

**Parameters**

- **`options`** · `Object` · optional

  Configures how the JSON body is parsed; it accepts the properties below.

  - **`defaultCharset`** · `String` · default: `"utf-8"`

    Specify the default character set for the JSON content if the charset is not specified in
    the `Content-Type` header of the request. It can be in any letter case.

  - **`inflate`** · `Boolean` · default: `true`

    Enables or disables handling deflated (compressed) bodies; when disabled, deflated bodies
    are rejected.

  - **`limit`** · `Number | String` · default: `"100kb"`

    Controls the maximum request body size. If this is a number, then the value specifies the
    number of bytes; if it is a string, the value is passed to the
    [bytes](https://github.com/abedmurrar/bytes) library for parsing.

  - **`reviver`** · `Function` · default: `null`

    The `reviver` option is passed directly to `JSON.parse` as the second argument. You can
    find more information on this argument [in the MDN documentation about
    JSON.parse](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse#the_reviver_parameter).

    ```js
    app.use(express.json({
      reviver: (key, value) => key === 'createdAt' ? new Date(value) : value,
    }));
    // Body: {"createdAt":"2026-01-01T00:00:00Z"}
    // req.body.createdAt is a Date.
    ```

  - **`strict`** · `Boolean` · default: `true`

    Enables or disables only accepting arrays and objects; when disabled will accept anything
    `JSON.parse` accepts.

    ```js
    app.use(express.json({ strict: false }));
    // Body: 42 -> req.body is the number 42.
    // With strict: true (the default), this body is rejected with status 400.
    ```

  - **`type`** · `String | String[] | Function` · default: `"application/json"`

    This is used to determine what media type the middleware will parse. This option can be a
    string, array of strings, or a function. If not a function, `type` option is passed
    directly to the [type-is](https://github.com/abedmurrar/type-is#readme) library and this
    can be an extension name (like `json`), a mime type (like `application/json`), or a mime
    type with a wildcard (like `*/*` or `*/json`). If a function, the `type` option is called
    as `fn(req)` and the request is parsed if it returns a truthy value.

  - **`verify`** · `Function` · default: `undefined`

    This option, if supplied, is called as `verify(req, res, buf, encoding)`, where `buf` is a
    `Buffer` of the raw request body and `encoding` is the encoding of the request. The
    parsing can be aborted by throwing an error.
    It isn't called for a request that this parser doesn't read, such as one without a body or with
    another `Content-Type`: see
    [Check signatures of request bodies](/advanced/best-practice-security#check-signatures-of-request-bodies-in-two-steps).

    ```js
    app.use(express.json({
      verify: (req, res, buf) => {
        req.rawBody = buf;
      },
    }));
    // req.rawBody contains the original Buffer, before JSON parsing.
    ```

**Returns:** `Function`

This is a built-in middleware function in Express. It parses incoming requests
with JSON payloads and is based on
[body-parser](https://expressjs.com/en/resources/middleware/body-parser/).

Returns middleware that only parses JSON and only looks at requests where
the `Content-Type` header matches the `type` option. This parser accepts any
Unicode encoding of the body and supports automatic inflation of `gzip` and
`deflate` encodings.

A new `body` object containing the parsed data is populated on the `request`
object after the middleware (i.e. `req.body`), or `undefined` if
there was no body to parse, the `Content-Type` was not matched, or an error
occurred.

A body with a `__proto__` key, or a `constructor` key whose object has a `prototype` key, at any depth and however its letters are escaped, is refused with a 400 (`type` `'entity.parse.failed'`, message `Object contains forbidden prototype property`), as [secure-json-parse](https://www.npmjs.com/package/secure-json-parse) refuses it. `JSON.parse` keeps such keys as own properties, which pollute `Object.prototype` once an app deep-merges the body into another object. A `constructor` key with any other value, such as `{"constructor": "x"}`, is parsed as usual. Express 5 parsed both.

::: warning

As `req.body`'s shape is based on user-controlled input, all properties and values in this object
are untrusted and should be validated before trusting. For example, `req.body.foo.toString()` may
fail in multiple ways, for example `foo` may not be there or may not be a string, and `toString`
may not be a function and instead a string or other user-input.

:::

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

// parse requests with a Content-Type of application/json
app.use(express.json()); // [!code ++]

app.post('/profile', (req, res) => {
  console.dir(req.body);
  res.json(req.body);
});
```

```js [index.mjs]
import express from 'express';

const app = express();

// parse requests with a Content-Type of application/json
app.use(express.json()); // [!code ++]

app.post('/profile', (req, res) => {
  console.dir(req.body);
  res.json(req.body);
});
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

// parse requests with a Content-Type of application/json
app.use(express.json());

app.post('/profile', (req: Request, res: Response) => {
  console.dir(req.body);
  res.json(req.body);
});
```

:::

### express.raw()

**Parameters**

- **`options`** · `Object` · optional

  Configures how the request body is parsed; it accepts the properties below.

  - **`inflate`** · `Boolean` · default: `true`

    Enables or disables handling deflated (compressed) bodies; when disabled, deflated bodies
    are rejected.

  - **`limit`** · `Number | String` · default: `"100kb"`

    Controls the maximum request body size. If this is a number, then the value specifies the
    number of bytes; if it is a string, the value is passed to the
    [bytes](https://github.com/abedmurrar/bytes) library for parsing.

  - **`type`** · `String | String[] | Function` · default: `"application/octet-stream"`

    This is used to determine what media type the middleware will parse. This option can be a
    string, array of strings, or a function. If not a function, `type` option is passed
    directly to the [type-is](https://github.com/abedmurrar/type-is#readme) library and this
    can be an extension name (like `bin`), a mime type (like `application/octet-stream`), or a
    mime type with a wildcard (like `*/*` or `application/*`). If a function, the `type`
    option is called as `fn(req)` and the request is parsed if it returns a truthy value.

  - **`verify`** · `Function` · default: `undefined`

    This option, if supplied, is called as `verify(req, res, buf, encoding)`, where `buf` is a
    `Buffer` of the raw request body and `encoding` is the encoding of the request. The
    parsing can be aborted by throwing an error.
    It isn't called for a request that this parser doesn't read, such as one without a body or with
    another `Content-Type`: see
    [Check signatures of request bodies](/advanced/best-practice-security#check-signatures-of-request-bodies-in-two-steps).

**Returns:** `Function`

This is a built-in middleware function in Express. It parses incoming request
payloads into a `Buffer` and is based on
[body-parser](https://expressjs.com/en/resources/middleware/body-parser/).

Returns middleware that parses all bodies as a `Buffer` and only looks at requests
where the `Content-Type` header matches the `type` option. This parser accepts
any Unicode encoding of the body and supports automatic inflation of `gzip` and
`deflate` encodings.

A new `body` `Buffer` containing the parsed data is populated on the `request`
object after the middleware (i.e. `req.body`), or `undefined` if
there was no body to parse, the `Content-Type` was not matched, or an error
occurred.

::: warning

As `req.body`'s shape is based on user-controlled input, all properties and values in this object
are untrusted and should be validated before trusting. For example, `req.body.toString()` may fail
in multiple ways, for example stacking multiple parsers `req.body` may be from a different parser.
Testing that `req.body` is a `Buffer` before calling buffer methods is recommended.

:::

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

// parse requests with a Content-Type of application/octet-stream into a Buffer
app.use(express.raw()); // [!code ++]

app.post('/upload', (req, res) => {
  console.dir(Buffer.isBuffer(req.body)); // => true
  res.send(`received ${req.body.length} bytes`);
});
```

```js [index.mjs]
import express from 'express';

const app = express();

// parse requests with a Content-Type of application/octet-stream into a Buffer
app.use(express.raw()); // [!code ++]

app.post('/upload', (req, res) => {
  console.dir(Buffer.isBuffer(req.body)); // => true
  res.send(`received ${req.body.length} bytes`);
});
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

// parse requests with a Content-Type of application/octet-stream into a Buffer
app.use(express.raw());

app.post('/upload', (req: Request, res: Response) => {
  console.dir(Buffer.isBuffer(req.body)); // => true
  res.send(`received ${req.body.length} bytes`);
});
```

:::

### express.Router()

**Parameters**

- **`caseSensitive`** · `Boolean` · default: `false`

  Enable case sensitivity. Disabled by default, treating `/Foo` and `/foo` as the same.

  ```js
  // caseSensitive: treat "/Foo" and "/foo" as different routes
  const router = express.Router({ caseSensitive: true });
  router.get('/Foo', (req, res) => res.send('Matched /Foo exactly'));
  ```

- **`mergeParams`** · `Boolean` · default: `false`

  Preserve the `req.params` values from the parent router. If the parent and the child have
  conflicting param names, the child's value take precedence.

  ```js
  // mergeParams: access parent route params in child router
  const parent = express.Router();
  const child = express.Router({ mergeParams: true });

  parent.use('/user/:userId', child);
  child.get('/comments', (req, res) => {
    // req.params.userId is available because mergeParams: true
    res.send(`Comments for user ${req.params.userId}`);
  });
  ```

- **`strict`** · `Boolean` · default: `false`

  Enable strict routing. Disabled by default, `/foo` and `/foo/` are treated the same by the
  router.

  ```js
  // strict: treat "/foo" and "/foo/" as different routes
  const strictRouter = express.Router({ strict: true });
  strictRouter.get('/foo/', (req, res) => res.send('Matched /foo/ with trailing slash'));
  ```

- **`strictMount`** · `Boolean` · default: `false`

  With `strict`, be strict about the mount path too: under `app.use('/dir', router)`, `GET /dir` matches only routes for `''`, and a route for `'/'` answers `GET /dir/` alone. Not in Express 5.3.0. See [Router()](/api/router#router).

**Returns:** `Router`

Creates a new [router](/api/router) object.

```js
const router = express.Router([options]);
```

You can add middleware and HTTP method routes (such as `get`, `put`, `post`, and
so on) to `router` just like an application.

For more information, see [Router](/api/router).

### express.static()

**Parameters**

- **`root`** · `String`

  The root directory from which to serve static assets.

- **`options`** · `Object` · optional

  Configures how files are served; it accepts the properties below. See also the [example
  below](#example-of-expressstatic).

  - **`dotfiles`** · `String` · default: `"ignore"`

    Determines how dotfiles (files or directories that begin with a dot ".") are treated. See
    [dotfiles](#dotfiles) below.

  - **`etag`** · `Boolean` · default: `true`

    Enable or disable etag generation.

    ::: info

    `express.static` always sends weak ETags.

    :::

  - **`extensions`** · `String[] | Boolean` · default: `false`

    Sets file extension fallbacks: If a file is not found, search for files with the specified
    extensions and serve the first one found. Example: `['html', 'htm']`.

  - **`fallthrough`** · `Boolean` · default: `true`

    Let client errors fall-through as unhandled requests, otherwise forward a client error.
    See [fallthrough](#fallthrough) below.

    ```js
    app.use('/assets', express.static('public', { fallthrough: true }));
    app.use('/assets', (req, res) => {
      res.status(404).send('Asset not found');
    });
    // Missing files reach the fallback above.
    // With fallthrough: false, they reach error-handling middleware instead.
    ```

  - **`immutable`** · `Boolean` · default: `false`

    Enable or disable the `immutable` directive in the `Cache-Control` response header. If
    enabled, the `maxAge` option should also be specified to enable caching. The `immutable`
    directive will prevent supported clients from making conditional requests during the life
    of the `maxAge` option to check if the file has changed.

    ```js
    // Use filenames that change whenever the file contents change.
    app.use('/assets', express.static('public', {
      maxAge: '1y',
      immutable: true,
    }));
    // Cache-Control: public, max-age=31536000, immutable
    ```

  - **`index`** · `String | Boolean` · default: `"index.html"`

    Sends the specified directory index file. Set to `false` to disable directory indexing.

  - **`lastModified`** · `Boolean` · default: `true`

    Set the `Last-Modified` header to the last modified date of the file on the OS.

  - **`maxAge`** · `Number` · default: `0`

    Set the max-age property of the Cache-Control header in milliseconds or a string in [ms
    format](https://www.npmjs.com/package/ms).

  - **`redirect`** · `Boolean` · default: `true`

    Redirect to trailing "/" when the pathname is a directory.

  - **`setHeaders`** · `Function`

    Function for setting HTTP headers to serve with the file. See [setHeaders](#setheaders)
    below.

  - **`acceptRanges`** · `Boolean` · default: `true`

    Enable or disable accepting ranged requests. Disabling this will not send the
    `Accept-Ranges` header and will ignore the contents of the Range request header.

  - **`cacheControl`** · `Boolean` · default: `true`

    Enable or disable setting the `Cache-Control` response header. Disabling this will ignore
    the immutable and maxAge options.

**Returns:** `Function`

This is a built-in middleware function in Express.
It serves static files and is based on [serve-static](https://github.com/abedmurrar/serve-static) (our fork).

::: info

For best results, [use a reverse
proxy](/advanced/best-practice-performance#use-a-reverse-proxy) cache to improve performance of
serving static assets.

:::

The `root` argument specifies the root directory from which to serve static assets.
The function determines the file to serve by combining `req.url` with the provided `root` directory.
When a file is not found, instead of sending a 404 response, it instead calls `next()`
to move on to the next middleware, allowing for stacking and fall-backs.

For more information, see [Serving static files in Express](/starter/static-files).
and [Using middleware - Built-in middleware](/guide/using-middleware#built-in-middleware).

#### dotfiles

Possible values for this option are:

- "allow" - No special treatment for dotfiles.
- "deny" - Deny a request for a dotfile, respond with `403`, then call `next()`.
- "ignore" - Act as if the dotfile does not exist, respond with `404`, then call `next()`.

#### fallthrough

When this option is `true`, client errors such as a bad request or a request to a non-existent
file will cause this middleware to simply call `next()` to invoke the next middleware in the stack.
When false, these errors (even 404s), will invoke `next(err)`.

Set this option to `true` so you can map multiple physical directories
to the same web address or for routes to fill in non-existent files.

Use `false` if you have mounted this middleware at a path designed
to be strictly a single file system directory, which allows for short-circuiting 404s
for less overhead. This middleware will also reply to all methods.

#### setHeaders

For this option, specify a function to set custom response headers. Alterations to the headers must occur synchronously.

The signature of the function is:

```js
fn(res, path, stat);
```

Arguments:

- `res`, the [response object](/api/response).
- `path`, the file path that is being sent.
- `stat`, the `stat` object of the file that is being sent.

#### Example of express.static

Here is an example of using the `express.static` middleware function with an elaborate options object:

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

const options = {
  dotfiles: 'ignore',
  etag: false,
  extensions: ['htm', 'html'],
  index: false,
  maxAge: '1d',
  redirect: false,
  setHeaders(res, path, stat) {
    res.set('x-timestamp', Date.now());
  },
};

app.use(express.static('public', options)); // [!code ++]
```

```js [index.mjs]
import express from 'express';

const app = express();

const options = {
  dotfiles: 'ignore',
  etag: false,
  extensions: ['htm', 'html'],
  index: false,
  maxAge: '1d',
  redirect: false,
  setHeaders(res, path, stat) {
    res.set('x-timestamp', Date.now());
  },
};

app.use(express.static('public', options)); // [!code ++]
```

```ts [index.ts]
import express, { type Express } from 'express';

const app: Express = express();

const options = {
  dotfiles: 'ignore',
  etag: false,
  extensions: ['htm', 'html'],
  index: false,
  maxAge: '1d',
  redirect: false,
  setHeaders(res, path, stat) {
    res.set('x-timestamp', Date.now());
  },
};

app.use(express.static('public', options));
```

:::

### express.text()

**Parameters**

- **`options`** · `Object` · optional

  Configures how the text body is parsed; it accepts the properties below.

  - **`defaultCharset`** · `String` · default: `"utf-8"`

    Specify the default character set for the text content if the charset is not specified in
    the `Content-Type` header of the request. It can be in any letter case.

  - **`inflate`** · `Boolean` · default: `true`

    Enables or disables handling deflated (compressed) bodies; when disabled, deflated bodies
    are rejected.

  - **`limit`** · `Number | String` · default: `"100kb"`

    Controls the maximum request body size. If this is a number, then the value specifies the
    number of bytes; if it is a string, the value is passed to the
    [bytes](https://github.com/abedmurrar/bytes) library for parsing.

  - **`type`** · `String | String[] | Function` · default: `"text/plain"`

    This is used to determine what media type the middleware will parse. This option can be a
    string, array of strings, or a function. If not a function, `type` option is passed
    directly to the [type-is](https://github.com/abedmurrar/type-is#readme) library and this
    can be an extension name (like `txt`), a mime type (like `text/plain`), or a mime type
    with a wildcard (like `*/*` or `text/*`). If a function, the `type` option is called as
    `fn(req)` and the request is parsed if it returns a truthy value.

  - **`verify`** · `Function` · default: `undefined`

    This option, if supplied, is called as `verify(req, res, buf, encoding)`, where `buf` is a
    `Buffer` of the raw request body and `encoding` is the encoding of the request. The
    parsing can be aborted by throwing an error.
    It isn't called for a request that this parser doesn't read, such as one without a body or with
    another `Content-Type`: see
    [Check signatures of request bodies](/advanced/best-practice-security#check-signatures-of-request-bodies-in-two-steps).

**Returns:** `Function`

This is a built-in middleware function in Express. It parses incoming request
payloads into a string and is based on
[body-parser](https://expressjs.com/en/resources/middleware/body-parser/).

Returns middleware that parses all bodies as a string and only looks at requests
where the `Content-Type` header matches the `type` option. This parser accepts
any Unicode encoding of the body and supports automatic inflation of `gzip` and
`deflate` encodings.

A new `body` string containing the parsed data is populated on the `request`
object after the middleware (i.e. `req.body`), or `undefined` if
there was no body to parse, the `Content-Type` was not matched, or an error
occurred.

::: warning

As `req.body`'s shape is based on user-controlled input, all properties and values in this object
are untrusted and should be validated before trusting. For example, `req.body.trim()` may fail in
multiple ways, for example stacking multiple parsers `req.body` may be from a different parser.
Testing that `req.body` is a string before calling string methods is recommended.

:::

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

// parse requests with a Content-Type of text/plain into a string
app.use(express.text()); // [!code ++]

app.post('/', (req, res) => {
  console.dir(typeof req.body); // => 'string'
  res.send(req.body);
});
```

```js [index.mjs]
import express from 'express';

const app = express();

// parse requests with a Content-Type of text/plain into a string
app.use(express.text()); // [!code ++]

app.post('/', (req, res) => {
  console.dir(typeof req.body); // => 'string'
  res.send(req.body);
});
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

// parse requests with a Content-Type of text/plain into a string
app.use(express.text());

app.post('/', (req: Request, res: Response) => {
  console.dir(typeof req.body); // => 'string'
  res.send(req.body);
});
```

:::

### express.urlencoded()

**Parameters**

- **`options`** · `Object` · optional

  Configures how the URL-encoded body is parsed; it accepts the properties below.

  - **`extended`** · `Boolean` · default: `false`

    This option allows you to choose between parsing the URL-encoded data with the `querystring`
    library (when `false`) or the `qs` library (when `true`). The "extended" syntax allows for
    rich objects and arrays to be encoded into the URL-encoded format, allowing for a
    JSON-like experience with URL-encoded. For more information, please [see the qs
    library](https://github.com/abedmurrar/qs#readme).

    ```js
    // Form body: user[name]=Tobi
    app.post('/simple', express.urlencoded({ extended: false }), (req, res) => {
      res.json(req.body); // => { 'user[name]': 'Tobi' }
    });

    app.post('/extended', express.urlencoded({ extended: true }), (req, res) => {
      res.json(req.body); // => { user: { name: 'Tobi' } }
    });
    ```

  - **`inflate`** · `Boolean` · default: `true`

    Enables or disables handling deflated (compressed) bodies; when disabled, deflated bodies
    are rejected.

  - **`limit`** · `Number | String` · default: `"100kb"`

    Controls the maximum request body size. If this is a number, then the value specifies the
    number of bytes; if it is a string, the value is passed to the
    [bytes](https://github.com/abedmurrar/bytes) library for parsing.

  - **`parameterLimit`** · `Number` · default: `1000`

    This option controls the maximum number of parameters that are allowed in the URL-encoded
    data. If a request contains more parameters than this value, an error will be raised.

  - **`type`** · `String | String[] | Function` · default: `"application/x-www-form-urlencoded"`

    This is used to determine what media type the middleware will parse. This option can be a
    string, array of strings, or a function. If not a function, `type` option is passed
    directly to the [type-is](https://github.com/abedmurrar/type-is#readme) library and this
    can be an extension name (like `urlencoded`), a mime type (like
    `application/x-www-form-urlencoded`), or a mime type with a wildcard (like
    `*/x-www-form-urlencoded`). If a function, the `type` option is called as `fn(req)` and
    the request is parsed if it returns a truthy value.

  - **`verify`** · `Function` · default: `undefined`

    This option, if supplied, is called as `verify(req, res, buf, encoding)`, where `buf` is a
    `Buffer` of the raw request body and `encoding` is the encoding of the request. The
    parsing can be aborted by throwing an error.
    It isn't called for a request that this parser doesn't read, such as one without a body or with
    another `Content-Type`: see
    [Check signatures of request bodies](/advanced/best-practice-security#check-signatures-of-request-bodies-in-two-steps).

  - **`defaultCharset`** · `String` · default: `"utf-8"`

    The default charset to parse as, if not specified in content-type. Must be either `utf-8`
    or `iso-8859-1`. It can be in any letter case.

  - **`charsetSentinel`** · `Boolean` · default: `false`

    Whether to let the value of the `utf8` parameter take precedence as the charset selector.
    It requires the form to contain a parameter named `utf8` with a value of `✓`.

  - **`interpretNumericEntities`** · `Boolean` · default: `false`

    Whether to decode numeric entities such as `&#9786;` when parsing an iso-8859-1 form.

  - **`depth`** · `Number` · default: `32`

    Configure the maximum depth of the `qs` library when `extended` is `true`. This allows you
    to limit the amount of keys that are parsed and can be useful to prevent certain types of
    abuse. It is recommended to keep this value as low as possible.

**Returns:** `Function`

This is a built-in middleware function in Express. It parses incoming requests
with urlencoded payloads and is based on [body-parser](https://expressjs.com/en/resources/middleware/body-parser/).

Returns middleware that only parses urlencoded bodies and only looks at
requests where the `Content-Type` header matches the `type` option. This
parser accepts only UTF-8 encoding of the body and supports automatic
inflation of `gzip` and `deflate` encodings.

A new `body` object containing the parsed data is populated on the `request`
object after the middleware (i.e. `req.body`), or `undefined` if
there was no body to parse, the `Content-Type` was not matched, or an error
occurred. This object will contain key-value pairs, where the value can be
a string or array (when `extended` is `false`), or any type (when `extended`
is `true`).

::: warning

As `req.body`'s shape is based on user-controlled input, all properties and values in this object
are untrusted and should be validated before trusting. For example, `req.body.foo.toString()` may
fail in multiple ways, for example `foo` may not be there or may not be a string, and `toString`
may not be a function and instead a string or other user-input.

:::

::: code-group

```js [index.cjs]
const express = require('express');
const app = express();

// parse requests with a Content-Type of application/x-www-form-urlencoded
app.use(express.urlencoded({ extended: true })); // [!code ++]

app.post('/profile', (req, res) => {
  console.dir(req.body);
  res.json(req.body);
});
```

```js [index.mjs]
import express from 'express';

const app = express();

// parse requests with a Content-Type of application/x-www-form-urlencoded
app.use(express.urlencoded({ extended: true })); // [!code ++]

app.post('/profile', (req, res) => {
  console.dir(req.body);
  res.json(req.body);
});
```

```ts [index.ts]
import express, { type Express, type Request, type Response } from 'express';

const app: Express = express();

// parse requests with a Content-Type of application/x-www-form-urlencoded
app.use(express.urlencoded({ extended: true }));

app.post('/profile', (req: Request, res: Response) => {
  console.dir(req.body);
  res.json(req.body);
});
```

:::
