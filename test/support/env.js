process.env.NODE_ENV = 'test'
process.env.NO_DEPRECATION = 'body-parser,express'
// 6.x: Express's deprecations are Node's own DeprecationWarnings
// (utils.deprecate), which NO_DEPRECATION doesn't reach;
// test/fork-deprecations.js runs them in child processes
process.noDeprecation = true
