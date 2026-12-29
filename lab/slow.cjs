// slow.cjs <express dir> <rounds>: the timed-out test's steps, many times, with what stopped when one hangs
const os = require('node:os'), net = require('node:net'), fs = require('node:fs'), path = require('node:path'), express = require(path.resolve(process.argv[2])), N = Number(process.argv[3])
const big = path.join(os.tmpdir(), 'slow-big-' + process.pid + '.bin'), SIZE = 32 * 1024 * 1024; if (!fs.existsSync(big)) { fs.writeFileSync(big, ''); fs.truncateSync(big, SIZE) }
let onRes; const app = express(); app.use((q, s, n) => { onRes(s); n() }); app.get('/', (q, s) => s.sendFile(big)); const count = {}
const server = app.listen(0, '127.0.0.1', async () => {
  for (let i = 0; i < N; i++) {
    const res = new Promise((r) => (onRes = r)), t0 = Date.now(), c = net.connect(server.address().port, '127.0.0.1'); let got = 0, how = [], first
    const paused = new Promise((r) => (first = r)); c.once('data', () => { c.pause(); first() }); c.on('data', (d) => (got += d.length)).on('error', (e) => how.push(e.code)).on('end', () => how.push('end'))
    const closed = new Promise((r) => c.on('close', r)); c.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')
    const early = await Promise.race([paused, new Promise((r) => setTimeout(r, 6000, 'no first bytes').unref())]); if (early) { console.log(i, early, how); count[early] = (count[early] ?? 0) + 1; c.destroy(); continue }
    const s = await res; await new Promise((r) => setTimeout(r, i % 7 * 10)); c.resume()
    const hung = await Promise.race([closed.then(() => false), new Promise((r) => setTimeout(r, 4000, true).unref())]); if (Date.now() - t0 > 2000) console.log(i, 'took', Date.now() - t0); const k = (hung ? 'HUNG ' : '') + how.join('+') + (got > SIZE ? ' whole' : ' short ' + got); count[k] = (count[k] ?? 0) + 1
    if (hung) console.log(i, { got, need: s.writableNeedDrain, ended: s.writableEnded, finished: s.writableFinished, sock: s.socket && { len: s.socket.writableLength, need: s.socket.writableNeedDrain } })
    c.destroy()
  }
  console.log(count); process.exit()
})
