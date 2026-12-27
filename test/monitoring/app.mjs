// What run.cjs does, with `import`. scripts/monitoring-tools.js copies it next
// to each node_modules/express and runs it with preload.mjs.

import express from 'express'

const lines = await globalThis.report(() => globalThis.run(express))
process.stdout.write(JSON.stringify(lines) + '\n', () => process.exit())
