// Not from upstream. The fork remembers how it parsed the Accept headers of earlier
// requests, and which addresses `trust proxy` trusts. A client chooses both, and Node
// takes 16 KB of headers: what is remembered must stay small. Up to 5.5.15, 400
// requests could leave 194 MB behind, where Express 5.3.0 keeps nothing.

import assert from 'node:assert'
import v8 from 'node:v8'
import vm from 'node:vm'
import baseline from 'express-baseline'
import express from '..'

v8.setFlagsFromString('--expose-gc')
const gc: () => void = vm.runInNewContext('gc')

const MB = 1024 * 1024

/** The memory in use, of what can't be freed. */
async function used() {
  // the last test's memory is free only once its function has returned
  await new Promise(setImmediate)
  gc()
  const { heapUsed, external } = process.memoryUsage()
  return heapUsed + external
}

/** A request as `app` gets it, without a server. */
function requestTo(app, headers) {
  return Object.assign(Object.create(app.request), { app, headers, socket: { remoteAddress: '127.0.0.1' } })
}

const methods = {
  accept: ['accepts', 'json', 'html'],
  'accept-encoding': ['acceptsEncodings', 'gzip'],
  'accept-language': ['acceptsLanguages', 'en'],
  'accept-charset': ['acceptsCharsets', 'utf-8']
}

describe('what is remembered of request headers (fork)', function () {
  for (const [header, [method, ...types]] of Object.entries(methods)) {
    // the most specs that fit in 15,000 characters
    const spec = header === 'accept' ? 'a/b' : 'a'
    const long = Array(Math.floor(15000 / (spec.length + 1)))
      .fill(spec)
      .join(',')

    it(`takes little memory for ${header} headers of 15 KB`, async function () {
      const app = express()
      const before = await used()
      for (let i = 0; i < 99; i++) {
        requestTo(app, { [header]: `${long},x${i}/y` })[method](...types)
      }
      const kept = ((await used()) - before) / MB
      assert.ok(kept < 5, `${kept.toFixed(1)} MB kept`)
    })

    it(`gives Express 5.3.0's answers for ${header} headers of any length`, function () {
      for (const length of [10, 1000, 1023, 1024, 1025, 15000]) {
        for (const last of [types[0], 'x']) {
          const end = `,${header === 'accept' ? `application/${last}` : last};q=0.5`
          const value = long.slice(0, length - end.length).replace(/[,/]$/, 'a') + end
          // twice: the second is remembered, or not
          for (let i = 0; i < 2; i++) {
            const [ours, theirs] = [express, baseline].map((copy) => {
              const req = requestTo(copy(), { [header]: value })
              return [req[method](...types), req[method]()]
            })
            assert.deepStrictEqual(ours, theirs, `${length} characters`)
          }
        }
      }
    })
  }

  for (const [name, addressOf, before] of [
    ['an address after 15 KB', (i) => `2001:0db8:85a3:0000:0000:8a2e:0370:${i.toString(16).padStart(4, '0')}`, 15000],
    ['a text of 15 KB instead of an address', (i) => 'a'.repeat(15000) + i, 7]
  ] as [string, (i: number) => string, number][]) {
    it(`takes little memory for X-Forwarded-For headers with ${name}`, async function () {
      const app = express()
      app.set('trust proxy', ['loopback', '10.0.0.0/8'])
      const start = await used()
      for (let i = 0; i < 900; i++) {
        const address = addressOf(i)
        assert.strictEqual(requestTo(app, { 'x-forwarded-for': `${'b'.repeat(before)}, ${address}` }).ip, address)
      }
      const kept = ((await used()) - start) / MB
      assert.ok(kept < 5, `${kept.toFixed(1)} MB kept`)
      // the app is in use until here
      assert.strictEqual(requestTo(app, {}).ip, '127.0.0.1')
    })
  }

  it("gives Express 5.3.0's req.ip for a socket whose address is no text", function () {
    for (const remoteAddress of [undefined, null, '', 5]) {
      const [ours, theirs] = [express, baseline].map((copy) => {
        const app = copy()
        app.set('trust proxy', 'loopback')
        const req = Object.assign(requestTo(app, { 'x-forwarded-for': '1.1.1.1' }), { socket: { remoteAddress } })
        return [0, 1].map(() => {
          try {
            return req.ip
          } catch (err) {
            return String(err)
          }
        })
      })
      assert.deepStrictEqual(ours, theirs, String(remoteAddress))
    }
  })
})
