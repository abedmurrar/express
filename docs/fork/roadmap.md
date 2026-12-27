---
title: Roadmap
description: A summary of the abedmurrar/express roadmap, from the test safety net to bug fixes, speed-ups, TypeScript and a 6.0 line.
---

# Roadmap

The full plan is [ROADMAP.md](https://github.com/abedmurrar/express/blob/master/ROADMAP.md). It records a decision for every open upstream issue and pull request, and the research behind it is in [`research/`](https://github.com/abedmurrar/express/tree/master/research).

## Two lines

- **`master`, the compatible line:** a drop-in replacement for Express 5.3.0 on Node.js 22, 24 and 26 (see the [compatibility promise](./compatibility)). Upstream `master` gets merged in regularly.
- **`6.x`, the next major:** holds the breaking changes, needs Node.js 24 or 26, and `master` gets merged into it. [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md) lists each change and what to change in an app.

## Releases

The first npm release was `@abedmurrar/express` 5.4.0, from `master`; the latest is on npm's `latest` tag. `6.x` is published as release candidates on the `next` tag, and requires Node.js 24. Each release's changes are on the [Changelog](./changelog) page.

## Where we are

- **5.x (`master`)** is the main line, on npm as `latest`: speed, mutation testing, upstream's fixes and patch releases land here first.
- **6.x** is published as release candidates on npm's `next` tag. Getting it to 6.0.0 is a priority, with no date: the release candidates get time to be tried, and `master` keeps being merged into it, so it gets every 5.x speed-up and fix. Its breaking changes are to an app's own code; the middleware test suites run on both lines, so community middleware keeps working on 6.x too.

## Order of work

1. **6.0.0-rc.0** is on npm's `next` tag (see [Install the fork](./install)), and the [generator](../starter/generator) makes apps on either line with `--express 5` or `--express 6`.
2. **5.x speed:** a profile of each benchmark scenario shows where Express's own time goes; one PR for each cost worth cutting, with before and after numbers. Done from the profile of 2026-12-26, in instructions per request: `res.format()` with a browser's Accept header -32.5%, a flat form body -23.8%, a small file from `express.static` -7.4%, and ten middleware -2.2%.
3. **Mutation testing:** every mutant that survives the tests has a written reason, and the workflow fails below a score of 94 (the full run of 2026-12-26 scored 94.25). A new survivor gets a test or a reason.
4. **Upstream:** Express's new issues and pull requests, and fixes in the packages we vendor, as they come.
5. **6.0.0:** what the release candidates turn up, worked alongside 5.x, and 6.0.0 when nothing is left; no fixed date.

The first plan (foundation, tests, TypeScript and dependencies, bug fixes, performance, additions, our 6.0, HTTP/2) is done. Docs ride along with each item.

## Keeping up with what we vendor

The packages Express needs are vendored or forked (see [VENDORED.md](https://github.com/abedmurrar/express/blob/master/VENDORED.md)), so their upstream fixes don't arrive through `npm update`. Each package is checked against its upstream repository for fixes after the release we vendor, released or not. A fix goes into our fork first, with upstream's tests, and then into Express.

## Rules every change follows

- Tests for the change, and a regression test that fails before and passes after for any bug.
- No difference from Express 5.3.0 in the differential harness, except the ones listed on purpose.
- Coverage stays at 100%, and the ecosystem suite passes.
- A benchmark run for any change to the code apps run.
- Upstream pull requests taken into the fork keep their authors.
