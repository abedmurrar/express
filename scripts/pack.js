'use strict'

const { execFileSync } = require('node:child_process')
const path = require('node:path')

const MODULES = path.join(__dirname, '..', 'dist', 'node_modules')

/**
 * Packs the two packages `npm run build:package` leaves in dist/ into
 * `folder`, and returns the dependencies a project needs to install them:
 * `file:` specs of the tarballs, given from `from`. Express's own dependency
 * on the router is met by the `router` here, which has the name and version it
 * asks for, so a router that isn't on npm yet is tested as well.
 *
 * `npmCli` is npm's cli.js, which needs no shell on Windows.
 */
module.exports = function pack(npmCli, folder, from) {
  const dependencies = {}
  for (const name of ['express', 'router']) {
    const args = [npmCli, 'pack', path.join(MODULES, name), '--json', '--pack-destination', folder]
    const packed = JSON.parse(execFileSync(process.execPath, args, { cwd: folder, encoding: 'utf8' }))
    const tarball = path.join(folder, packed[0].filename)
    dependencies[name] = 'file:' + path.relative(from, tarball).split(path.sep).join('/')
  }
  return dependencies
}
