// One server per framework and scenario, used by run.ts. Every framework
// gets the same work for a scenario, and run.ts checks each response before
// measuring, so the numbers compare like with like.
//
// Node 24 runs this file directly (type stripping), so there is no build
// step. `npm run typecheck` checks it with strict TypeScript.

import http from 'node:http'
import { Buffer } from 'node:buffer'
import { createRequire } from 'node:module'
import type { Express, NextFunction, Request, Response } from 'express'
import expressOriginal from 'express-original'
import Fastify from 'fastify'
import Koa from 'koa'
import Router from '@koa/router'
import { bodyParser } from '@koa/bodyparser'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import polkaFactory from 'polka'
import helmet from 'helmet'
import cors from 'cors'
import fastifyHelmet from '@fastify/helmet'
import fastifyCors from '@fastify/cors'
import fastifyStatic from '@fastify/static'
import fastifyView from '@fastify/view'
import fastifyCookie from '@fastify/cookie'
import ejs from 'ejs'
import { mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'
import querystring from 'node:querystring'

declare module 'fastify' {
  interface FastifyRequest {
    hits: number
  }
}

const ROUTES = Number(process.env.ROUTES ?? 100)
export type Scenario =
  | 'hello'
  | 'json'
  | 'params'
  | 'mw10'
  | 'routes100'
  | 'post-json'
  | 'not-found'
  | 'query'
  | 'wait'
  | 'api'
  | 'api-mounted'
  | 'shop'
  | 'app'
  | 'app-post'
  | 'static'
  | 'static-100k'
  | 'static-304'
  | 'miss'
  | 'sendfile'
  | 'sendfile-root'
  | 'json-304'
  | 'post-count'
  | 'post-form'
  | 'share-last'
  | 'share-first'
  | 'share-3'
  | 'share-guard'
  | 'share-guard-1'
  | 'share-guard-2'
  | 'share-guard-3'
  | 'share-guard-5'
  | 'share-apps'
  | 'share-apps-3'
  | 'share-vhost'
  | 'share-inner'
  | 'leave-mw'
  | 'leave-four'
  | 'leave-404'
  | 'share-mw'
  | 'share-opt'
  | 'share-app'
  | 'k-error'
  | 'k-async-error'
  | 'k-404'
  | 'k-redirect'
  | 'k-status'
  | 'k-query'
  | 'k-buffer'
  | 'k-stream'
  | 'k-proxy'
  | 'k-204'
  | 'render'
  | 'render-bare'
  | 'n-raw'
  | 'n-text'
  | 'n-wild'
  | 'n-nested'
  | 'n-subapp'
  | 'n-cookie'
  | 'n-async'
  | 'n-headers'
  | 'n-form'
  | 'n-401'
  | 'n-fail'
  | 'n-fail-24'
  | 'n-head'
  | 'n-preflight'
  | 'n-spa'
  | 'mix'
  | 'mix-get'
  | 'mix-long'
  | 'mix-uuids'
  | 'mix-post'
  | 'post-10k'
  | 'list-1'
  | 'list-4'
  | 'list-long'
  | 'lang-2'
  | 'lang-10'
  | 'ext-list-1'
  | 'ext-list-4'
  | 'ext-filter-1'
  | 'ext-filter-2'
  | 'ext-filter-4'
  | 'step-param'
  | 'step-mount'
  | 'step-parser'
  | 'step-routes'

export const SCENARIOS: readonly Scenario[] = [
  'hello',
  'json',
  'params',
  'mw10',
  'routes100',
  'post-json',
  'not-found',
  'query',
  'wait',
  'api',
  'api-mounted',
  'shop',
  'app',
  'app-post',
  'static',
  'static-100k',
  'static-304',
  'miss',
  'sendfile',
  'sendfile-root',
  'json-304',
  'post-count',
  'post-form',
  'share-last',
  'share-first',
  'share-3',
  'share-guard',
  'share-guard-1',
  'share-guard-2',
  'share-guard-3',
  'share-guard-5',
  'share-apps',
  'share-apps-3',
  'share-vhost',
  'share-inner',
  'leave-mw',
  'leave-four',
  'leave-404',
  'share-mw',
  'share-opt',
  'share-app',
  'k-error',
  'k-async-error',
  'k-404',
  'k-redirect',
  'k-status',
  'k-query',
  'k-buffer',
  'k-stream',
  'k-proxy',
  'k-204',
  'render',
  'render-bare',
  'n-raw',
  'n-text',
  'n-wild',
  'n-nested',
  'n-subapp',
  'n-cookie',
  'n-async',
  'n-headers',
  'n-form',
  'n-401',
  'n-fail',
  'n-fail-24',
  'n-head',
  'n-preflight',
  'n-spa',
  'mix',
  'mix-get',
  'mix-long',
  'mix-uuids',
  'mix-post',
  'post-10k',
  'list-1',
  'list-4',
  'list-long',
  'lang-2',
  'lang-10',
  'ext-list-1',
  'ext-list-4',
  'ext-filter-1',
  'ext-filter-2',
  'ext-filter-4',
  'step-param',
  'step-mount',
  'step-parser',
  'step-routes'
]

const LIST = '?page=2&limit=20&status=open&sort=-created'
const LANGUAGES = ['en', 'ar', 'fr', 'de', 'es', 'it', 'pt-BR', 'ja', 'zh-CN', 'tr']
const BROWSER_LANGUAGES = { 'Accept-Language': 'de-CH,de;q=0.9,en-US;q=0.8,en;q=0.7,fr;q=0.6' }
const FILTER = '?filter[status]=open&filter[owner]=7&page[size]=20&page[number]=2'
const FILTERED = { status: 'open', owner: '7', size: '20', number: '2' }
const LISTED = { page: '2', limit: '20', status: 'open', sort: '-created' }

export interface Check {
  path: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'HEAD' | 'OPTIONS'
  body?: string
  headers?: Record<string, string>
  status: number
  // exact text, or a JSON value compared after parsing
  text?: string
  json?: unknown
  // sent in turn, in place of the one above
  requests?: {
    path: string
    method: Check['method']
    body?: string
    headers?: Record<string, string>
    status: number
  }[]
}

// ITEMS=n: a list of n users of about 100 bytes each, to answer with and to post
const ITEMS = Number(process.env.ITEMS ?? 0)
const users = Array.from({ length: ITEMS }, (_, i) => ({
  id: i,
  name: `${process.env.ACCENT ? 'Zoé' : 'Zoe'} Martin ${i}`,
  email: `user${i}@example.com`,
  active: i % 2 === 0,
  score: i * 1.5,
  tags: ['a', 'b']
}))
export const PAYLOAD: object = ITEMS
  ? { users }
  : { hello: 'world', n: 42, list: [1, 2, 3], nested: { a: true, b: 'x' } }
// SCHEMA=1: Fastify gets a schema for the JSON answer
const string = { type: 'string' }
const integer = { type: 'integer' }
const boolean = { type: 'boolean' }
const PAYLOAD_SCHEMA = ITEMS
  ? {
      type: 'object',
      properties: {
        users: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: integer,
              name: string,
              email: string,
              active: boolean,
              score: { type: 'number' },
              tags: { type: 'array', items: string }
            }
          }
        }
      }
    }
  : {
      type: 'object',
      properties: {
        hello: string,
        n: integer,
        list: { type: 'array', items: integer },
        nested: { type: 'object', properties: { a: boolean, b: string } }
      }
    }
// WAIT=ms: the JSON handlers wait first, as for a database, with one timer for all requests
const WAIT = Number(process.env.WAIT ?? 0)
const held: { due: number; go: () => void }[] = []
if (WAIT)
  setInterval(() => {
    const now = performance.now()
    const count = held.findIndex(({ due }) => due > now)
    for (const { go } of held.splice(0, count === -1 ? held.length : count)) go()
  }, 1)
const later = () => new Promise<void>((go) => void held.push({ due: performance.now() + WAIT, go }))
const POST_BODY = JSON.stringify(ITEMS ? PAYLOAD : { user: 'tobi', tags: ['a', 'b'], n: 7 })
// A flat query string. Express reads it with the extended ("qs") parser; the
// other frameworks with their own, which give the same object for it.
const QUERY = 'q=express+router&page=2&sort=desc&limit=20&tag=a&tag=b'
const QUERY_RESULT = { q: 'express router', page: '2', sort: 'desc', limit: '20', tag: ['a', 'b'] }

