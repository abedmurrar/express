// Throwaway: what building req.params costs, and what a prototype-less object in V8's fast form would cost.
import { appendFileSync } from 'node:fs'
import os from 'node:os'
const re = /^(?:\/users\/([^/]+))(?:\/$)?$/i; const re3 = /^(?:\/a\/([^/]+)\/b\/([^/]+)\/c\/([^/]+))(?:\/$)?$/i
const urls = Array.from({ length: 1024 }, (_, i) => '/users/' + (i * 7919)); const urls3 = Array.from({ length: 1024 }, (_, i) => `/a/${i * 7919}/b/x${i}/c/${i * 31}`)
const names = ['id']; const names3 = ['a', 'b', 'c']
const decode = (s) => (s.indexOf('%') === -1 ? s : decodeURIComponent(s))
const loop = (re, urls, names, build) => (n) => { let s = 0; for (let i = 0; i < n; i++) { const m = re.exec(urls[i & 1023]); const p = build(m, names); s += p === undefined ? m[1].length : p[names[0]].length } return s }
const setProto = Object.setPrototypeOf
const ways = {
  'the regular expression alone': () => undefined,
  'and decode, no object': (m, names) => { let l = 0; for (let i = 1; i < m.length; i++) l += decode(m[i]).length; return l < 0 ? {} : undefined },
  'plain {} (not possible: has a prototype)': (m, names) => { const p = {}; for (let i = 1; i < m.length; i++) p[names[i - 1]] = decode(m[i]); return p },
  'Object.create(null), as now': (m, names) => { const p = Object.create(null); for (let i = 1; i < m.length; i++) p[names[i - 1]] = decode(m[i]); return p },
  '{ __proto__: null }': (m, names) => { const p = { __proto__: null }; for (let i = 1; i < m.length; i++) p[names[i - 1]] = decode(m[i]); return p },
  '{} then setPrototypeOf(null) last': (m, names) => { const p = {}; for (let i = 1; i < m.length; i++) p[names[i - 1]] = decode(m[i]); return setProto(p, null) },
  '{} then setPrototypeOf(null) first': (m, names) => { const p = setProto({}, null); for (let i = 1; i < m.length; i++) p[names[i - 1]] = decode(m[i]); return p }
}
const out = [`${os.cpus()[0].model}, Node ${process.version}, ns per match, best of 7`, '', '| way | one parameter | three |', '|---|---|---|']
const N = 2e6; const best = {}
for (let r = 0; r < 7; r++) for (const [name, build] of Object.entries(ways)) for (const [k, a] of [['1', [re, urls, names]], ['3', [re3, urls3, names3]]]) {
  const key = name + k; const fn = (best[key] ??= { fn: new Function('decode', 'setProto', `return (re, urls, names) => { const build = ${build}; return (${loop})(re, urls, names, build) }`)(decode, setProto)(...a), ns: Infinity })
  fn.fn(2e5); const t = process.hrtime.bigint(); fn.fn(N); fn.ns = Math.min(fn.ns, Number(process.hrtime.bigint() - t) / N)
}
for (const name of Object.keys(ways)) out.push(`| ${name} | ${best[name + '1'].ns.toFixed(0)} | ${best[name + '3'].ns.toFixed(0)} |`)
console.log(out.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out.join('\n') + '\n')
