// An app that adds a field to Request through express-serve-static-core, as many
// written for @types/express do. With the `paths` entry of docs/fork/install.md it
// is added to the Request of the types here.

import express, { type Request } from '@abedmurrar/express'

declare module 'express-serve-static-core' {
  interface Request {
    tenant?: string
  }
}

const app = express()
app.get('/', (req, res) => {
  const tenant: string | undefined = req.tenant
  res.json(tenant)
})

export const tenantOf = (req: Request): string | undefined => req.tenant