const JSON_TYPE = { 'content-type': 'application/json' }
const MIX: Check['requests'] = [
  { method: 'GET', path: '/api/users/7', status: 200 },
  { method: 'GET', path: '/api/users', status: 200 },
  { method: 'POST', path: '/api/users', body: POST_BODY, headers: JSON_TYPE, status: 201 },
  { method: 'PUT', path: '/api/users/7', body: POST_BODY, headers: JSON_TYPE, status: 200 },
  { method: 'DELETE', path: '/api/users/7', status: 204 },
  { method: 'GET', path: '/api/orders/7?full=1&lang=en', status: 200 },
  { method: 'GET', path: '/admin/stats', status: 401 },
  { method: 'GET', path: '/admin/stats', headers: { authorization: 'Bearer abcdef' }, status: 200 },
  { method: 'GET', path: '/health', status: 200 },
  { method: 'GET', path: '/old', status: 302 },
  { method: 'GET', path: '/nope', status: 404 },
  { method: 'GET', path: '/broken', status: 500 }
]
const BROKEN = new Error('broken')

const INDEX = '<!doctype html><title>App</title><div id="root"></div><script src="/large.js"></script>'

export const CHECKS: Record<Scenario, Check> = {
  hello: { path: '/', method: 'GET', status: 200, text: 'Hello World!' },
  json: { path: '/', method: 'GET', status: 200, json: PAYLOAD },
  params: { path: '/user/abc', method: 'GET', status: 200, text: 'abc' },
  mw10: { path: '/', method: 'GET', status: 200, text: 'Hello World!' },
  routes100: { path: `/r${ROUTES - 1}/abc`, method: 'GET', status: 200, text: 'abc' },
  'post-json': { path: '/echo', method: 'POST', body: POST_BODY, status: 200, json: JSON.parse(POST_BODY) },
  'not-found': { path: '/nope', method: 'GET', status: 404 },
  query: { path: `/search?${QUERY}`, method: 'GET', status: 200, json: QUERY_RESULT },
  wait: { path: '/', method: 'GET', status: 200, text: 'Hello World!' },
  api: { path: '/repos/octo/hello/statuses/42', method: 'GET', status: 200, text: '42' },
  'api-mounted': { path: '/users/7/friends/42', method: 'GET', status: 200, text: '42' },
  shop: { path: '/api/reviews/7', method: 'GET', status: 200, text: '7' },
  static: { path: '/small.txt', method: 'GET', status: 200, text: 'Hello World!' },
  'static-100k': { path: '/large.js', method: 'GET', status: 200 },
  'static-304': { path: '/large.js', method: 'GET', headers: { 'if-none-match': '*' }, status: 304 },
  miss: { path: '/api/users/42', method: 'GET', status: 200, text: JSON.stringify(PAYLOAD) },
  sendfile: { path: '/file', method: 'GET', status: 200, text: 'Hello World!' },
  'sendfile-root': { path: '/file', method: 'GET', status: 200, text: 'Hello World!' },
  'json-304': { path: '/', method: 'GET', headers: { 'if-none-match': '*' }, status: 304 },
  'post-count': { path: '/count', method: 'POST', body: POST_BODY, status: 200, text: `{"n":${ITEMS}}` },
  'post-form': {
    path: '/form',
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'name=Tobi+Ferret&email=tobi%40example.com&message=hello+there&subscribe=on&city=Paris&zip=75001',
    status: 200,
    text: '{"n":6}'
  },
  'share-last': { path: '/api/r9/7', method: 'GET', status: 200, json: { id: '7', of: 'r9' } },
  'share-first': { path: '/api/r0/7', method: 'GET', status: 200, json: { id: '7', of: 'r0' } },
  'share-3': { path: '/api/r2/7', method: 'GET', status: 200, json: { id: '7', of: 'r2' } },
  'share-app': {
    path: '/api/orders/123456',
    method: 'GET',
    status: 200,
    json: { id: '123456', of: 'orders' }
  },
  'share-opt': { path: '/api/r9/7', method: 'GET', status: 200, json: { id: '7', of: 'r9' } },
  'share-mw': {
    path: '/api/resource9/123456',
    method: 'GET',
    status: 200,
    json: { id: '123456', of: 'resource9' }
  },
  'share-guard': { path: '/api/r9/7', method: 'GET', status: 200, json: { id: '7', of: 'r9' } },
  'share-guard-1': { path: '/api/r0/7', method: 'GET', status: 200, json: { id: '7', of: 'r0' } },
  'share-guard-2': { path: '/api/r1/7', method: 'GET', status: 200, json: { id: '7', of: 'r1' } },
  'share-guard-3': { path: '/api/r2/7', method: 'GET', status: 200, json: { id: '7', of: 'r2' } },
  'share-guard-5': { path: '/api/r4/7', method: 'GET', status: 200, json: { id: '7', of: 'r4' } },
  'share-apps': { path: '/api/r9/7', method: 'GET', status: 200, json: { id: '7', of: 'r9' } },
  'share-apps-3': { path: '/api/r2/7', method: 'GET', status: 200, json: { id: '7', of: 'r2' } },
  'share-vhost': { path: '/things/7', method: 'GET', status: 200, json: { id: '7', of: 'site' } },
  'share-inner': { path: '/api/things/7', method: 'GET', status: 200, json: { id: '7', of: 'site' } },
  'leave-mw': { path: '/api/things/7', method: 'GET', status: 200, json: { id: '7' } },
  'leave-four': { path: '/api/r3/7', method: 'GET', status: 200, json: { id: '7', of: 'r3' } },
  'leave-404': { path: '/nope', method: 'GET', status: 404 },
  'k-error': { path: '/', method: 'GET', status: 500, json: { error: 'broken' } },
  'k-async-error': { path: '/', method: 'GET', status: 500, json: { error: 'broken' } },
  'k-404': { path: '/nope', method: 'GET', status: 404, json: { error: 'not found' } },
  'k-redirect': { path: '/', method: 'GET', status: 302 },
  'k-status': { path: '/', method: 'GET', status: 200, text: 'OK' },
  'k-query': { path: `/search?${QUERY}`, method: 'GET', status: 200, json: QUERY_RESULT },
  'k-buffer': { path: '/', method: 'GET', status: 200 },
  'k-stream': { path: '/', method: 'GET', status: 200, text: 'one two three' },
  'k-proxy': {
    path: '/',
    method: 'GET',
    headers: {
      'x-forwarded-for': '203.0.113.7',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'example.com'
    },
    status: 200,
    json: { ip: '203.0.113.7', protocol: 'https', host: 'example.com' }
  },
  'k-204': { path: '/users/7', method: 'DELETE', status: 204 },
  render: { path: '/', method: 'GET', status: 200 },
  'render-bare': { path: '/', method: 'GET', status: 200, text: '<p>Users</p>' },
  'n-raw': {
    path: '/hook',
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'x-signature': 'sha256=abc' },
    body: POST_BODY,
    status: 200,
    json: { n: Buffer.byteLength(POST_BODY) }
  },
  'n-text': {
    path: '/note',
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: 'hello there, this is a note',
    status: 200,
    json: { n: 27 }
  },
  'n-wild': { path: '/files/docs/2026/report.pdf', method: 'GET', status: 200, text: 'docs/2026/report.pdf' },
  'n-nested': { path: '/users/7/posts/9', method: 'GET', status: 200, json: { user: '7', post: '9' } },
  'n-subapp': { path: '/admin/users/7', method: 'GET', status: 200, json: PAYLOAD },
  'n-cookie': { path: '/login', method: 'GET', status: 200, json: { ok: true } },
  'n-async': {
    path: '/orders/7',
    method: 'GET',
    headers: { authorization: 'Bearer abcdef' },
    status: 200,
    json: { id: '7', user: 'tobi', role: 'admin' }
  },
  'n-headers': { path: '/', method: 'GET', status: 200, json: PAYLOAD },
  // a form in an app that takes JSON too: express.json() looks at it first
  'n-form': {
    path: '/form',
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'name=Tobi+Ferret&email=tobi%40example.com&message=hello+there&subscribe=on&city=Paris&zip=75001',
    status: 200,
    json: { n: 6 }
  },
  // no token: the login check answers, and the route isn't reached
  'n-401': { path: '/api/users/7', method: 'GET', status: 401, json: { error: 'unauthorized' } },
  // a login check that passes an error on, before 6 or 24 routers, and an error handler
  'n-fail': { path: '/api/reviews/7', method: 'GET', status: 401, json: { error: 'unauthorized' } },
  'n-fail-24': { path: '/api/reviews/7', method: 'GET', status: 401, json: { error: 'unauthorized' } },
  // a health check or a crawler
  'n-head': { path: '/', method: 'HEAD', status: 200 },
  // what a browser asks before a request to another origin
  'n-preflight': {
    path: '/api/users/7',
    method: 'OPTIONS',
    headers: {
      origin: 'https://app.example.com',
      'access-control-request-method': 'PUT',
      'access-control-request-headers': 'content-type'
    },
    status: 204
  },
  // a page of a single-page app: no such file, so index.html
  'n-spa': { path: '/settings/profile', method: 'GET', status: 200, text: INDEX },
  // an API with all kinds of requests at once, and the same app with one kind: V8's
  // optimized code for one kind of request is faster than for many
  mix: { path: '/api/users/7', method: 'GET', status: 200, json: PAYLOAD, requests: MIX },
  'mix-get': { path: '/api/users/7', method: 'GET', status: 200, json: PAYLOAD },
  // three UUIDs in the path
  'mix-uuids': {
    path: '/api/shops/3f2b8c1e-9d47-4a6b-8f10-2c5e7d9a1b34/orders/3f2b8c1e-9d47-4a6b-8f10-2c5e7d9a1b34/items/3f2b8c1e-9d47-4a6b-8f10-2c5e7d9a1b34',
    method: 'GET',
    status: 200,
    json: PAYLOAD
  },
  // a list with filters, as an issue tracker's: 199 characters
  'mix-long': {
    path: '/api/users/7?status=open&assignee=me&sort=created&direction=desc&since=2026-12-01T00%3A00%3A00Z&labels=bug%2Curgent&page=3&per_page=50&q=payment+failed+for+card&fields=id%2Ctitle%2Cstate%2Cuser&full=1',
    method: 'GET',
    status: 200,
    json: PAYLOAD
  },
  // `json`, and then the parts of `mix-get` one after another
  'step-param': { path: '/api/users/7', method: 'GET', status: 200, json: PAYLOAD },
  'step-mount': { path: '/api/users/7', method: 'GET', status: 200, json: PAYLOAD },
  'step-parser': { path: '/api/users/7', method: 'GET', status: 200, json: PAYLOAD },
  'step-routes': { path: '/api/users/7', method: 'GET', status: 200, json: PAYLOAD },
  // a list whose handler reads req.query once, and once per parameter
  'list-1': { path: '/orders' + LIST, method: 'GET', status: 200, json: LISTED },
  'list-4': { path: '/orders' + LIST, method: 'GET', status: 200, json: LISTED },
  // the language of the answer, from a browser's five, for an app with two and with ten
  'lang-2': { path: '/', method: 'GET', headers: BROWSER_LANGUAGES, status: 200, json: { language: 'de' } },
  'lang-10': { path: '/', method: 'GET', headers: BROWSER_LANGUAGES, status: 200, json: { language: 'de' } },
  // the same with the "extended" query parser, and nested parameters
  'ext-list-1': { path: '/orders' + LIST, method: 'GET', status: 200, json: LISTED },
  'ext-list-4': { path: '/orders' + LIST, method: 'GET', status: 200, json: LISTED },
  'ext-filter-1': { path: '/orders' + FILTER, method: 'GET', status: 200, json: FILTERED },
  'ext-filter-2': { path: '/orders' + FILTER, method: 'GET', status: 200, json: FILTERED },
  'ext-filter-4': { path: '/orders' + FILTER, method: 'GET', status: 200, json: FILTERED },
  'list-long': {
    path:
      '/orders' +
      LIST +
      '&since=2026-12-01T00%3A00%3A00Z&labels=bug%2Curgent&per_page=50&q=payment+failed+for+card&fields=id%2Ctitle%2Cstate%2Cuser&full=1',
    method: 'GET',
    status: 200,
    json: LISTED
  },
  // a JSON array of sixty items, 10 KB, and a short answer
  'post-10k': {
    path: '/count',
    method: 'POST',
    body: JSON.stringify(
      Array.from({ length: 60 }, (_, n) => ({
        id: '3f2b8c1e-9d47-4a6b-8f10-2c5e7d9a1b34',
        name: 'A product with a name',
        price: 19.99,
        tags: ['new', 'sale'],
        stock: { berlin: 4, paris: 0 },
        active: true,
        n
      }))
    ),
    status: 200,
    json: { count: 60 }
  },
  'mix-post': { path: '/api/users', method: 'POST', body: POST_BODY, status: 201, json: JSON.parse(POST_BODY) },
  app: {
    path: '/api/users/7',
    method: 'GET',
    // what cookie-parser and compression look at
    ...(process.env.APP?.startsWith('only-') && {
      headers: { cookie: 'theme=dark; lang=en; visitor=8c1f0f4e2b', 'accept-encoding': 'gzip, deflate, br' }
    }),
    status: 200,
    json: PAYLOAD
  },
  'app-post': { path: '/api/users', method: 'POST', body: POST_BODY, status: 200, json: JSON.parse(POST_BODY) }
}

