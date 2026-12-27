# Releasing

The package is published as `@abedmurrar/express` (approved on 2026-12-22; see Releases in ROADMAP.md). Users install it under the name `express` (`npm install express@npm:@abedmurrar/express`).

Its router is a package of its own, `@abedmurrar/router`, built from this repository too (see `router` in VENDORED.md). `npm run build:package` leaves both packages in `dist/node_modules/`, and the release workflow publishes the router when its version isn't on npm yet, then Express. The repository's own `package.json` is `private`, so `npm publish` in it is refused.

## One-time setup (before a package's first publish)

npm lets you add a trusted publisher only to a package that exists, so the first version of each package is published by hand. `@abedmurrar/express` was, with 5.4.0. For the router:

1. Publish it, signed in to npm as `abedmurrar` (`npm login`; npm answers 404 to a scoped publish without a login):

   ```sh
   npm install && npm run build:package
   npm publish ./dist/node_modules/router --access public
   ```

2. Add the trusted publisher, with npm 11.10 or later and two-factor authentication on the account:

   ```sh
   npm trust github @abedmurrar/router --repo abedmurrar/express --file release.yml
   ```

   Or on npmjs.com, in the package's settings: GitHub Actions, user `abedmurrar`, repository `express`, workflow `release.yml`, no environment. The fields are case-sensitive.

3. Within 2 days, raise the version in `src/router/package.json` and make a release. A new trusted publisher that publishes nothing in that time expires, and has to be created again.

From then on, the release workflow publishes with a short-lived token npm issues for that run, with provenance, and no npm token is stored in GitHub.

## Two release lines

- **5.x** is released from `master`: fixes, upstream syncs and anything else that stays compatible with Express 5.3.0.
- **6.x**, the breaking line, is released from the `6.x` branch. Its first releases are prereleases (`6.0.0-rc.0` and on), which npm installs only with `@next`.

The script refuses a version from the wrong line: on `master` it releases only 5.x versions, and on `6.x` only 6.x versions. That matters on `6.x` while its `package.json` still says 5.x, where `patch` would make a 5.x version: give the exact version there instead (`npm run release -- 6.0.0-rc.0`).

The workflow picks the npm dist-tag from the version: `next` for a prerelease, `latest` for a release of the newest line, and `latest-<major>` for a release of an older one, so a 5.x patch published after 6.0.0 doesn't take `latest` back (`npm install express@npm:@abedmurrar/express@latest-5` installs it). The router gets the same dist-tag.

## Each release

1. Make sure the `Unreleased (fork)` section of `History.md` describes the changes. The script refuses to release an empty one.
2. From an up-to-date `master` (5.x) or `6.x` (6.x) with a clean working tree:

   ```sh
   npm run release -- patch --dry-run   # shows the version and notes, changes nothing
   npm run release -- patch             # or minor, major, prerelease, or an exact version
   ```

   This bumps the version, turns `Unreleased (fork)` into `<version> / <date>`, commits `Release v<version>` and tags `v<version>`. Nothing is pushed.
3. Push the commit and the tag:

   ```sh
   git push origin master --follow-tags   # or: git push origin 6.x --follow-tags
   ```

4. `.github/workflows/release.yml` runs CI on the tag, checks that the tag matches `package.json`, publishes the router if its version is new, then Express, with provenance (to the dist-tag above), and creates the GitHub release, whose text links to that version's section of History.md at the tag. The notes aren't copied onto the release page, because GitHub turns the upstream references they credit (such as `owner/repo#N`) into links that show up on the upstream issues.

To undo before pushing: `git tag -d v<version> && git reset --hard HEAD~1`.

This flow is adapted from the objection fork's (`abedmurrar/objection.js`).
