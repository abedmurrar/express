'use strict'

const { ApolloServer } = require('@apollo/server')
const { expressMiddleware } = require('@as-integrations/express5')
const express = require('express')
const requests = require('./request.cjs')

const typeDefs = 'type Query { hello(name: String): String, ip: String, thrown: String }'
const resolvers = {
  Query: {
    hello: (_parent, { name }) => 'hello ' + name,
    ip: (_parent, _args, context) => context.ip,
    thrown() {
      throw new Error('thrown')
    }
  }
}

module.exports = async function run() {
  const apollo = new ApolloServer({ typeDefs, resolvers })
  await apollo.start()
  const app = express()
  const context = async ({ req }) => ({ ip: req.ip })
  app.use('/graphql', express.json(), expressMiddleware(apollo, { context }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const lines = await requests(server.address().port, [
    ['POST /graphql', { query: 'query ($name: String) { hello(name: $name) ip }', variables: { name: 'you' } }],
    ['POST /graphql', { query: '{ thrown }' }],
    ['POST /graphql', { query: '{ none }' }],
    ['POST /graphql', '{'],
    'POST /graphql',
    'GET /graphql?query=%7Bip%7D',
    ['GET /graphql?query=%7Bip%7D', undefined, { 'apollo-require-preflight': '1' }],
    'PUT /graphql'
  ])
  await apollo.stop()
  return lines
}