// an API with its owner in the path: 100 routes that start the same
const THINGS =
  'branches commits issues pulls labels milestones releases tags deployments environments hooks keys pages actions checks statuses forks stargazers subscribers contributors'.split(
    ' '
  )
const API: Array<['get' | 'post' | 'patch' | 'delete', string]> = THINGS.flatMap((t) => [
  ['get', `/repos/:owner/:repo/${t}`],
  ['post', `/repos/:owner/:repo/${t}`],
  ['get', `/repos/:owner/:repo/${t}/:id`],
  ['patch', `/repos/:owner/:repo/${t}/:id`],
  ['delete', `/repos/:owner/:repo/${t}/:id`]
])
// a router for one resource, mounted at its path
const USERS: Array<['get' | 'post' | 'patch' | 'delete', string]> = [
  ['get', '/'],
  ['post', '/'],
  ['get', '/:user'],
  ['patch', '/:user'],
  ['delete', '/:user'],
  ['get', '/:user/posts'],
  ['post', '/:user/posts'],
  ['get', '/:user/posts/:id'],
  ['patch', '/:user/posts/:id'],
  ['delete', '/:user/posts/:id'],
  ['get', '/:user/friends'],
  ['post', '/:user/friends'],
  ['get', '/:user/friends/:id'],
  ['delete', '/:user/friends/:id'],
  ['get', '/:user/settings'],
  ['patch', '/:user/settings']
]

const PUBLIC = path.join(os.tmpdir(), 'bench-public')
mkdirSync(PUBLIC, { recursive: true })
function files() {
  writeFileSync(path.join(PUBLIC, 'small.txt'), 'Hello World!')
  writeFileSync(path.join(PUBLIC, 'index.html'), INDEX)
  writeFileSync(path.join(PUBLIC, 'large.js'), 'const answer = 42 // the answer\n'.repeat(3200))
}

const CHUNK = Buffer.alloc(1024, 'x')

type ExpressModule = typeof expressOriginal
type Start = (scenario: Scenario, port: number, dir?: string) => Promise<void>

const MIDDLEWARE = Number(process.env.MW_COUNT ?? 10)
const KIND = process.env.MW_KIND ?? 'locals'
const require = createRequire(import.meta.url)

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve()))
}

/** Resources of a small shop: six routers with five routes each. */
const VIEWS = path.join(import.meta.dirname, 'views')
const PEOPLE = Array.from({ length: 20 }, (_, i) => ({ id: i, name: `User <${i}>`, email: `user${i}@example.com` }))
const RESOURCES = ['users', 'products', 'carts', 'reviews', 'tags', 'orders']
const UNAUTHORIZED = Object.assign(new Error('unauthorized'), { status: 401 })
const SHOP = ['auth', 'users', 'products', 'orders', 'carts', 'reviews']

function wantsHello(scenario: Scenario): boolean {
  return scenario === 'hello' || scenario === 'mw10'
}

