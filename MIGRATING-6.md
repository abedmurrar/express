# Migrating from Express 5 to this fork's 6.x

The `6.x` line holds the breaking changes planned in ROADMAP.md (Our 6.0). Each section says what changes, why, and what to change in an app. Everything not listed here works as on the fork's 5.x line (`master`).

## X-Powered-By is no longer sent

Express 6 sends no `X-Powered-By: Express` header, and the `x-powered-by` setting is gone: `app.enable('x-powered-by')` and `app.disable('x-powered-by')` have no effect, and `app.get('x-powered-by')` is `undefined`. The header only told clients which framework answered (from upstream PR #7554 by Ulises Gascón).

An app that wants the header sets it in a middleware:

```js
app.use((req, res, next) => {
  res.set('X-Powered-By', 'Express')
  next()
})
```

## Only native promises are awaited

A handler, error handler or `router.param()` callback that returns a native `Promise` (any `async` function does) still has a rejection passed to `next()`. A value that only has a `then` method, such as a promise from an old library, is now an ordinary return value: its `then` isn't called, and a rejection is not forwarded. Express 5 warned about these (`handlers that are Promise-like are deprecated`). From pillarjs/router#137 by Jon Koops, with `util.types.isPromise` in place of its `instanceof Promise`, so promises from another `vm` realm (Jest runs tests in one) are still awaited.

Wrap such a value in a native promise:

```js
app.get('/', (req, res) => Promise.resolve(legacyLibrary.fetch()).then((data) => res.json(data)))
```

