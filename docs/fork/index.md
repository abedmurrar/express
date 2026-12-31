---
title: The fork
description: What abedmurrar/express is, how it relates to Express, and where to find what it changes.
---

# The fork

[abedmurrar/express](https://github.com/abedmurrar/express) is an unofficial fork of [Express](https://expressjs.com), the web framework for Node.js. It is not the official Express project. It is published on npm as [`@abedmurrar/express`](https://www.npmjs.com/package/@abedmurrar/express): see [Install the fork](./install).

The `master` branch is a drop-in replacement for **Express 5.3.0** on **Node.js 22, 24 and 26**. It gives the same responses byte for byte, except for bug fixes, and community middleware written for Express keeps working unchanged. Breaking changes go to a separate `6.x` line, which needs Node.js 24 or 26.

The rest of this site is the Express 5.x documentation from [expressjs.com](https://expressjs.com), and it applies to the fork as written. This section covers only what the fork adds:

- [Differences from Express 5.3.0](./differences): everything the fork has changed so far.
- [New APIs](./new-apis): what the fork adds that Express 5.3.0 doesn't have, with an example of each.
- [Compatibility promise](./compatibility): what "drop-in" means and how each change is checked.
- [Benchmarks](./benchmarks): how fast the fork is compared with Express 5.3.0 and other frameworks.
- [Roadmap](./roadmap): what comes next.
- [Changelog](./changelog): what changed in each release.
- [Install the fork](./install): how to try it in your app.
- [Move an app from Express 4](./from-express-4): what the Express 5 migration guide leaves out, and how to keep Express 4's `req.query` and `req.body`.
- [Use the fork with TypeScript](./typescript): typing handlers, route parameters, error handlers, routers and the fork's own APIs, and running `.ts` files with Node.js.

## Credit

Express was created by [TJ Holowaychuk](https://github.com/tj) and is maintained by the [Express team and its contributors](https://github.com/expressjs/express/graphs/contributors). Everything here builds on their work. The documentation outside this section is adapted from [expressjs.com](https://github.com/expressjs/expressjs.com) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); see the [licence page](/LICENSE) for what was changed.

To report a problem with the fork, open an issue at [abedmurrar/express](https://github.com/abedmurrar/express/issues), not on the Express project. Security reports follow the fork's [security policy](https://github.com/abedmurrar/express/blob/master/SECURITY.md).