// Express and Express-compatible trees: the original from npm, or this
// repository (at the base ref or the branch head) loaded from `dir`.
const findUser = async (header: string) => (header === 'Bearer abcdef' ? 'tobi' : undefined)
const findRole = async (user: string) => (user === 'tobi' ? 'admin' : 'guest')
const findOrder = async (id: string) => id
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 1))
// an app whose req and res do (SLOT=shared) or don't (SLOT=own) share a place in V8 12's
// cache of 64 dictionary classes: 1 app in 64 does. Needs --allow-natives-syntax
function appWithSlot(createApp: ExpressModule, dir: string): Express {
  const same = new Function('a', 'b', 'return %HaveSameMap(a, b)') as (a: object, b: object) => boolean
  const { changePrototype } = require(`${dir}/lib/server-classes.js`) as { changePrototype(o: object, p: object): void }
  for (let n = 1; ; n++) {
    const app = createApp()
    let last: http.IncomingMessage | undefined
    let kept = 0
    for (let i = 0; i < 12; i++) {
      const req = new http.IncomingMessage(null as never)
      const res = new http.ServerResponse(req)
      changePrototype(req, app.request)
      changePrototype(res, app.response)
      if (last && i > 7 && same(last, req)) kept++
      last = req
    }
    if (n > 20 && kept === (process.env.SLOT === 'own' ? 4 : 0)) {
      console.error(`slot ${process.env.SLOT} after ${n} apps`)
      return app
    }
  }
}
const express: Start = async (scenario, port, dir) => {
  const createApp: ExpressModule = dir === undefined ? expressOriginal : (require(dir) as ExpressModule)
  const app: Express = process.env.SLOT ? appWithSlot(createApp, dir as string) : createApp()
  if (process.env.LEAN_HEADERS) app.disable('etag').disable('x-powered-by')
  if (process.env.QUIET_HEADERS) app.disable('x-powered-by')
  if (process.env.END === 'direct')
    app.use((req: Request, res: Response, next: NextFunction) => {
      const old = res.end
      res.end = function (this: Response, ...args: unknown[]) {
        res.locals.path = req.url
        return Reflect.apply(old, this, args)
      } as typeof res.end
      next()
    })
  if (process.env.END === 'named')
    app.use((req: Request, res: Response, next: NextFunction) => {
      const old = res.end
      const end = function (this: Response, ...args: unknown[]) {
        res.locals.path = req.url
        return Reflect.apply(old, this, args)
      }
      res.end = end as typeof res.end
      next()
    })
  if (scenario === 'mw10' && KIND === 'empty') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req: Request, res: Response, next: NextFunction) => {
        next()
      })
    }
  } else if (scenario === 'mw10' && KIND === 'req') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req: Request & { hits?: number }, res: Response, next: NextFunction) => {
        req.hits = (req.hits ?? 0) + 1
        next()
      })
    }
  } else if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req: Request, res: Response, next: NextFunction) => {
        res.locals.hits = ((res.locals.hits as number | undefined) ?? 0) + 1
        next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++)
      app.get(`/r${i}/:id`, (req: Request<{ id: string }>, res: Response) => {
        res.send(req.params.id)
      })
  }
  if (scenario === 'api')
    for (const [method, path] of API) app[method](path, (req, res) => void res.send(req.params.id))
  if (scenario === 'shop') {
    for (const name of SHOP) {
      const router = createApp.Router()
      const send = (req: Request, res: Response) => void res.send(req.params.id ?? 'all')
      router.get('/', send).post('/', send).get('/:id', send).put('/:id', send).delete('/:id', send)
      app.use(`/api/${name}`, router)
    }
  }
  if (scenario === 'api-mounted') {
    const users = createApp.Router()
    for (const [method, path] of USERS) users[method](path, (req, res) => void res.send(req.params.id))
    app.use('/users', users)
  }
  if (scenario === 'sendfile') {
    files()
    app.get('/file', (req, res) => res.sendFile(path.join(PUBLIC, 'small.txt')))
  }
  if (scenario === 'sendfile-root') {
    files()
    app.get('/file', (req, res) => res.sendFile('small.txt', { root: PUBLIC, maxAge: '1d' }))
  }
  if (scenario.startsWith('static')) {
    files()
    app.use(createApp.static(PUBLIC))
  }
  // an API next to a folder of files, which is asked first unless FILES says otherwise
  if (scenario === 'miss') {
    files()
    if (process.env.FILES !== 'last' && process.env.FILES !== 'none') app.use(createApp.static(PUBLIC))
    app.get('/api/users/:id', (req, res) => void res.json(PAYLOAD))
    if (process.env.FILES === 'last') app.use(createApp.static(PUBLIC))
  }
  // what a real app looks like: helmet, cors, a JSON parser and a router
  if (scenario === 'app' || scenario === 'app-post') {
    const { APP = '' } = process.env
    const only = APP.startsWith('only-') ? APP.slice(5) : ''
    if (only ? only === 'helmet' : APP !== 'cors') app.use(helmet())
    if (!only || only === 'cors') app.use(cors())
    if (APP === 'usual' || only) {
      // the packages most apps add, from the checkout that MW_FROM names
      const from = createRequire(process.env.MW_FROM as string)
      if (!only || only === 'morgan') app.use(from('morgan')('combined', { stream: { write() {} } }))
      if (!only || only === 'compression') app.use(from(`compression${process.env.SUFFIX ?? ''}`)())
      if (!only || only === 'cookie-parser') app.use(from('cookie-parser')())
      if (!only || only === 'express-session')
        app.use(
          from(`express-session${process.env.SUFFIX ?? ''}`)({ secret: 'x', resave: false, saveUninitialized: false })
        )
      if (!only || only === 'express-rate-limit')
        app.use(from('express-rate-limit').rateLimit({ limit: 1e9, standardHeaders: 'draft-8', legacyHeaders: false }))
    }
    app.use(createApp.json())
    const users = createApp.Router()
    users.get('/', (req, res) => void res.json([]))
    users.post('/', (req, res) => void res.json(req.body))
    users.get('/:id', (req, res) => void res.json(PAYLOAD))
    users.delete('/:id', (req, res) => void res.sendStatus(204))
    app.use('/api/users', users)
  }
  if (scenario === 'params') {
    app.get('/user/:id', (req: Request<{ id: string }>, res: Response) => {
      res.send(req.params.id)
    })
    app.get('/post/:slug', (req: Request<{ slug: string }>, res: Response) => {
      res.send(req.params.slug)
    })
  }
  if (scenario === 'k-error')
    app.get('/', () => {
      throw new Error('broken')
    })
  if (scenario === 'k-async-error')
    app.get('/', async () => {
      throw new Error('broken')
    })
  if (scenario === 'k-redirect') app.get('/', (req, res) => res.redirect('/login'))
  if (scenario === 'k-status') app.get('/', (req, res) => void res.sendStatus(200))
  if (scenario === 'render' || scenario === 'render-bare') {
    app.set('views', VIEWS).enable('view cache')
    const bare = (_file: string, options: { title?: string }, done: (err: null, html: string) => void) =>
      done(null, `<p>${options.title}</p>`)
    app.engine('ejs', scenario === 'render' ? ejs.renderFile : (bare as never))
    app.set('view engine', 'ejs')
    app.get('/', (req, res) => void res.render('users', { title: 'Users', users: PEOPLE }))
  }
  if (scenario === 'k-query') app.get('/search', (req, res) => void res.json(req.query))
  if (scenario === 'k-buffer') app.get('/', (req, res) => void res.type('application/octet-stream').send(CHUNK))
  if (scenario === 'k-stream')
    app.get('/', (req, res) => void Readable.from(['one ', 'two ', 'three']).pipe(res.type('text/plain')))
  if (scenario === 'k-proxy') {
    app.set('trust proxy', 'loopback')
    app.get('/', (req, res) => void res.json({ ip: req.ip, protocol: req.protocol, host: req.hostname }))
  }
  if (scenario === 'k-204') app.delete('/users/:id', (req, res) => void res.status(204).end())
  if (scenario === 'k-404') {
    for (const p of ['/', '/users', '/users/:id', '/posts', '/posts/:id'])
      app.get(p, (req, res) => void res.json(PAYLOAD))
    app.use((req: Request, res: Response) => void res.status(404).json({ error: 'not found' }))
  }
  if (scenario === 'k-error' || scenario === 'k-async-error')
    app.use(
      (err: Error, req: Request, res: Response, _next: NextFunction) =>
        void res.status(500).json({ error: err.message })
    )
  if (scenario === 'json' || scenario === 'json-304')
    app.get(
      '/',
      WAIT
        ? async (req: Request, res: Response) => {
            await later()
            res.json(PAYLOAD)
          }
        : (req: Request, res: Response) => {
            res.json(PAYLOAD)
          }
    )
  if (scenario === 'post-count')
    app.post('/count', createApp.json({ limit: '1mb' }), (req: Request, res: Response) => {
      res.json({ n: req.body.users.length })
    })
  if (scenario === 'n-form') {
    app.use(createApp.json())
    app.use(createApp.urlencoded({ extended: true }))
    app.post('/form', (req: Request, res: Response) => {
      res.json({ n: Object.keys(req.body).length })
    })
  }
  if (scenario === 'post-form')
    app.post('/form', createApp.urlencoded({ extended: true }), (req: Request, res: Response) => {
      res.json({ n: Object.keys(req.body).length })
    })
  if (scenario === 'lang-2')
    app.get('/', (req: any, res: any) => void res.json({ language: req.acceptsLanguages(['en', 'de']) }))
  if (scenario === 'lang-10')
    app.get('/', (req: any, res: any) => void res.json({ language: req.acceptsLanguages(LANGUAGES) }))
  if (scenario.startsWith('ext-')) app.set('query parser', 'extended')
  if (scenario === 'ext-filter-1')
    app.get('/orders', (req: any, res: any) => {
      const { filter, page } = req.query
      res.json({ status: filter.status, owner: filter.owner, size: page.size, number: page.number })
    })
  if (scenario === 'ext-filter-2')
    app.get('/orders', (req: any, res: any) => {
      const { status, owner } = req.query.filter
      const { size, number } = req.query.page
      res.json({ status, owner, size, number })
    })
  if (scenario === 'ext-filter-4')
    app.get('/orders', (req: any, res: any) => {
      res.json({
        status: req.query.filter.status,
        owner: req.query.filter.owner,
        size: req.query.page.size,
        number: req.query.page.number
      })
    })
  if (scenario === 'list-1' || scenario === 'ext-list-1')
    app.get('/orders', (req: any, res: any) => {
      const { page, limit, status, sort } = req.query
      res.json({ page, limit, status, sort })
    })
  if (scenario === 'list-4' || scenario === 'list-long' || scenario === 'ext-list-4')
    app.get('/orders', (req: any, res: any) => {
      res.json({ page: req.query.page, limit: req.query.limit, status: req.query.status, sort: req.query.sort })
    })
  if (scenario === 'post-10k')
    app.post('/count', createApp.json(), (req: any, res: any) => void res.json({ count: req.body.length }))
  if (scenario === 'post-json')
    app.post('/echo', createApp.json(), (req: Request, res: Response) => {
      res.json(req.body)
    })
  if (scenario === 'wait')
    app.get('/', async (req: Request, res: Response) => {
      await pause()
      res.send('Hello World!')
    })
  if (scenario === 'query') {
    app.set('query parser', 'extended')
    app.get('/search', (req: Request, res: Response) => {
      res.json(req.query)
    })
  }
  if (wantsHello(scenario))
    app.get('/', (req: Request, res: Response) => {
      res.send('Hello World!')
    })
  // a webhook, which needs the body's bytes to check its signature
  if (scenario === 'n-raw')
    app.post('/hook', createApp.raw(), (req, res) => void res.json({ n: (req.body as Buffer).length }))
  if (scenario === 'n-text')
    app.post('/note', createApp.text(), (req, res) => void res.json({ n: (req.body as string).length }))
  if (scenario === 'n-wild') app.get('/files/*path', (req, res) => void res.send((req.params as any).path.join('/')))
  if (scenario === 'share-app') {
    // a typical app: middleware for every request, two more for its API, and a router for each resource
    for (let i = 0; i < 6; i++) app.use((req, res, next) => next())
    for (let i = 0; i < 2; i++) app.use('/api', (req, res, next) => next())
    for (const of of RESOURCES) {
      const router = createApp.Router()
      router.get('/', (req, res) => void res.json([]))
      router.post('/', (req, res) => void res.json([]))
      router.get('/:id', (req, res) => void res.json({ id: req.params.id, of }))
      router.delete('/:id', (req, res) => void res.sendStatus(204))
      app.use('/api/' + of, router)
    }
  } else if (scenario === 'share-vhost' || scenario === 'share-inner') {
    // an app that isn't mounted: called by a function that looks at the host, or in a router
    const [admin, site] = ['admin', 'site'].map((of) => {
      const inner = createApp()
      inner.use((req, res, next) => next())
      inner.get('/things/:id', (req, res) => void res.json({ id: req.params.id, of }))
      return inner
    })
    if (scenario === 'share-vhost') {
      app.use((req, res, next) => (req.hostname === 'admin.example.com' ? admin : site)(req, res, next))
    } else {
      const router = createApp.Router()
      router.use('/admin', admin)
      router.use('/api', site)
      app.use(router)
    }
  } else if (scenario === 'leave-mw') {
    // the middleware every request needs, kept in a router of its own
    const common = createApp.Router()
    for (let i = 0; i < 3; i++) common.use((req, res, next) => next())
    app.use(common)
    app.get('/api/things/:id', (req, res) => void res.json({ id: req.params.id }))
  } else if (scenario === 'leave-four') {
    // routers with a check before their routes and an error handler after them
    for (let i = 0; i < 4; i++) {
      const of = 'r' + i
      const router = createApp.Router()
      router.use((req, res, next) => next())
      router.get('/' + of + '/:id', (req, res) => void res.json({ id: req.params.id, of }))
      router.use((err: Error, req: unknown, res: unknown, next: (err: Error) => void) => next(err))
      app.use('/api', router)
    }
  } else if (scenario === 'leave-404') {
    app.get('/things/:id', (req, res) => void res.json({ id: req.params.id }))
    app.use((err: Error, req: unknown, res: unknown, next: (err: Error) => void) => next(err))
  } else if (scenario === 'share-opt') {
    for (let i = 0; i < 10; i++)
      app.get('/api/r' + i + '{/:id}', (req, res) => void res.json({ id: req.params.id, of: 'r' + i }))
  } else if (scenario === 'share-mw') {
    // what many apps put before their API: a limiter, a check of the user and a log
    for (let i = 0; i < 3; i++) app.use('/api', (req, res, next) => next())
    const router = createApp.Router()
    router.get('/resource9', (req, res) => void res.json([]))
    router.get('/resource9/:id', (req, res) => void res.json({ id: req.params.id, of: 'resource9' }))
    app.use('/api', router)
  } else if (scenario.startsWith('share-')) {
    // a router, or a whole app, for each kind of thing, all of them mounted at /api
    for (let i = 0; i < (scenario.endsWith('-3') ? 3 : scenario.endsWith('-5') ? 5 : 10); i++) {
      const of = 'r' + i
      const router = scenario.startsWith('share-apps') ? createApp() : createApp.Router()
      if (scenario.startsWith('share-guard')) router.use((req, res, next) => next())
      router.get('/' + of, (req, res) => void res.json([]))
      router.post('/' + of, (req, res) => void res.json([]))
      router.get('/' + of + '/:id', (req, res) => void res.json({ id: req.params.id, of }))
      router.delete('/' + of + '/:id', (req, res) => void res.sendStatus(204))
      app.use('/api', router)
    }
  }
  if (scenario === 'n-nested') {
    const users = createApp.Router()
    const posts = createApp.Router({ mergeParams: true })
    posts.get('/', (req, res) => void res.json([]))
    posts.get('/:post', (req, res) => void res.json(req.params))
    users.get('/', (req, res) => void res.json([]))
    users.get('/:user', (req, res) => void res.json({}))
    users.use('/:user/posts', posts)
    app.use('/users', users)
  }
  if (scenario === 'n-subapp') {
    const admin = createApp()
    // an app has its own etag setting: the outer app's doesn't reach it
    if (process.env.LEAN_HEADERS) admin.disable('etag').disable('x-powered-by')
    admin.get('/users', (req, res) => void res.json([]))
    admin.get('/users/:id', (req, res) => void res.json(PAYLOAD))
    app.use('/admin', admin)
  }
  if (scenario === 'n-cookie')
    app.get('/login', (req, res) => {
      res.cookie('sid', 'abcdef0123456789', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 3600000 })
      res.json({ ok: true })
    })
  // who is asking, whether they may, and the order: three async middleware
  if (scenario === 'n-async') {
    app.use(async (req: any, res, next) => {
      req.user = await findUser(req.headers.authorization)
      next()
    })
    app.use(async (req: any, res, next) => {
      req.role = await findRole(req.user)
      next()
    })
    app.get('/orders/:id', async (req: any, res) => {
      const order = await findOrder(req.params.id)
      res.json({ id: order, user: req.user, role: req.role })
    })
  }
  if (scenario === 'n-headers')
    app.get('/', (req, res) => {
      res.set('Cache-Control', 'no-store')
      res.set('X-Request-Id', 'abcdef')
      res.set('Vary', 'Accept')
      res.json(PAYLOAD)
    })
  if (scenario === 'n-fail' || scenario === 'n-fail-24') {
    app.use((req, res, next) => next(req.headers.authorization ? undefined : UNAUTHORIZED))
    for (let i = scenario === 'n-fail' ? 1 : 4; i > 0; i--)
      for (const name of SHOP) {
        const router = createApp.Router()
        router.get('/:id', (req, res) => void res.json(PAYLOAD))
        app.use(i === 1 ? `/api/${name}` : `/api/v${i}/${name}`, router)
      }
    app.use((err: any, req: Request, res: Response, next: () => void) => {
      res.status(err.status).json({ error: err.message })
    })
  }
  if (scenario === 'n-401') {
    app.use('/api', (req, res, next) => {
      if (req.headers.authorization === 'Bearer abcdef') return next()
      res.status(401).json({ error: 'unauthorized' })
    })
    app.get('/api/users/:id', (req, res) => void res.json(PAYLOAD))
  }
  if (scenario === 'n-head') app.get('/', (req, res) => void res.json(PAYLOAD))
  if (scenario === 'n-preflight') {
    app.use(cors())
    app.put('/api/users/:id', (req, res) => void res.json(PAYLOAD))
  }
  if (scenario === 'n-spa') {
    files()
    app.use(createApp.static(PUBLIC))
    app.get('/api/users/:id', (req, res) => void res.json(PAYLOAD))
    app.get('/*page', (req, res) => res.sendFile('index.html', { root: PUBLIC }))
  }
  if (scenario.startsWith('step-')) {
    const answer = (req: Request, res: Response) => void res.json(PAYLOAD)
    if (scenario === 'step-param') app.get('/api/users/:id', answer)
    else {
      if (scenario !== 'step-mount') app.use(createApp.json())
      const api = createApp.Router()
      if (scenario === 'step-routes') api.get('/users', answer)
      api.get('/users/:id', answer)
      if (scenario === 'step-routes') {
        api.post('/users', answer).put('/users/:id', answer).delete('/users/:id', answer).get('/orders/:id', answer)
        app.use('/admin', createApp.Router().get('/stats', answer))
      }
      app.use('/api', api)
    }
  }
  if (scenario.startsWith('mix')) {
    app.use(createApp.json())
    const api = createApp.Router()
    api.get('/users', (req, res) => void res.json([PAYLOAD, PAYLOAD]))
    api.get('/users/:id', (req, res) => void res.json(PAYLOAD))
    api.post('/users', (req, res) => void res.status(201).json(req.body))
    api.get('/shops/:shop/orders/:order/items/:item', (req, res) => void res.json(PAYLOAD))
    api.put('/users/:id', (req, res) => void res.json({ id: req.params.id, ...req.body }))
    api.delete('/users/:id', (req, res) => void res.status(204).end())
    api.get('/orders/:id', async (req, res) => {
      res.json({ id: await findOrder(req.params.id), full: req.query.full })
    })
    const admin = createApp.Router()
    admin.use((req, res, next) => {
      if (req.headers.authorization === 'Bearer abcdef') return next()
      res.status(401).json({ error: 'unauthorized' })
    })
    admin.get('/stats', (req, res) => void res.json({ users: 3 }))
    app.use('/api', api)
    app.use('/admin', admin)
    app.get('/health', (req, res) => void res.send('ok'))
    app.get('/old', (req, res) => res.redirect('/health'))
    app.get('/broken', () => {
      throw BROKEN
    })
    app.use((req, res) => void res.status(404).json({ error: 'not found' }))
    app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
      res.status(500).json({ error: err.message })
    })
  }
  // app.listen() is what most apps call, and what upstream PR #7555 optimises
  await new Promise<void>((resolve) => {
    const how = process.env.HOW
    if (how === 'create') http.createServer(app).listen(port, '127.0.0.1', () => resolve())
    else if (how === 'function')
      http.createServer((req, res) => app(req as Request, res as Response)).listen(port, '127.0.0.1', () => resolve())
    else if (how === 'upgrade')
      http
        .createServer(app)
        .on('upgrade', (_req, socket) => socket.destroy())
        .listen(port, '127.0.0.1', () => resolve())
    else if (how === 'mounted')
      createApp()
        .use(app)
        .listen(port, '127.0.0.1', () => resolve())
    else app.listen(port, '127.0.0.1', () => resolve())
  })
}

