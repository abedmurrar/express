---
title: Install the fork
description: How to install abedmurrar/express from npm in place of Express 5.
---

# Install the fork

The fork's `6.x` line needs **Node.js 24 or 26**, and `master` **Node.js 22, 24 or 26**. Older versions are not supported.

It is published on npm as `@abedmurrar/express`. Install it under the name `express`:

```bash
npm install express@npm:@abedmurrar/express
```

Your code doesn't change, and middleware that loads `express` itself gets the fork too:

::: code-group

```js [index.cjs]
const express = require('express')
const app = express()

app.get('/', (req, res) => {
  res.send('Hello World')
})

app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000')
})
```

```js [index.mjs]
import express from 'express'

const app = express()

app.get('/', (req, res) => {
  res.send('Hello World')
})

app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000')
})
```

:::

In `package.json` the dependency looks like this:

```json
{
  "dependencies": {
    "express": "npm:@abedmurrar/express@^5.4.0"
  }
}
```

### Packages that bring their own Express

A framework built on Express, such as NestJS (`@nestjs/platform-express`), has Express as a dependency of its own and gets the original one. An override gives it the fork too:

::: code-group

```json [npm: package.json]
{
  "overrides": {
    "express": "$express"
  }
}
```

```yaml [pnpm: pnpm-workspace.yaml]
overrides:
  express: "$express"
```

:::

### pnpm

By default pnpm keeps every package in a folder with its real name, here `@abedmurrar/express`. Types that extend Express's, such as `@types/express-ws`, look for `express` and don't find the fork there. npm's layout works for them:

```yaml [pnpm-workspace.yaml]
nodeLinker: hoisted
```

Up to 5.5.10, monitoring and security tools such as Datadog, Elastic, OpenTelemetry and Aikido need this too ([details](./compatibility#monitoring-tools)). Later versions work with them in either layout.

### The latest master

To try the latest `master` before it's released, build it, and install the build in your app. npm links to that folder, so keep it:

```bash
git clone https://github.com/abedmurrar/express.git
cd express
npm install
npm run build:package
cd ../myapp
npm install express@file:../express
```

An install straight from GitHub (`express@github:abedmurrar/express`) doesn't work, because the repository holds the TypeScript source and not the compiled code.

## The 6.x line

The breaking line, `6.x`, is published as a release candidate on npm's `next` tag. It needs **Node.js 24 or 26**:

```bash
npm install express@npm:@abedmurrar/express@next
```

npm counts a release candidate as outside a range such as `express >= 4.11`, so an install next to middleware with that peer dependency, such as `express-rate-limit`, stops with `ERESOLVE`. An override in `package.json` tells npm to use your Express for all of them:

```json
{
  "dependencies": {
    "express": "npm:@abedmurrar/express@next",
    "express-rate-limit": "^8.0.0"
  },
  "overrides": {
    "express": "$express"
  }
}
```

Before moving an app to it, read [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md): it lists each breaking change and what to change. The plain install above stays on 5.x.

| | 5.x | 6.x |
| --- | --- | --- |
| Install | `express@npm:@abedmurrar/express` | `express@npm:@abedmurrar/express@next` |
| Node.js | 22, 24 or 26 | 24 or 26 |
| What it is | a drop-in replacement for Express 5.3.0 | the next major, with breaking changes |
| Pick it for | an app moving from Express 5, or one that has to run on Node.js 22 | a new app on Node.js 24 or newer that can take a release candidate |

## Moving from Express 5

If your app runs on Express 5.3.0, replace the `express` dependency as shown above and run your tests. Nothing else should change (see the [compatibility promise](./compatibility)). If your app is still on Express 4, follow [Migrating to Express 5](/guide/migrating-5) and [Move an app from Express 4](./from-express-4).

## Going back

To return to the official package:

```bash
npm install express@5
```

## TypeScript

The fork ships its own types, ported from `@types/express` 5.0.6 and `@types/express-serve-static-core` 5.1.3 (DefinitelyTyped, MIT, credited in each file). Remove the DefinitelyTyped packages and keep `@types/node`:

```bash
npm uninstall @types/express @types/express-serve-static-core
npm install --save-dev typescript @types/node
```

Code written for `@types/express` compiles unchanged: the same type names and generics (`Request<P, ResBody, ReqBody, ReqQuery, Locals>`, `Response<ResBody, Locals>`, `RequestHandler`, `ErrorRequestHandler`, `NextFunction`, `Router`, `Application`, `Express`), route parameters inferred from the path, and the global `Express` namespace that middleware types add to (for example `req.user` from passport and `req.file` from multer). Other `@types` packages for middleware keep working; they pick up these types.

Route parameters come from the path string, in Express 5's syntax: `'/:id'` gives `id: string`, `'/files/*path'` gives `path: string[]`, and `'/list{/:page}'` gives `page?: string`. A path array and a path that is only known as a `string` give `ParamsDictionary`, and a RegExp gives `ParamsFlatDictionary`. A nested router with `mergeParams` takes its parent's parameters as a type argument: `router.get<{ team: string; member: string }>('/:member', ...)`. The body, query and `res.locals` are typed the same way, through `Request` and `Response` or the method's type arguments.

The types are tested on TypeScript 7, 5.9 and 5.2, the oldest version that `@types/node` 22 supports.

If your code imports from `express-serve-static-core`, those imports keep working while another `@types` package still installs it. To point them at the fork's types instead, add a `paths` entry to `tsconfig.json`:

```json
{
  "compilerOptions": {
    "paths": { "express-serve-static-core": ["./node_modules/express/typings/core.d.ts"] }
  }
}
```

The names usually imported from there, such as `ParamsDictionary`, `Query`, `RouteParameters` and `PathParams`, are also exported by `express`.

### Fields of your own on the request

Add them to the global `Express` namespace, as middleware types do. It needs no `paths` entry:

```ts
declare global {
  namespace Express {
    interface Request {
      tenant?: string
    }
  }
}
```

Fields added with `declare module 'express-serve-static-core'` go to the `Request` of `@types/express-serve-static-core`, which isn't the fork's: TypeScript then says that `tenant` does not exist on `Request`. Move them to the global namespace, or add the `paths` entry above, which makes the two the same.

## ES modules

`import express from 'express'` and named imports such as `import { Router, json, static as serveStatic } from 'express'` load `index.mjs`, a thin ES module wrapper over the CommonJS build. Both entries give the same objects, so an app that mixes `import` and `require` still has one copy of Express. `require('express')` keeps the export shape of Express 5.3.0, and deep requires such as `require('express/lib/express')` still work.
