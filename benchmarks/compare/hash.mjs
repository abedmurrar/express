// Throwaway: what an ETag's hash costs by size of the body, and by how the body is handed over.
import { Buffer } from 'node:buffer'
import { hash } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import os from 'node:os'
import { crc32 } from 'node:zlib'

const user = (i, name) => ({
  id: i,
  name: `${name} Martin ${i}`,
  email: `user${i}@example.com`,
  active: i % 2 === 0,
  score: i * 1.5,
  tags: ['a', 'b']
})
// 64 different bodies each time, made as res.json makes them
const bodies = (n, name) =>
  Array.from({ length: 64 }, (_, k) =>
    JSON.stringify({ k, users: Array.from({ length: n }, (_, i) => user(i + k, name)) })
  )
const WAYS = {
  byteLength: (s) => Buffer.byteLength(s),
  'sha1(string)': (s) => hash('sha1', s, 'base64'),
  'sha1(Buffer.from(s))': (s) => hash('sha1', Buffer.from(s), 'base64'),
  'sha1(Buffer.from(s, latin1))': (s) => hash('sha1', Buffer.from(s, 'latin1'), 'base64'),
  'sha256(Buffer latin1)': (s) => hash('sha256', Buffer.from(s, 'latin1'), 'base64'),
  'crc32(string)': (s) => crc32(s),
  'crc32(Buffer latin1)': (s) => crc32(Buffer.from(s, 'latin1')),
  'Buffer latin1 alone': (s) => Buffer.from(s, 'latin1')
}
const med = (x) => [...x].sort((a, b) => a - b)[x.length >> 1]
let sink = 0
const lines = [`${os.cpus()[0].model}, Node ${process.version}: µs per call, median of 15`, '']
const sets = [
  ['0.1 KB', 0, 'Zoe'],
  ['1 KB', 10, 'Zoe'],
  ['4 KB', 40, 'Zoe'],
  ['10 KB', 100, 'Zoe'],
  ['100 KB', 1000, 'Zoe'],
  ['10 KB, accents', 100, 'Zoé']
]
lines.push(`| | ${sets.map(([n]) => n).join(' | ')} |`, `|---|${sets.map(() => '---').join('|')}|`)
const all = sets.map(([, n, name]) => bodies(n, name))
for (const [name, way] of Object.entries(WAYS)) {
  const row = all.map((set) => {
    const times = []
    const loops = Math.max(4, Math.round(40_000 / (set[0].length / 100 + 10)))
    for (let r = 0; r < 18; r++) {
      const t = process.hrtime.bigint()
      for (let l = 0; l < loops; l++) {
        const v = way(set[l & 63])
        sink += typeof v === 'number' ? v : v.length
      }
      times.push(Number(process.hrtime.bigint() - t) / loops / 1000)
    }
    return med(times.slice(3)).toFixed(2)
  })
  lines.push(`| ${name} | ${row.join(' | ')} |`)
}
console.log(lines.map((l) => 'HASH ' + l).join('\n'))
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
if (sink === 42) console.log(sink)
