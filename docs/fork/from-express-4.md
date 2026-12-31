---
title: Move an app from Express 4
description: What the Express 5 migration guide leaves out, measured against Express 4.22.3, and how to keep Express 4's req.query, req.body and digits-only parameters.
---

# Move an app from Express 4

Start with [Migrating to Express 5](/guide/migrating-5) and [Express 5 path syntax](/guide/path-syntax): everything there applies to the fork. This page has what they leave out. It comes from running the same small apps on Express 4.22.3 and on the fork and comparing the answers, on 2026-12-31. All of it is Express 5's own behavior, not the fork's, unless it says so.

Each example on this page runs in the fork's tests (`test/docs-from-express-4.ts`).

## Keep `req.query` as it was

Express 4 parses the query once and stores it in a plain property. In Express 5 it is a getter that parses again at each read. Three things that worked before don't now:

- `req.query = …` throws `Cannot set property query of #<IncomingMessage> which has only a getter` in strict mode, and does nothing otherwise.
- `req.query.page = 1` and `Object.assign(req.query, …)` are lost without an error. So are the values that express-validator 6 sanitizes: with `?page=3` and `query('page').toInt()`, `req.query.page` is `3` on Express 4 and still `'3'` on Express 5.
- With the `extended` parser, a list of more than 20 values (`?ids[]=1&ids[]=2…` or `?ids=1&ids=2…`), or an index above 20 (`?a[25]=x`), gives an object with number keys instead of an array. Express 4.22 raised that limit to 1,000 and Express 5.3.0 didn't. The fork's `6.x` line does.

The best fix is not to write to `req.query`: keep what you change in `res.locals` or a property of your own. To move an app first and change that later, give its requests Express 4's property. Do this right after making the app, before any middleware, with [`qs`](https://www.npmjs.com/package/qs) installed in your app:

```js
const express = require('express')
const qs = require('qs')

const app = express()

function store(req, value) {
  Object.defineProperty(req, 'query', { value, writable: true, enumerable: true, configurable: true })
  return value
}

const { get } = Object.getOwnPropertyDescriptor(express.request, 'query')
Object.defineProperty(app.request, 'query', {
  configurable: true,
  enumerable: true,
  get() {
    return store(this, get.call(this))
  },
  set(value) {
    store(this, value)
  }
})

app.set('query parser', (text) => qs.parse(text, { allowPrototypes: true, arrayLimit: 1000 }))

// Express 4 parsed the query before the first middleware, which could change req.url
app.use((req, res, next) => {
  req.query
  next()
})
```

It works the same with `app.listen()`, `http.createServer(app)` and supertest, and in the routers and apps mounted in this app. With it, 40,000 random query strings gave what Express 4.22.3 gives.

That is with `qs` 6.16.3, which a new install of Express 4.22.3 gets, or a later one. If your lock file has `qs` 6.16.2 or older, some strings with lists change with the update of `qs`, not of Express: `?ids[]=abc&ids=` gave `['abc']` and gives `['abc', '']`. To keep that too, install the version you had for the query parser above. Forms are read with the fork's own copy of `qs`, which is newer.

## Keep `{}` for `req.body`

`req.body` is `undefined` when nothing parsed a body. To keep Express 4's `{}`, set it in front of the parsers:

```js
app.use((req, res, next) => {
  req.body ??= {}
  next()
})
app.use(express.json())
app.use(express.urlencoded({ extended: true }))
```

Behind the parsers it would be skipped when one of them fails, and an error handler that reads `req.body.id` would throw.

The statuses, types and messages of the parsers' errors are the same as on Express 4.22.3. Two bodies that got a 415 are read now: those compressed with Brotli, and forms with `charset=iso-8859-1`.

## Routes without a handler

`router.get('/:id/link')`, with nothing after the path, did nothing on Express 4: the request went on, usually to a 404. Now it throws `argument handler is required`, so the app doesn't start. It is easy to miss in tests that load one router at a time, so start the whole app once. Delete such a line, or give it its handler. `app.get('/:id/link')` doesn't throw, as it reads the setting of that name.

## Parameters that take only digits

`'/:userId([0-9]+)/badges'` throws when it is added. Take any value, and check it before going into the router:

```js
const badges = express.Router({ mergeParams: true })
badges.get('/:badgeId', (req, res) => {
  res.json(req.params)
})

const isNumber = (text) => /^[0-9]+$/.test(text)

app.use('/users/:userId/badges', (req, res, next) => {
  if (isNumber(req.params.userId)) badges(req, res, next)
  else next()
})
```

`/users/5/badges/7` goes to the router and `/users/me/badges/7` goes on to the next route, as before. A broken code such as `/users/%E0/badges/7` gets a 400, as for any other parameter, where the old path didn't match it and it got a 404. A regular expression with a named group, `/^\/users\/(?<userId>[0-9]+)\/badges/`, matches exactly the same requests as before. But monitoring tools then show the expression as the route's name, and [`req.originalRoute`](./new-apis) is `undefined`.

New Relic names a transaction after the path: `/users/:userId([0-9]+)/badges/:badgeId` becomes `/users/:userId/badges/:badgeId`. Dashboards and alerts that look for the old name need the new one.

## Errors in async handlers

Express 4 ignored the promise of an async handler, so a rejection was an unhandled one, and by default ended the process. Now it goes to the error handlers. Look for these:

- **A handler that calls `next(err)` and also rejects.** The second error goes to the error handler *after* the one that got the first. When the first answers later, because it waits for something, the second answers before it.
- **A handler that rejects after it answered.** The error handlers now run for it, with `res.headersSent` true. Pass the error on there, as the [error handling guide](/guide/error-handling) says:

  ```js
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    res.status(500).json({ error: err.message })
  })
  ```

- **A handler that rejects with nothing**, as in `throw undefined`. The error handlers get an `Error` with the message `Rejected promise`.

## Smaller changes

| What | Express 4.22.3 | Express 5 and the fork |
|---|---|---|
| `res.json(body, 201)`, `res.json(201, body)`, `res.send(201, body)` | 201 with the body | 200, without an error. The last two send `201` as the body |
| `res.send(200)` | the text `OK` | the number `200` as JSON |
| `res.status('404')` | 404 | throws a `TypeError` |
| `req.params.hasOwnProperty('id')` | works | throws, as `req.params` has no prototype. Use `Object.hasOwn(req.params, 'id')` |
| `OPTIONS` answered by Express | `Allow: GET,HEAD`, as HTML, with an `ETag` | `Allow: GET, HEAD`, as `text/plain`, without one |
| `Content-Type` of `.js` files | `application/javascript` | `text/javascript` |
| `Content-Type` of files | `charset=UTF-8` | `charset=utf-8` |
| `res.attachment('é.pdf')` | `filename="é.pdf"` in Latin-1 | `filename="?.pdf"; filename*=UTF-8''%C3%A9.pdf` |
| `req.url = '/new?z=9'` in middleware mounted at `/old`, for a request to `/old` itself | goes on as `/oldnew?z=9` | goes on as `/old/new?z=9` (so does Express 5.3.0 with `router` 2.3.0) |

These are the same: trailing slashes and letter case in paths, `%2F` and broken `%` codes in parameters, `HEAD`, the `ETag` and `Content-Type` of `res.send()` and `res.json()`, and the 404 page.

## TypeScript

Code that adds fields to `Request` through `declare module 'express-serve-static-core'` needs a change: see [Fields of your own on the request](./install#fields-of-your-own-on-the-request).
