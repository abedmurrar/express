// fresh.cjs <express dir> <rounds>: download a file made just before, and time each step
const os = require('node:os'), net = require('node:net'), fs = require('node:fs'), path = require('node:path'), express = require(path.resolve(process.argv[2])), N = Number(process.argv[3])
const SIZE = 32 * 1024 * 1024, app = express(); let big; app.get('/', (q, s) => s.sendFile(big)); const firsts = [], wholes = []
const server = app.listen(0, '127.0.0.1', async () => {
  for (let i = 0; i < N; i++) {
    big = path.join(os.tmpdir(), `fresh-${process.pid}-${i}.bin`); const fd = fs.openSync(big, 'w'); fs.ftruncateSync(fd, SIZE); fs.writeSync(fd, 'START', 0); fs.writeSync(fd, 'END', SIZE - 3); fs.closeSync(fd)
    const t0 = Date.now(), c = net.connect(server.address().port, '127.0.0.1'); let got = 0, first = 0; c.on('error', (e) => console.log('ERROR', e.code)); c.on('data', (d) => { first ||= Date.now() - t0; got += d.length }); c.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')
    await new Promise((r) => c.on('close', r)); firsts.push(first); wholes.push(Date.now() - t0); if (got < SIZE) console.log('SHORT', got); fs.rmSync(big, { force: true })
  }
  const q = (a) => a.sort((x, y) => x - y) && [0.5, 0.99, 1].map((p) => a[Math.min(a.length - 1, Math.floor(a.length * p))]).join(' / '); console.log('FRESH first byte ms, middle / 99% / most:', q(firsts), ' whole:', q(wholes)); process.exit()
})
