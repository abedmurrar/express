'use strict'

// Aikido's firewall (Zen), with AIKIDO_BLOCK=true in the environment: a handler
// that opens a file named by an attack gets an error. This one patches Express
// as it is required. With `import`, `-r @aikidosec/firewall/instrument` rewrites
// Express's source instead, and this does nothing.
require('@aikidosec/firewall')

module.exports = (run) => run()