const fastify: Start = async (scenario, port) => {
  const app = Fastify(
    scenario === 'k-proxy'
      ? { trustProxy: 'loopback' }
      : scenario.startsWith('ext-')
        ? { querystringParser: (text: string) => require('qs').parse(text) }
        : {}
  )
  if (scenario === 'mw10') {
    app.decorateRequest('hits', 0)
    for (let i = 0; i < MIDDLEWARE; i++)
      app.addHook('onRequest', (req, reply, done) => {
        req.hits++
        done()
      })
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) app.get<{ Params: { id: string } }>(`/r${i}/:id`, async (req) => req.params.id)
  }
  if (scenario === 'api')
    for (const [method, path] of API) app[method]<{ Params: { id: string } }>(path, async (req) => req.params.id)
  if (scenario === 'shop')
    for (const name of SHOP)
      app.register(
        async (r) => {
          const send = async (req: any, reply: any) =>
            reply.type('text/html; charset=utf-8').send(req.params.id ?? 'all')
          r.get('/', send)
          r.post('/', send)
          r.get('/:id', send)
          r.put('/:id', send)
          r.delete('/:id', send)
        },
        { prefix: `/api/${name}` }
      )
  if (scenario === 'api-mounted')
    app.register(
      async (users) => {
        for (const [method, path] of USERS)
          users[method]<{ Params: { id: string } }>(path, async (req) => req.params.id)
      },
      { prefix: '/users' }
    )
  if (scenario.startsWith('sendfile')) {
    files()
    app.register(fastifyStatic, { root: PUBLIC, serve: false })
    app.get('/file', async (req, reply) =>
      scenario === 'sendfile' ? reply.sendFile('small.txt') : reply.sendFile('small.txt', PUBLIC, { maxAge: '1d' })
    )
  }
  if (scenario.startsWith('static')) {
    files()
    app.register(fastifyStatic, { root: PUBLIC })
  }
  if (scenario === 'miss') {
    files()
    if (process.env.FILES !== 'none') app.register(fastifyStatic, { root: PUBLIC })
    app.get('/api/users/:id', async () => PAYLOAD)
  }
  if (scenario === 'app' || scenario === 'app-post') {
    if (process.env.APP !== 'cors') await app.register(fastifyHelmet)
    await app.register(fastifyCors)
    app.register(
      async (users) => {
        users.get('/', async () => [])
        users.post('/', async (req) => req.body)
        users.get('/:id', async () => PAYLOAD)
        users.delete('/:id', async (req, reply) => reply.code(204).send())
      },
      { prefix: '/api/users' }
    )
  }
  if (scenario === 'params') app.get<{ Params: { id: string } }>('/user/:id', async (req) => req.params.id)
  if (scenario === 'k-error')
    app.get('/', () => {
      throw new Error('broken')
    })
  if (scenario === 'k-async-error')
    app.get('/', async () => {
      throw new Error('broken')
    })
  if (scenario === 'k-redirect') app.get('/', (req, reply) => reply.redirect('/login'))
  if (scenario === 'k-status') app.get('/', async () => 'OK')
  if (scenario === 'render') {
    await app.register(fastifyView, { engine: { ejs }, root: VIEWS, production: true })
    app.get('/', (req, reply) =>
      (reply as unknown as { view(n: string, d: object): unknown }).view('users.ejs', { title: 'Users', users: PEOPLE })
    )
  }
  if (scenario === 'render-bare')
    app.get('/', (req, reply) => reply.type('text/html; charset=utf-8').send('<p>Users</p>'))
  if (scenario === 'k-query') app.get('/search', async (req) => req.query)
  if (scenario === 'k-buffer') app.get('/', (req, reply) => reply.type('application/octet-stream').send(CHUNK))
  if (scenario === 'k-stream')
    app.get('/', (req, reply) => reply.type('text/plain').send(Readable.from(['one ', 'two ', 'three'])))
  if (scenario === 'k-proxy') app.get('/', async (req) => ({ ip: req.ip, protocol: req.protocol, host: req.hostname }))
  if (scenario === 'k-204') app.delete('/users/:id', (req, reply) => reply.code(204).send())
  if (scenario === 'k-404') {
    for (const p of ['/', '/users', '/users/:id', '/posts', '/posts/:id']) app.get(p, async () => PAYLOAD)
    app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }))
  }
  if (scenario === 'k-error' || scenario === 'k-async-error')
    app.setErrorHandler((err: any, req, reply) => reply.code(500).send({ error: err.message }))
  if (scenario === 'json') {
    const options = process.env.SCHEMA ? { schema: { response: { 200: PAYLOAD_SCHEMA } } } : {}
    app.get(
      '/',
      options,
      WAIT
        ? async () => {
            await later()
            return PAYLOAD
          }
        : async () => PAYLOAD
    )
  }
  // written by hand: Fastify has no ETag of its own
  if (scenario === 'json-304') app.get('/', async (req, reply) => reply.code(304).send())
  if (scenario === 'post-json') app.post('/echo', async (req) => req.body)
  // Fastify has nothing of its own for this
  if (scenario === 'lang-2' || scenario === 'lang-10') {
    const accepts = require('accepts')
    const languages = scenario === 'lang-2' ? ['en', 'de'] : LANGUAGES
    app.get('/', async (req) => ({ language: accepts(req.raw).languages(languages) }))
  }
  if (scenario === 'ext-filter-1' || scenario === 'ext-filter-2' || scenario === 'ext-filter-4')
    app.get('/orders', async (req: any) => {
      const { filter, page } = req.query
      return { status: filter.status, owner: filter.owner, size: page.size, number: page.number }
    })
  if (scenario === 'list-1' || scenario === 'ext-list-1')
    app.get('/orders', async (req) => {
      const { page, limit, status, sort } = req.query as Record<string, string>
      return { page, limit, status, sort }
    })
  if (scenario === 'list-4' || scenario === 'list-long' || scenario === 'ext-list-4')
    app.get('/orders', async (req: any) => ({
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
      sort: req.query.sort
    }))
  if (scenario === 'post-10k') app.post('/count', async (req) => ({ count: (req.body as unknown[]).length }))
  if (scenario === 'post-count') {
    // as Fastify's docs show it: it has no decompression of its own
    if (process.env.GZIP)
      app.addHook('preParsing', async (_req, _reply, payload) => {
        const plain: any = payload.pipe(createGunzip())
        plain.receivedEncodedLength = 0
        payload.on('data', (chunk) => (plain.receivedEncodedLength += chunk.length))
        return plain
      })
    app.post('/count', async (req: any) => ({ n: req.body.users.length }))
  }
  if (scenario === 'post-form' || scenario === 'n-form') {
    // what @fastify/formbody does
    app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
      done(null, querystring.parse(body as string))
    )
    app.post('/form', async (req: any) => ({ n: Object.keys(req.body).length }))
  }
  if (scenario === 'query') app.get('/search', async (req) => req.query)
  if (scenario === 'wait')
    app.get('/', async () => {
      await pause()
      return 'Hello World!'
    })
  if (scenario === 'n-raw') {
    app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))
    app.post('/hook', async (req: any) => ({ n: req.body.length }))
  }
  if (scenario === 'n-text') app.post('/note', async (req: any) => ({ n: req.body.length }))
  if (scenario === 'n-wild') app.get('/files/*', async (req: any) => req.params['*'])
  if (scenario === 'share-app') {
    for (let i = 0; i < 6; i++) app.addHook('onRequest', async () => {})
    app.register(
      async (api) => {
        for (let i = 0; i < 2; i++) api.addHook('onRequest', async () => {})
        for (const of of RESOURCES)
          api.register(
            async (router) => {
              router.get('/', async () => [])
              router.post('/', async () => [])
              router.get('/:id', async (req) => ({ id: (req.params as { id: string }).id, of }))
              router.delete('/:id', async (req, reply) => reply.code(204).send())
            },
            { prefix: '/' + of }
          )
      },
      { prefix: '/api' }
    )
  } else if (scenario === 'share-vhost' || scenario === 'share-inner') {
    for (const name of ['admin', 'site'])
      app.register(
        async (inner) => {
          inner.addHook('onRequest', async () => {})
          inner.get(
            '/things/:id',
            // the host as a constraint is Fastify's own way to do what a vhost does
            scenario === 'share-vhost' && name === 'admin' ? { constraints: { host: 'admin.example.com' } } : {},
            async (req) => ({ id: (req.params as { id: string }).id, of: name })
          )
        },
        scenario === 'share-vhost' ? {} : { prefix: name === 'admin' ? '/admin' : '/api' }
      )
  } else if (scenario === 'leave-mw') {
    for (let i = 0; i < 3; i++) app.addHook('onRequest', async () => {})
    app.get('/api/things/:id', async (req) => ({ id: (req.params as { id: string }).id }))
  } else if (scenario === 'leave-four') {
    for (let i = 0; i < 4; i++) {
      const name = 'r' + i
      app.register(
        async (router) => {
          router.addHook('onRequest', async () => {})
          router.setErrorHandler((err, req, reply) => void reply.send(err))
          router.get('/' + name + '/:id', async (req) => ({ id: (req.params as { id: string }).id, of: name }))
        },
        { prefix: '/api' }
      )
    }
  } else if (scenario === 'leave-404') {
    app.get('/things/:id', async (req) => ({ id: (req.params as { id: string }).id }))
    app.setErrorHandler((err, req, reply) => void reply.send(err))
  } else if (scenario === 'share-opt')
    for (let i = 0; i < 10; i++)
      app.get('/api/r' + i + '/:id?', async (req) => ({ id: (req.params as { id: string }).id, of: 'r' + i }))
  else if (scenario === 'share-mw')
    app.register(
      async (router) => {
        for (let i = 0; i < 3; i++) router.addHook('onRequest', async () => {})
        router.get('/resource9', async () => [])
        router.get('/resource9/:id', async (req) => ({ id: (req.params as { id: string }).id, of: 'resource9' }))
      },
      { prefix: '/api' }
    )
  else if (scenario.startsWith('share-'))
    for (let i = 0; i < (scenario.endsWith('-3') ? 3 : scenario.endsWith('-5') ? 5 : 10); i++) {
      const of = 'r' + i
      app.register(
        async (router) => {
          if (scenario.startsWith('share-guard')) router.addHook('onRequest', async () => {})
          router.get('/' + of, async () => [])
          router.post('/' + of, async () => [])
          router.get('/' + of + '/:id', async (req) => ({ id: (req.params as { id: string }).id, of }))
          router.delete('/' + of + '/:id', async (req, reply) => reply.code(204).send())
        },
        { prefix: '/api' }
      )
    }
  if (scenario === 'n-nested')
    app.register(
      async (users) => {
        users.get('/', async () => [])
        users.get('/:user', async () => ({}))
        users.register(
          async (posts) => {
            posts.get('/', async () => [])
            posts.get('/:post', async (req) => req.params)
          },
          { prefix: '/:user/posts' }
        )
      },
      { prefix: '/users' }
    )
  if (scenario === 'n-subapp')
    app.register(
      async (admin) => {
        admin.get('/users', async () => [])
        admin.get('/users/:id', async () => PAYLOAD)
      },
      { prefix: '/admin' }
    )
  if (scenario === 'n-cookie') {
    await app.register(fastifyCookie)
    app.get('/login', async (req, reply) => {
      const options = { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 3600 } as const
      reply.setCookie('sid', 'abcdef0123456789', options)
      return { ok: true }
    })
  }
  if (scenario === 'n-async') {
    app.decorateRequest('user', null)
    app.decorateRequest('role', null)
    app.addHook('onRequest', async (req: any) => {
      req.user = await findUser(req.headers.authorization)
    })
    app.addHook('onRequest', async (req: any) => {
      req.role = await findRole(req.user)
    })
    app.get('/orders/:id', async (req: any) => {
      const order = await findOrder(req.params.id)
      return { id: order, user: req.user, role: req.role }
    })
  }
  if (scenario === 'n-headers')
    app.get('/', async (req, reply) => {
      reply.header('Cache-Control', 'no-store')
      reply.header('X-Request-Id', 'abcdef')
      reply.header('Vary', 'Accept')
      return PAYLOAD
    })
  if (scenario === 'n-fail' || scenario === 'n-fail-24') {
    app.addHook('onRequest', async (req: any) => {
      if (!req.headers.authorization) throw UNAUTHORIZED
    })
    app.setErrorHandler((err: any, req: any, reply: any) => reply.code(err.status).send({ error: err.message }))
    for (let i = scenario === 'n-fail' ? 1 : 4; i > 0; i--)
      for (const name of SHOP)
        app.register(async (r) => void r.get('/:id', async () => PAYLOAD), {
          prefix: i === 1 ? `/api/${name}` : `/api/v${i}/${name}`
        })
  }
  if (scenario === 'n-401')
    app.register(
      async (api) => {
        api.addHook('onRequest', async (req, reply) => {
          if (req.headers.authorization !== 'Bearer abcdef') return reply.code(401).send({ error: 'unauthorized' })
        })
        api.get('/users/:id', async () => PAYLOAD)
      },
      { prefix: '/api' }
    )
  if (scenario === 'n-head') app.get('/', async () => PAYLOAD)
  if (scenario === 'n-preflight') {
    await app.register(fastifyCors)
    app.put('/api/users/:id', async () => PAYLOAD)
  }
  if (scenario === 'n-spa') {
    files()
    app.register(fastifyStatic, { root: PUBLIC })
    app.get('/api/users/:id', async () => PAYLOAD)
    app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'))
  }
  if (scenario.startsWith('step-')) {
    const answer = async () => PAYLOAD
    if (scenario === 'step-param') app.get('/api/users/:id', answer)
    else
      app.register(
        async (api) => {
          api.get('/users/:id', answer)
          if (scenario === 'step-routes') {
            api.get('/users', answer).post('/users', answer).put('/users/:id', answer).delete('/users/:id', answer)
            api.get('/orders/:id', answer)
          }
        },
        { prefix: '/api' }
      )
    if (scenario === 'step-routes')
      app.register(async (admin) => void admin.get('/stats', answer), { prefix: '/admin' })
  }
  if (scenario.startsWith('mix')) {
    app.register(
      async (api) => {
        api.get('/users', async () => [PAYLOAD, PAYLOAD])
        api.get('/users/:id', async () => PAYLOAD)
        api.post('/users', async (req, reply) => reply.code(201).send(req.body))
        api.get('/shops/:shop/orders/:order/items/:item', async () => PAYLOAD)
        api.put('/users/:id', async (req: any) => ({ id: req.params.id, ...req.body }))
        api.delete('/users/:id', async (req, reply) => reply.code(204).send())
        api.get('/orders/:id', async (req: any) => ({ id: await findOrder(req.params.id), full: req.query.full }))
      },
      { prefix: '/api' }
    )
    app.register(
      async (admin) => {
        admin.addHook('onRequest', async (req, reply) => {
          if (req.headers.authorization !== 'Bearer abcdef') return reply.code(401).send({ error: 'unauthorized' })
        })
        admin.get('/stats', async () => ({ users: 3 }))
      },
      { prefix: '/admin' }
    )
    app.get('/health', async () => 'ok')
    app.get('/old', async (req, reply) => reply.redirect('/health'))
    app.get('/broken', async () => {
      throw BROKEN
    })
    app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }))
    app.setErrorHandler((err: Error, req, reply) => reply.code(500).send({ error: err.message }))
  }
  if (wantsHello(scenario)) app.get('/', async () => 'Hello World!')
  await app.listen({ port, host: '127.0.0.1' })
}

