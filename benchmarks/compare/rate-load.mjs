// rate-load.mjs <port> <scenario> <requests/s> <seconds> <seed>: requests at random moments (Poisson), at a set mean
// rate, over 100 kept connections. Each time is counted from the moment the request was due, so a pause of the server
// counts for every request that was due during it. Prints one line of JSON.
import { Buffer } from 'node:buffer'
import net from 'node:net'
import { CHECKS } from './servers.ts'
const [port, name, rate, seconds, seed] = process.argv.slice(2).map((a, i) => (i === 1 ? a : Number(a)))
const c = CHECKS[name]
const REQUEST = Buffer.from(
  `${c.method} ${c.path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: keep-alive\r\n${Object.entries(
    c.headers ?? {}
  )
    .map((h) => `${h.join(': ')}\r\n`)
    .join(
      ''
    )}${c.body ? `Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(c.body)}\r\n` : ''}\r\n${c.body ?? ''}`
)
let x = seed * 7919 + 1
const random = () => {
  x = (x + 0x6d2b79f5) | 0
  let t = Math.imul(x ^ (x >>> 15), 1 | x)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
// when each request is due, in ms from the start
const due = []
for (let t = 0; t < seconds * 1000; t += (-Math.log(1 - random()) * 1000) / rate) due.push(t)
const times = new Float64Array(due.length)
const late = new Float64Array(due.length)
const open = () =>
  new Promise((ok, no) => {
    const socket = net.connect(port, '127.0.0.1', () => ok(socket))
    socket.setNoDelay(true)
    socket.once('error', no)
  })
// the length of an answer: all of one scenario's answers have the same
const length = await new Promise((ok, no) => {
  open().then((socket) => {
    let got = ''
    socket.setEncoding('latin1').on('data', (d) => {
      got += d
      const end = got.indexOf('\r\n\r\n')
      if (end === -1) return
      const size = /\r\ncontent-length: (\d+)/i.exec(got.slice(0, end))
      if (!got.startsWith(`HTTP/1.1 ${c.status} `) || !size) return no(new Error(`odd answer: ${got.slice(0, 300)}`))
      if (got.length >= end + 4 + Number(size[1])) {
        socket.destroy()
        ok(end + 4 + Number(size[1]))
      }
    })
    socket.write(REQUEST)
  }, no)
})
const free = []
const waiting = []
let done = 0
let start = 0
const sockets = await Promise.all(
  Array.from({ length: 100 }, async () => {
    const socket = await open()
    const one = { socket, nth: -1, left: 0 }
    socket.on('data', (d) => {
      one.left -= d.length
      if (one.left > 0) return
      if (one.left < 0 || d.length === 0) throw new Error(`an answer of another length: ${d.toString('latin1')}`)
      times[one.nth] = performance.now() - start - due[one.nth]
      done++
      if (waiting.length) send(one, waiting.shift())
      else free.push(one)
    })
    socket.on('close', () => {
      if (done < due.length) throw new Error('the server closed a connection')
    })
    free.push(one)
    return one
  })
)
function send(one, nth) {
  one.nth = nth
  one.left = length
  late[nth] = performance.now() - start - due[nth]
  one.socket.write(REQUEST)
}
let next = 0
let most = 0
start = performance.now()
await new Promise((ok) => {
  // never sleeps: a timer is a millisecond late
  const turn = () => {
    const now = performance.now() - start
    while (next < due.length && due[next] <= now) {
      if (free.length) send(free.pop(), next++)
      else waiting.push(next++)
    }
    most = Math.max(most, 100 - free.length)
    if (done === due.length) ok()
    else setImmediate(turn)
  }
  turn()
})
const took = (performance.now() - start) / 1000
for (const { socket } of sockets) socket.destroy()
const at = (list, q) => list[Math.min(list.length - 1, Math.floor(list.length * q))]
times.sort()
late.sort()
console.log(
  JSON.stringify({
    requests: due.length,
    rps: due.length / took,
    p50: at(times, 0.5) * 1000,
    p90: at(times, 0.9) * 1000,
    p99: at(times, 0.99) * 1000,
    p999: at(times, 0.999) * 1000,
    max: times.at(-1) * 1000,
    late99: at(late, 0.99) * 1000,
    most
  })
)
