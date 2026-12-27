'use strict'

// node run.cjs <app>: prints what the app's requests got, as JSON.
// scripts/framework-apps.js runs it, in a folder with its Express installed.

require('./' + process.argv[2] + '.cjs')().then((lines) => {
  process.stdout.write(JSON.stringify(lines) + '\n', () => process.exit())
})
