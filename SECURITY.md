# Security policy

This policy covers this fork (https://github.com/abedmurrar/express). For the official Express project, see https://github.com/expressjs/express/security/policy.

## Reporting a problem

Please report security problems privately, using GitHub's **Report a vulnerability** button on this repository's [Security tab](https://github.com/abedmurrar/express/security). Please don't open a public issue or pull request for them.

Include what you found, how to reproduce it (a minimal app is ideal), the version or commit you tested, and what an attacker could do with it.

## What happens next

The report is confirmed and assessed. The fix is developed privately where possible, released, and then the advisory is published with credit to the reporter, unless they'd rather stay anonymous.

## Packages we have copies of

This fork has its own copies of 30 packages, such as `qs`, `send` and `path-to-regexp` ([VENDORED.md](VENDORED.md)). `npm audit` can't match an advisory for one of them to this package, so a workflow looks up the versions they follow every day (`npm run check:advisories`). If an advisory applies to our copy, we release a fix.

## Supported versions

The latest 5.x release of `@abedmurrar/express` (npm's `latest`, compatible with Express 5.3.0) gets security fixes, on Node.js 22, 24 and 26. So does the latest 6.x release candidate (npm's `next`), on Node.js 24 and 26. A fix is a new release: older versions of a line don't get one of their own.

Published advisories are on the [Security tab](https://github.com/abedmurrar/express/security/advisories?state=published), each with the versions that fix it.
