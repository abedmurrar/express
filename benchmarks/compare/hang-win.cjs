// hang-win.cjs <checkout>: runs test/property/leaving.ts there with a line in a file before each
// step, and says where it was once nothing has happened for a minute
const fs = require('node:fs'), path = require('node:path'), { spawn, execSync } = require('node:child_process')
const dir = path.resolve(process.argv[2]), file = path.join(dir, 'test/property/leaving.ts'), marks = path.join(dir, 'marks.txt')
let t = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const r = (a, b) => { if (!t.includes(a)) throw new Error('not in the test: ' + a); t = t.replaceAll(a, b) }
r("describe('clients that leave", "const MARKS = fs.openSync(" + JSON.stringify(marks) + ", 'a')\nconst mark = (s) => void fs.writeSync(MARKS, `${process.pid} ${Date.now() % 1e7} ${s}\\n`)\ndescribe('clients that leave")
r('  const address = socketPath()\n', '  const address = socketPath()\n  mark(`APP ${express === ours ? "ours" : "5.3.0"} ${JSON.stringify([entries, request])}`)\n')
r('  await quiet()\n', '  mark("quiet")\n  await quiet()\n  mark("quiet over")\n')
r('  client.destroy()\n', '  mark("destroy")\n  client.destroy()\n  mark("destroyed")\n')
r('leave: () => (client.destroy(), gone!)', 'leave: () => (mark("leave"), client.destroy(), mark("left"), gone!)')
r('  await new Promise((resolve) => server.close(resolve))\n', '  mark("close")\n  await new Promise((resolve) => server.close(resolve))\n  mark("closed")\n')
fs.writeFileSync(file, t); fs.writeFileSync(marks, '')
const child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'test/property/leaving.ts', ...process.argv.slice(3)], { cwd: dir, stdio: 'inherit' })
let size = 0, still = 0
const timer = setInterval(() => {
  const now = fs.statSync(marks).size
  still = now === size ? still + 1 : 0; size = now
  if (still < 12) return
  const lines = fs.readFileSync(marks, 'utf8').trimEnd().split('\n')
  console.log(`\nNOTHING FOR A MINUTE, after ${lines.filter((l) => / APP /.test(l)).length} apps. The last steps:\n` + lines.slice(-14).join('\n'))
  const ps = 'powershell -NoProfile -Command "Get-Process node | Select-Object Id,CPU,@{n=\'Threads\';e={$_.Threads.Count}} | Format-Table"'
  for (let i = 0; i < 2; i++) { console.log(execSync(ps).toString().trim()); execSync('ping -n 6 127.0.0.1') }
  for (const pid of new Set(lines.map((l) => l.split(' ')[0]))) console.log(execSync(`powershell -NoProfile -Command "(Get-Process -Id ${pid}).Threads | Select-Object Id,ThreadState,WaitReason,TotalProcessorTime | Format-Table"`).toString().trim())
  try { execSync(`taskkill /T /F /PID ${child.pid}`) } catch {}
  process.exit(0)
}, 5000)
child.on('exit', (code) => { clearInterval(timer); console.log(`ended by itself, exit ${code}, ${fs.readFileSync(marks, 'utf8').split(' APP ').length - 1} apps`) })
