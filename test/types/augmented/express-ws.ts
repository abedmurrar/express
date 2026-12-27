// A package that adds an overload to express.Router(), the way
// @types/express-ws does, so that the routers have its `ws()`.

import express, { Router } from '@abedmurrar/express'

interface WithWebsocketMethod {
  ws(route: string, handler: (socket: { send(data: string): void }, req: express.Request) => void): this
}

declare module '@abedmurrar/express' {
  function Router(options?: RouterOptions): express.Router & WithWebsocketMethod
}

const router = express.Router()
router.ws('/echo', (socket, req) => socket.send(req.originalUrl))
router.get('/:id', (req, res) => res.send(req.params.id))

const strict = Router({ strict: true })
strict.ws('/echo', (socket) => socket.send('strict'))

express().use(router, strict)
