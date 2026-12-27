'use strict'

const { initTRPC, TRPCError } = require('@trpc/server')
const { createExpressMiddleware } = require('@trpc/server/adapters/express')
const express = require('express')
const { z } = require('zod')
const requests = require('./request.cjs')

const t = initTRPC.context().create()
const router = t.router({
  hello: t.procedure.input(z.string()).query(({ ctx, input }) => 'hello ' + input + ' from ' + ctx.path),
  add: t.procedure.input(z.object({ a: z.number() })).mutation(({ input }) => input.a + 1),
  refused: t.procedure.query(() => {
    throw new TRPCError({ code: 'UNAUTHORIZED' })
  })
})

function createContext({ req, res }) {
  res.setHeader('X-Context', '1')
  return { path: req.baseUrl + req.path }
}

module.exports = async function run() {
  const app = express()
  app.use('/trpc', createExpressMiddleware({ router, createContext }))
  app.use('/parsed', express.json(), createExpressMiddleware({ router, createContext }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const input = (value) => 'input=' + encodeURIComponent(JSON.stringify(value))
  return requests(server.address().port, [
    'GET /trpc/hello?' + input('you'),
    'GET /trpc/hello,hello?batch=1&' + input({ 0: 'you', 1: 'me' }),
    'GET /trpc/hello?' + input(1),
    'GET /trpc/refused',
    'GET /trpc/none',
    ['POST /trpc/add', { a: 1 }],
    ['POST /parsed/add', { a: 1 }],
    ['POST /trpc/add', '{'],
    ['POST /parsed/add', '{']
  ])
}
