# @abedmurrar/router

The router of [`@abedmurrar/express`](https://www.npmjs.com/package/@abedmurrar/express), a fork of Express. It is [`router`](https://www.npmjs.com/package/router) 2.3.0 in TypeScript, with the fixes and speed-ups listed in the fork's [changelog](https://github.com/abedmurrar/express/blob/master/History.md).

It is made for the fork, which installs it by itself under the name `router`. Each release of the fork asks for one exact version, so there is no reason to install or update it on its own.

It is a package of its own because monitoring tools, such as Sentry and Datadog, find Express's router by the folder `node_modules/router`.

[MIT](LICENSE)
