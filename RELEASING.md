# Releasing

The package is published as `@abedmurrar/express` (approved on 2026-12-22; see Releases in ROADMAP.md). Users install it under the name `express` (`npm install express@npm:@abedmurrar/express`).

## One-time setup (before the first publish)

npm lets you add a trusted publisher only to a package that exists, so the first version is published by hand, as the objection fork's `@abedmurrar/objection-soft-delete` was:

1. Make the first release commit and tag as in "Each release" below (`npm run release -- minor` gives 5.4.0), and push them. The release workflow fails at the publish step, because no trusted publisher exists yet; that's expected.
2. From that tag, signed in to npm as `abedmurrar` (`npm login`; npm answers 404 to a scoped publish without a login):

   ```sh
   git checkout v5.4.0
   npm install --ignore-scripts && npm run build
   npm publish --access public
   git checkout master
   ```

3. On npmjs.com, open the settings of `@abedmurrar/express` and add a trusted publisher: GitHub Actions, user `abedmurrar`, repository `express`, workflow `release.yml`, no environment. The fields are case-sensitive. A new trusted publisher must be used by a release within 2 days, or it expires and has to be created again.

From then on, the release workflow publishes with a short-lived token npm issues for that run, with provenance, and no npm token is stored in GitHub.

## Two release lines

- **5.x** is released from `master`: fixes, upstream syncs and anything else that stays compatible with Express 5.3.0.
- **6.x**, the breaking line, is released from the `6.x` branch. Its first releases are prereleases (`6.0.0-rc.0` and on), which npm installs only with `@next`.

The script refuses a version from the wrong line: on `master` it releases only 5.x versions, and on `6.x` only 6.x versions. That matters on `6.x` while its `package.json` still says 5.x, where `patch` would make a 5.x version: give the exact version there instead (`npm run release -- 6.0.0-rc.0`).

The workflow picks the npm dist-tag from the version: `next` for a prerelease, `latest` for a release of the newest line, and `latest-<major>` for a release of an older one, so a 5.x patch published after 6.0.0 doesn't take `latest` back (`npm install express@npm:@abedmurrar/express@latest-5` installs it).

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

4. `.github/workflows/release.yml` runs CI on the tag, checks that the tag matches `package.json`, publishes with provenance (to the dist-tag above), and creates the GitHub release, whose text links to that version's section of History.md at the tag. When only that last job (`github-release`) fails, run the failed jobs again: the version isn't published a second time, which npm would refuse. The notes aren't copied onto the release page, because GitHub turns the upstream references they credit (such as `owner/repo#N`) into links that show up on the upstream issues.

To undo before pushing: `git tag -d v<version> && git reset --hard HEAD~1`.

This flow is adapted from the objection fork's (`abedmurrar/objection.js`).
