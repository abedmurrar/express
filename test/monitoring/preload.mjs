// node --import ./preload.mjs <folder>/app.mjs <tool>
// Starts the tool before an app that loads Express with `import`.

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

globalThis.report = require('./' + process.argv[2] + '.cjs')
globalThis.run = require('./app.cjs')
