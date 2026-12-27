'use strict'

const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { requireBearerAuth } = require('@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js')
const { createMcpExpressApp } = require('@modelcontextprotocol/sdk/server/express.js')
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js')
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js')
const { z } = require('zod')
const requests = require('./request.cjs')

const verifier = {
  async verifyAccessToken(token) {
    return { token, clientId: 'client', scopes: ['read'], expiresAt: Date.now() / 1000 + 60 }
  }
}

function addTool(server) {
  const inputSchema = { a: z.number(), b: z.number() }
  server.registerTool('add', { description: 'Adds two numbers', inputSchema }, async ({ a, b }) => ({
    content: [{ type: 'text', text: String(a + b) }]
  }))
}

module.exports = async function run() {
  const app = createMcpExpressApp()
  app.post('/mcp', async (req, res) => {
    const server = new McpServer({ name: 'test', version: '1.0.0' })
    addTool(server)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => transport.close())
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  })
  app.get('/scoped', requireBearerAuth({ verifier, requiredScopes: ['write'] }), (_req, res) => res.send('never'))
  app.get('/private', requireBearerAuth({ verifier }), (req, res) => res.json(req.auth.scopes))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address()

  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:' + port + '/mcp')))
  const { tools } = await client.listTools()
  const result = await client.callTool({ name: 'add', arguments: { a: 2, b: 3 } })
  await client.close()

  const authorization = 'Bearer token'
  return [JSON.stringify(tools), JSON.stringify(result)].concat(
    await requests(port, [
      'GET /mcp',
      ['POST /mcp', { not: 'JSON-RPC' }],
      ['POST /mcp', '{'],
      ['POST /mcp', {}, { host: 'elsewhere.test' }],
      'GET /private',
      ['GET /private', undefined, { authorization }],
      ['GET /scoped', undefined, { authorization }]
    ])
  )
}
