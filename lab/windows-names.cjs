// Which other names does Windows open for a file, through Node's fs?
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execSync } = require('node:child_process')

const sh = (command) => {
  try {
    return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (err) {
    return `failed: ${String(err.stdout || err.message).trim().slice(0, 200)}`
  }
}

for (const base of [os.tmpdir(), process.cwd(), 'C:\\']) {
  let root
  try {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(base, 'names-')))
  } catch (err) {
    console.log(base, err.code)
    continue
  }
  fs.mkdirSync(path.join(root, '.folder'))
  fs.mkdirSync(path.join(root, 'a-long-folder-name'))
  for (const name of ['.dot', '.folder/config', 'a-long-folder-name/file.txt', 'plain.txt', 'a-long-file-name.html']) fs.writeFileSync(path.join(root, name), 'content')
  console.log(`== ${root} (${process.version})`)
  console.log(sh(`fsutil 8dot3name query ${root.slice(0, 2)}`))
  console.log(sh(`cmd /c dir /x /a "${root}"`))
  for (const name of [
    '.dot', 'DOT~1', '.folder/config', 'FOLDER~1/config', 'folder~1/config',
    'a-long-folder-name/file.txt', 'A-LONG~1/file.txt', 'A-LONG~1.HTM', 'a-long~1.htm',
    'plain.txt.', 'plain.txt ', 'plain.txt::$DATA', 'plain.txt:other', 'a-long-folder-name./file.txt', 'a-long-folder-name /file.txt',
    'a-long-folder-name::$INDEX_ALLOCATION/file.txt', 'a-long-folder-name:$I30:$INDEX_ALLOCATION/file.txt', '.folder::$INDEX_ALLOCATION/config'
  ]) {
    const full = path.resolve(path.join(root, name))
    let answer
    try {
      const stat = fs.statSync(full)
      answer = stat.isFile() ? `file, ${JSON.stringify(fs.readFileSync(full, 'utf8'))}, real name ${path.relative(root, fs.realpathSync.native(full))}` : 'not a file'
    } catch (err) {
      answer = err.code
    }
    console.log(JSON.stringify(name).padEnd(56), answer)
  }
  fs.rmSync(root, { recursive: true })
}
