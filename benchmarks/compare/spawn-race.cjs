// Throwaway: on Windows, does spawnSync() in one thread wait for a process that another
// thread started at the same moment, because that one inherited the output pipe?
const { spawn, spawnSync, fork } = require('node:child_process')
const { Worker, isMainThread, workerData } = require('node:worker_threads')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ROUNDS = 150
const LONG = 3000
const role = workerData?.role ?? process.argv[2]
const how = workerData?.how ?? process.argv[3]
if (role === 'long') {
  // starts a process of 3 seconds again and again, as test/robustness/memory.ts does
  let n = 0
  const next = () => { if (n++ < ROUNDS * 2) { spawn(process.execPath, ['-e', `setTimeout(() => {}, ${LONG})`], { stdio: 'ignore' }).unref(); setTimeout(next, 120) } else process.exit() }
  next()
} else if (role === 'short') {
  const times = []
  const file = path.join(os.tmpdir(), `spawn-race-${process.pid}-${how}`)
  for (let i = 0; i < ROUNDS; i++) {
    const start = Date.now()
    if (how === 'file') {
      const fd = fs.openSync(file, 'w')
      spawnSync(process.execPath, ['-e', 'console.log(1)'], { stdio: ['ignore', fd, fd] })
      fs.closeSync(fd)
    } else spawnSync(process.execPath, ['-e', 'console.log(1)'], { encoding: 'utf8' })
    times.push(Date.now() - start)
  }
  times.sort((a, b) => a - b)
  console.log(`RACE ${process.platform} ${process.version} ${how}: median ${times[ROUNDS >> 1]} ms, longest ${times.slice(-5).join(' ')} ms, over ${LONG / 2} ms: ${times.filter((t) => t > LONG / 2).length} of ${ROUNDS}`)
  process.exit()
} else {
  ;(async () => {
    for (const how of ['pipe', 'file', 'processes']) {
      const start = (role) => (how === 'processes' ? fork(__filename, [role, how]) : new Worker(__filename, { workerData: { role, how } }))
      const long = start('long')
      const short = start('short')
      await new Promise((resolve) => short.on('exit', resolve))
      await (long.terminate?.() ?? long.kill())
      await new Promise((resolve) => setTimeout(resolve, LONG + 500))
    }
  })()
}
