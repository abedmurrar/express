// a GET with a file attached, answered 405 before the body is read, as express-openapi-validator's test does it
const path = require('node:path'); const R = process.argv[2]; const [, , , name, file, count] = process.argv
const express = require(name); const request = require(path.join(R, 'node_modules/supertest'))
const app = express(); app.use(express.json()); app.use(express.urlencoded({ extended: false }))
app.use(async (req, res, next) => { const e = new Error('GET method not allowed'); e.status = 405; next(e) })
app.use((err, req, res, next) => { res.status(err.status ?? 500).json({ message: err.message, errors: err.errors }) })
const server = app.listen(0, '127.0.0.1', async () => {
  const seen = {}
  for (let i = 0; i < Number(count); i++) {
    let k; try { const r = await request(server).get('/v1/sample_2').set('Content-Type', 'multipart/form-data').set('Accept', 'application/json').attach('file', file).field('metadata', 'some-metadata'); k = String(r.status) } catch (e) { k = e.code ?? e.message }
    seen[k] = (seen[k] ?? 0) + 1
  }
  console.log(JSON.stringify(seen)); server.close(); server.closeAllConnections()
})