const koa: Start = async (scenario, port) => {
  const app = new Koa()
  const router = new Router()
  if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use(async (ctx, next) => {
        ctx.state.hits = ((ctx.state.hits as number | undefined) ?? 0) + 1
        await next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++)
      router.get(`/r${i}/:id`, (ctx) => {
        ctx.body = ctx.params.id
      })
  }
  if (scenario === 'params')
    router.get('/user/:id', (ctx) => {
      ctx.body = ctx.params.id
    })
  if (scenario === 'json')
    router.get('/', (ctx) => {
      ctx.body = PAYLOAD
    })
  if (scenario === 'post-json')
    router.post('/echo', bodyParser(), (ctx) => {
      ctx.body = ctx.request.body
    })
  if (scenario === 'query')
    router.get('/search', (ctx) => {
      ctx.body = ctx.query
    })
  if (wantsHello(scenario))
    router.get('/', (ctx) => {
      ctx.body = 'Hello World!'
    })
  app.use(router.routes())
  await listen(http.createServer(app.callback()), port)
}

const hono: Start = async (scenario, port) => {
  const app = new Hono<{ Variables: { hits: number } }>()
  if (scenario === 'mw10') {
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use('*', async (c, next) => {
        c.set('hits', (c.get('hits') ?? 0) + 1)
        await next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) app.get(`/r${i}/:id`, (c) => c.text(c.req.param('id')))
  }
  if (scenario === 'params') app.get('/user/:id', (c) => c.text(c.req.param('id')))
  if (scenario === 'json') app.get('/', (c) => c.json(PAYLOAD))
  if (scenario === 'post-json') app.post('/echo', async (c) => c.json(await c.req.json<unknown>()))
  if (scenario === 'query') {
    // c.req.query() keeps one value per key, and c.req.queries() makes every
    // value an array, so take each key's values and unwrap the single ones
    app.get('/search', (c) => {
      const all = c.req.queries()
      const query: Record<string, string | string[]> = {}
      for (const [key, values] of Object.entries(all)) query[key] = values.length === 1 ? (values[0] as string) : values
      return c.json(query)
    })
  }
  if (wantsHello(scenario)) app.get('/', (c) => c.text('Hello World!'))
  await new Promise<void>((resolve) => {
    serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => resolve())
  })
}

