---
title: Express behind proxies
description: Learn how to configure Express.js applications to work correctly behind reverse proxies, including using the trust proxy setting to handle client IP addresses.
---

# Express behind proxies

When running an Express app behind a reverse proxy, some of the Express APIs may return different values than expected. In order to adjust for this, the `trust proxy` application setting may be used to expose information provided by the reverse proxy in the Express APIs. The most common issue is express APIs that expose the client's IP address may instead show an internal IP address of the reverse proxy.

::: info

When configuring the `trust proxy` setting, it is important to understand the exact setup of the
reverse proxy. Since this setting will trust values provided in the request, it is important that
the combination of the setting in Express matches how the reverse proxy operates.

:::

The application setting `trust proxy` may be set to one of the following types of value.

**Boolean**

If `true`, the client's IP address is understood as the left-most entry in the `X-Forwarded-For` header.

If `false`, the app is understood as directly facing the client and the client's IP address is derived from `req.socket.remoteAddress`. This is the default setting.

::: warning

When setting to `true`, it is important to ensure that the last reverse proxy trusted is removing/overwriting all of the following HTTP headers: `X-Forwarded-For`, `X-Forwarded-Host`, and `X-Forwarded-Proto`, otherwise it may be possible for the client to provide any value.

:::

**IP addresses**

An IP address, subnet, or an array of IP addresses and subnets to trust as being a reverse proxy. The following list shows the pre-configured subnet names:

- loopback - `127.0.0.1/8`, `::1/128`
- linklocal - `169.254.0.0/16`, `fe80::/10`
- uniquelocal - `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`

You can set IP addresses in any of the following ways:

```js
app.set('trust proxy', 'loopback'); // specify a single subnet
app.set('trust proxy', 'loopback, 123.123.123.123'); // specify a subnet and an address
app.set('trust proxy', 'loopback, linklocal, uniquelocal'); // specify multiple subnets as CSV
app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']); // specify multiple subnets as an array
```

When specified, the IP addresses or the subnets are excluded from the address determination process, and the untrusted IP address nearest to the application server is determined as the client's IP address. This works by checking if `req.socket.remoteAddress` is trusted. If so, then each address in `X-Forwarded-For` is checked from right to left until the first non-trusted address.

**Number**

Not supported: `app.set('trust proxy', 1)` throws (`EXPRESS_ERR_TRUST_PROXY_HOP_COUNT`). Express 5 used the address at most `n` hops away, which let a client that reached the app through fewer proxies than `n` set `req.ip` itself. Name the proxies instead: `'loopback'` when the proxy runs on the same machine, its address or subnet otherwise (`'10.0.0.0/8'`, or the load balancer's published ranges). If you must count hops, a function does it, and the risk is yours: `app.set('trust proxy', (addr, i) => i < 1)`.

**Function**

Custom trust implementation.

::: code-group

```js [JavaScript]
app.set('trust proxy', (ip) => {
  if (ip === '127.0.0.1' || ip === '123.123.123.123')
    return true; // trusted IPs
  else return false;
});
```

```ts [TypeScript]
app.set('trust proxy', (ip: string) => {
  if (ip === '127.0.0.1' || ip === '123.123.123.123')
    return true; // trusted IPs
  else return false;
});
```

:::

Enabling `trust proxy` will have the following impact:

- The value of [req.hostname](/api/request#reqhostname) is derived from the value set in the `X-Forwarded-Host` header, which can be set by the client or by the proxy.
- `X-Forwarded-Proto` can be set by the reverse proxy to tell the app whether it is `https` or `http` or even an invalid name. This value is reflected by [req.protocol](/api/request#reqprotocol) and [req.secure](/api/request#reqsecure), which session middleware reads before it sets a secure cookie. See [Secure cookies behind a proxy](/guide/cookies#behind-a-proxy).
- The [req.ip](/api/request#reqip) and [req.ips](/api/request#reqips) values are populated based on the socket address and `X-Forwarded-For` header, starting at the first untrusted address.
- When `X-Forwarded-Proto` or `X-Forwarded-Host` has several comma-separated values (a proxy that appends rather than replaces), `req.protocol` and `req.host` use the value the outermost trusted proxy wrote, counting trusted proxies the same way as `req.ip`. A value the client sent ahead of them is ignored. Express 5 used the first value.

The `trust proxy` setting is implemented using the [proxy-addr](https://www.npmjs.com/package/proxy-addr) package. For more information, see its documentation.
