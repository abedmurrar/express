// Not from upstream. A handler can answer after the request has left the app:
// its slow work ends after a timeout called next(err) and the client got the
// error page. On Express 5.3.0 `req.next` was undefined by then, so the error
// of res.sendFile, res.download or res.render was a TypeError where nothing
// catches it, and the process ended. It goes to the final handler now, which
// logs it, as it logs any error that no handler takes.

import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import request from 'supertest'
import express from '..'

const FILE = path.join(__dirname, 'fixtures', 'name.txt')

// what app logs when `answer` runs after the client got the 503 of a timeout
async function lateAnswer(answer: (res: import('..').Response) => void): Promise<string[]> {
  const app = express()
  app.set('env', 'development')
  app.set('views', path.join(__dirname, 'fixtures'))
  app.engine('tmpl', function (_path, options, callback) {
    setImmediate(callback, (options as { fail?: Error }).fail ?? null, 'rendered')
  })

  let left: () => void
  const timedOut = new Promise<void>((resolve) => {
    left = resolve
  })
  app.get('/', function (_req, res, next) {
    res.on('finish', () => left())
    next(Object.assign(new Error('timed out'), { status: 503 }))
    timedOut.then(() => answer(res))
  })

  const original = console.error
  const logged: string[] = []
  try {
    const both = new Promise<void>((resolve) => {
      console.error = function (line: string) {
        logged.push(String(line).split('\n')[0] as string)
        if (logged.length === 2) resolve()
      }
    })
    await request(app)
      .get('/')
      .expect(503, /timed out/)
    await both
  } finally {
    console.error = original
  }
  return logged
}

describe('an answer after the request has left the app', function () {
  // For res.sendFile a finished response is an aborted request, whose error
  // it drops, unless the file's stat answers within two turns of the event
  // loop. Here it always does: which of the two is first isn't what these test
  const { stat } = fs
  before(function () {
    fs.stat = function (file: string, callback: (err: unknown, stats?: unknown) => void) {
      let stats: unknown
      try {
        stats = fs.statSync(file)
      } catch (err) {
        process.nextTick(callback, err)
        return
      }
      process.nextTick(callback, null, stats)
    } as typeof fs.stat
  })
  after(function () {
    fs.stat = stat
  })

  const answers: Record<string, [(res: import('..').Response) => void, RegExp]> = {
    'res.sendFile': [(res) => res.sendFile(FILE), /headers after they are sent/],
    'res.sendFile of a missing file': [(res) => res.sendFile(`${FILE}.nope`), /headers after they are sent|ENOENT/],
    'res.download': [(res) => res.download(FILE), /headers after they are sent/],
    'res.render': [(res) => res.render('user.tmpl'), /headers after they are sent/],
    'res.render when the engine fails': [
      (res) => res.render('user.tmpl', { fail: new Error('engine failed') }),
      /engine failed/
    ],
    'res.render of a missing view': [(res) => res.render('nope.tmpl'), /Failed to lookup view/]
  }

  for (const [name, [answer, expected]] of Object.entries(answers)) {
    it(`logs the error of ${name}`, async function () {
      const [first, second] = await lateAnswer(answer)
      assert.match(first as string, /timed out/)
      assert.match(second as string, expected)
    })
  }

  it("calls the caller's next when the app runs in another server", async function () {
    const app = express()
    let late: () => void
    app.set('env', 'test')
    app.get('/', function (_req, res, next) {
      next(new Error('first'))
      late = () => res.sendFile(`${FILE}.nope`)
    })
    const errors: string[] = []
    await new Promise<void>((resolve, reject) => {
      // a server that isn't an Express app, so nothing set req.next
      const server = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) =>
        app(req as import('..').Request, res as import('..').Response, function (err?: unknown) {
          errors.push((err as Error).message)
          if (errors.length === 2) return resolve()
          res.end('answered')
          late()
        })
      request(server).get('/').expect(200, 'answered').catch(reject)
    })
    assert.strictEqual(errors[0], 'first')
    assert.match(errors[1] as string, /headers after they are sent|ENOENT/)
  })

  it("leaves the outer app's next alone after a mounted app", async function () {
    const app = express()
    app.use(express())
    app.use(function (req, res, next) {
      res.json(req.next === next)
    })
    await request(app).get('/').expect(200, 'true')
  })
})
