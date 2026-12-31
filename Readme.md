# A fork of Express

[![CI][ci-image]][ci-url]
[![Benchmark][bench-image]][bench-url]
[![npm][npm-image]][npm-url]

This is a fork of [Express](https://github.com/expressjs/express), the web framework for Node.js, maintained at https://github.com/abedmurrar/express. It is not the official Express project. It is published on npm as [`@abedmurrar/express`](https://www.npmjs.com/package/@abedmurrar/express); install it under the name `express`, so your code and your middleware keep loading `express`:

```bash
npm install express@npm:@abedmurrar/express
```

The docs are at https://abedmurrar.github.io/express/. For an app that still runs on Express 4, see [Move an app from Express 4](https://abedmurrar.github.io/express/fork/from-express-4).

The `master` branch is a drop-in replacement for **Express 5.3.0** on **Node.js 22, 24 and 26**. It gives the same responses byte for byte, except for bug fixes. Community middleware written for Express keeps working unchanged, and so do monitoring tools such as Sentry, Datadog and New Relic. Breaking changes go to a separate `6.x` line, which needs Node.js 24 or 26.

```js
const express = require('express')
const app = express()

app.get('/', (req, res) => {
  res.send('Hello World')
})

app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000')
})
```

## What's different from Express 5.3.0

The full plan, with a decision for every open upstream issue and pull request, is in [ROADMAP.md](ROADMAP.md). The research behind it is in [research/](research/README.md). So far:

* **Proof that nothing changes by accident.** Every change runs through:
  * a differential check that sends the same requests to this fork and to Express 5.3.0 and requires identical responses;
  * the same check with popular middleware (body-parser, cors, helmet, morgan, cookie-parser, express-session, compression, multer, passport, express-rate-limit);
  * fuzzers that run that check on random apps and requests, and on random request bodies and headers, and property tests that check query parsing, routing, content negotiation, cookies, ranges, ETags and freshness on random inputs;
  * mutation testing, which makes small changes to Express's own code, one at a time, and fails when the tests miss too many of them (a minimum score of 94; the full run of 2026-12-27 on the master line scored 94.27, and `reports/mutation-reasons.md` has the reason for each change no test catches);
  * a 100% coverage gate.
* **Speed.** On GitHub's runners, small apps serve 1.4 to 1.9 times as many requests per second as on Express 5.3.0 (1.3 to 1.8 times on the 5.x line). On 5.x, an API with 100 routes under `/repos/:owner/:repo/` serves 1.7 to 2.5 times as many, and files gain less, 3% to 36%. How that was measured, and how far Fastify is ahead or behind, is on the [benchmarks page](https://abedmurrar.github.io/express/fork/benchmarks).
* **Bug fixes**, each with a regression test. They are listed in [Differences from Express 5.3.0](https://abedmurrar.github.io/express/fork/differences).
* **Opt-in additions**, such as `req.signal`, `req.originalRoute`, `app.error()`, error codes and diagnostics channels. An app that doesn't use them behaves as on Express 5.3.0.
* **A security test suite** that checks auth guards against path tricks (case, slashes, encoding, RegExp paths), header injection, redirect targets, prototype pollution and path traversal. Each check was shown to fail when its guard is broken on purpose.
* **A benchmark on every PR** against Express 5.3.0, Fastify, Koa, Hono, polka and plain `node:http`. It runs in CI, and the results are in [benchmarks/results](benchmarks/results). Each PR that changes the code also counts the CPU instructions per request in 16 scenarios against its base branch, and fails when one costs more than 1% more.
* **Our own copies of the 30 packages Express 5.3.0 installs that we change or replace** (on the 6.x line, `http-errors` in place of `statuses`), each with our fork of it (`abedmurrar/<package>`), listed in [VENDORED.md](VENDORED.md), so their bugs can be fixed here.
* **Strict TypeScript sources**, compiled to the CommonJS in `lib/` that is published.
* **Leaner tooling:** Biome for linting and formatting, V8 coverage, and fewer installed packages.
* **Built-in TypeScript types and an ES module entry** (see [TypeScript and ES modules](#typescript-and-es-modules)), checked by type tests and [`attw`](https://github.com/arethetypeswrong/arethetypeswrong.github.io).

What changed in each release is in [History.md](History.md), which the website shows as its [Changelog](https://abedmurrar.github.io/express/fork/changelog) page.

## The 6.x line

The breaking line, `6.x`, is out as a release candidate on npm's `next` tag. It needs Node.js 24 or 26, and [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md) lists each change and what to change in an app:

```bash
npm install express@npm:@abedmurrar/express@next
```

The plain install below stays on 5.x, the main line: new work and releases land there first, and `6.x` gets all of it by merging `master`. There is no date for 6.0.0. See [ROADMAP.md](ROADMAP.md).

## Installation

The `6.x` line needs Node.js 24 or 26, and `master` Node.js 22, 24 or 26. Older versions are not supported.

The fork is published on npm as `@abedmurrar/express`. Install it under the name `express`, so `require('express')` and `import express from 'express'` keep working, and so does middleware that loads `express` itself:

```bash
npm install express@npm:@abedmurrar/express
```

## TypeScript and ES modules

The package ships its own TypeScript types, so you don't need `@types/express`:

```bash
npm uninstall @types/express @types/express-serve-static-core
npm install --save-dev typescript @types/node
```

The types are ported from `@types/express` 5.0.6 and `@types/express-serve-static-core` 5.1.3, so code written for them compiles unchanged: the same names (`Request<P, ResBody, ReqBody, ReqQuery, Locals>`, `Response`, `NextFunction`, `RequestHandler`, `ErrorRequestHandler`, `Router`, `Application`, `Express` and the rest), route parameters inferred from the path, and the global `Express` namespace that middleware such as passport (`req.user`) and multer (`req.file`) add to.

```ts
import express, { type Request, type Response } from 'express'

const app = express()

app.get('/users/:id', (req, res) => {
  res.json({ id: req.params.id }) // req.params.id is a string
})

app.use((err: Error, req: Request, res: Response, next: express.NextFunction) => {
  res.status(500).json({ error: err.message })
})
```

Imports from `express-serve-static-core` keep working while another `@types` package still installs it, and its types mix with these. To use these types everywhere instead, map the module in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "paths": { "express-serve-static-core": ["./node_modules/express/typings/core.d.ts"] }
  }
}
```

The names apps import from there (`ParamsDictionary`, `Query`, `RouteParameters`, `PathParams` and the like) can also come from `express` itself.

For ES modules, `import express, { Router, json, static as serveStatic } from 'express'` loads `index.mjs`, a thin wrapper over the CommonJS build: `import` and `require` give the same objects, so there is only one copy of Express. `require('express')` and its export shape are unchanged from Express 5.3.0.

## Documentation

The fork's docs site is https://abedmurrar.github.io/express/. It has the Express 5 documentation from [expressjs.com](https://expressjs.com) (used under CC BY 4.0, with credit), plus a Fork section on what this fork changes, its compatibility promise, benchmarks and roadmap. The source is in [docs/](docs/).

## Development

```bash
git clone https://github.com/abedmurrar/express.git && cd express
npm install
npm run build                         # compile src/ into lib/ (npm test and test-ci build first)
git config core.hooksPath .githooks   # lint staged files and check commit messages

npm test                              # all tests
npm run test-ci                       # all tests, with the 100% coverage gate
npm run lint                          # Biome
npm run test:types                    # type tests (strict, loose, @types/express snippets) and the type-size budget
npm run test:types:ts5:install && npm run test:types:ts5   # the same type tests on TypeScript 5.2 and 5.9
npm run test:types:coverage           # every public declaration has a type test (needs the ts5 install above)
npm run attw                          # check the packed types and exports with Are the Types Wrong
npm run test:types:drift              # check the types in typings/ against src/ and the built lib/
REGRESSIONS_ALL=1 npm test            # also run the skipped bug tests (they fail until fixed)
PROPERTY_RUNS=10000 FUZZ_RUNS=10000 npm test   # longer property and fuzz runs (add PROPERTY_SEED / FUZZ_SEED for a new seed)

npm run bench:install && npm run bench   # the benchmark comparison (about 25 minutes)
npm --prefix docs install && npm --prefix docs run docs:dev   # the docs site, on http://localhost:5173/express/
```

Each change is one pull request in this repository, following the "Definition of done" in [ROADMAP.md](ROADMAP.md). Commits use the GitHub noreply address and carry no `Co-Authored-By` lines.

## Security

To report a security problem in this fork, see [SECURITY.md](SECURITY.md).

## Credit

Express was created by [TJ Holowaychuk](https://github.com/tj) and is maintained by the [Express team and its contributors](https://github.com/expressjs/express/graphs/contributors). Everything here builds on their work. Upstream pull requests taken into this fork keep their authors.

The 29 vendored packages keep their original licences and credits, in `src/<package>/LICENSE` (copied into `lib/` when built). [VENDORED.md](VENDORED.md) names each one's upstream project and, for the 26 we forked, our fork.

The TypeScript types in `typings/` are ported from [`@types/express`](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/express) (by Boris Yankov, Puneet Arora, Dylan Frankland and Sebastian Beltran) and [`@types/express-serve-static-core`](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/express-serve-static-core) (by Boris Yankov, Satana Charuwichitratana, Jose Luis Leon, David Stephens and Shin Ando), with the other DefinitelyTyped contributors. They are MIT licensed; each file keeps the licence header and lists what changed.

## License

[MIT](LICENSE)

[ci-image]: https://img.shields.io/github/actions/workflow/status/abedmurrar/express/ci.yml?branch=master&label=ci
[ci-url]: https://github.com/abedmurrar/express/actions/workflows/ci.yml
[bench-image]: https://img.shields.io/github/actions/workflow/status/abedmurrar/express/benchmark.yml?label=benchmark
[bench-url]: https://github.com/abedmurrar/express/actions/workflows/benchmark.yml
[npm-image]: https://img.shields.io/npm/v/@abedmurrar/express
[npm-url]: https://www.npmjs.com/package/@abedmurrar/express