interface PolkaState {
  hits?: number
}

const polka: Start = async (scenario, port) => {
  const app = polkaFactory()
  const send = (res: http.ServerResponse, text: string, type = 'text/plain'): void => {
    res.setHeader('Content-Type', type)
    res.end(text)
  }
  if (scenario === 'mw10') {
    const state = new WeakMap<http.IncomingMessage, PolkaState>()
    for (let i = 0; i < MIDDLEWARE; i++) {
      app.use((req, res, next) => {
        const s = state.get(req) ?? {}
        s.hits = (s.hits ?? 0) + 1
        state.set(req, s)
        next()
      })
    }
  }
  if (scenario === 'routes100') {
    for (let i = 0; i < ROUTES; i++) app.get(`/r${i}/:id`, (req, res) => send(res, String(req.params.id)))
  }
  if (scenario === 'params') app.get('/user/:id', (req, res) => send(res, String(req.params.id)))
  if (scenario === 'json') app.get('/', (req, res) => send(res, JSON.stringify(PAYLOAD), 'application/json'))
  if (scenario === 'post-json') {
    // polka has no body parser of its own; it is built to take Express middleware
    app.post('/echo', expressOriginal.json() as unknown as polkaFactory.Middleware, (req, res) => {
      send(res, JSON.stringify((req as unknown as { body: unknown }).body), 'application/json')
    })
  }
  if (scenario === 'query') app.get('/search', (req, res) => send(res, JSON.stringify(req.query), 'application/json'))
  if (wantsHello(scenario)) app.get('/', (req, res) => send(res, 'Hello World!'))
  await new Promise<void>((resolve) => {
    app.listen(port, '127.0.0.1', () => resolve())
  })
}

