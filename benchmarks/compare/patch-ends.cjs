// Throwaway: copies of compression and express-session where a method of the
// response is replaced by a function that has a name first.
// node patch-ends.cjs <node_modules>
const fs = require('node:fs'), path = require('node:path')
for (const name of ['compression', 'express-session']) {
  const from = path.join(process.argv[2], name), to = `${from}-patched`
  fs.cpSync(from, to, { recursive: true })
  const file = path.join(to, 'index.js')
  let n = 0
  const text = fs.readFileSync(file, 'utf8').replace(/^    res\.(flush|write|end|on) = (function \1 ?\([^]*?\n    \});?\n/gm, (_, key, fn) => (n++, `    ${fn}\n    res.${key} = ${key}\n`))
  fs.writeFileSync(file, text)
  require(file)
  console.log(`PATCHED ${name}: ${n} functions`)
}