// A reference point: plain node:http doing the same work by hand.
const nodeHttp: Start = async (scenario, port) => {
  const routes =
    scenario === 'routes100' ? Array.from({ length: ROUTES }, (_, i) => new RegExp(`^/r${i}/([^/]+)$`)) : []
  const middleware = scenario === 'mw10' ? MIDDLEWARE : 0
  const text = (res: http.ServerResponse, body: string, type = 'text/plain'): void => {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) })
    res.end(body)
  }
  const server = http.createServer((req, res) => {
    const url = req.url ?? '/'
    const state: PolkaState = {}
    for (let i = 0; i < middleware; i++) state.hits = (state.hits ?? 0) + 1
    if (scenario === 'post-json' && req.method === 'POST' && url === '/echo') {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () =>
        text(res, JSON.stringify(JSON.parse(Buffer.concat(chunks).toString('utf8'))), 'application/json')
      )
      return
    }
    for (const re of routes) {
      const m = re.exec(url)
      if (m?.[1] !== undefined) return text(res, m[1])
    }
    const param = scenario === 'params' ? /^\/user\/([^/]+)$/.exec(url) : null
    if (param?.[1] !== undefined) return text(res, param[1])
    if (url === '/' && scenario === 'json') return text(res, JSON.stringify(PAYLOAD), 'application/json')
    if (scenario === 'query' && url.startsWith('/search?')) {
      return text(res, JSON.stringify(querystring.parse(url.slice('/search?'.length))), 'application/json')
    }
    if (url === '/' && wantsHello(scenario)) return text(res, 'Hello World!')
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not Found')
  })
  await listen(server, port)
}

export const FRAMEWORKS = { express, fastify, koa, hono, polka, 'node-http': nodeHttp } satisfies Record<string, Start>
export type Framework = keyof typeof FRAMEWORKS
