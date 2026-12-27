'use strict'

require('reflect-metadata')
const { Readable } = require('node:stream')
const common = require('@nestjs/common')
const { NestFactory } = require('@nestjs/core')
const { interval, map, of, take } = require('rxjs')
const requests = require('./request.cjs')

const { Body, Controller, Delete, Get, Header, HttpCode, Module, Param, ParseIntPipe } = common
const { Post, Query, Redirect, Res, Sse, StreamableFile, UseGuards, VersioningType } = common

// Decorators by hand, so that no compiler is needed.
function method(target, name, decorators, params = []) {
  const { prototype } = target
  params.forEach((decorator, index) => {
    decorator(prototype, name, index)
  })
  for (const decorator of decorators) decorator(prototype, name, Object.getOwnPropertyDescriptor(prototype, name))
}

class HeaderGuard {
  canActivate(context) {
    return !context.switchToHttp().getRequest().headers['x-deny']
  }
}

class Cats {
  list(query) {
    return { cats: ['a', 'b'], query }
  }
  one(id) {
    return { id, type: typeof id }
  }
  create(body) {
    return body
  }
  refused() {
    throw new common.BadRequestException('refused')
  }
  thrown() {
    throw new Error('thrown')
  }
  moved() {
    return { url: '/api/cats', statusCode: 301 }
  }
  file() {
    return new StreamableFile(Readable.from(['a ', 'file']), { type: 'text/plain', disposition: 'attachment' })
  }
  events() {
    return interval(5).pipe(
      take(2),
      map((i) => ({ data: { i } }))
    )
  }
  raw(res) {
    res.status(202).set('X-Raw', '1').json({ raw: true })
  }
  async text() {
    return 'text'
  }
  remove() {}
  observable() {
    return of([1, 2])
  }
  rest(rest) {
    return rest
  }
}
method(Cats, 'list', [Get()], [Query()])
method(Cats, 'one', [Get('one/:id')], [Param('id', ParseIntPipe)])
method(Cats, 'create', [Post()], [Body()])
method(Cats, 'refused', [Get('refused')])
method(Cats, 'thrown', [Get('thrown')])
method(Cats, 'moved', [Get('moved'), Redirect()])
method(Cats, 'file', [Get('file')])
method(Cats, 'events', [Sse('events')])
method(Cats, 'raw', [Get('raw')], [Res()])
method(Cats, 'text', [Get('text'), Header('Cache-Control', 'no-store')])
method(Cats, 'remove', [Delete('one'), HttpCode(204)])
method(Cats, 'observable', [Get('observable')])
method(Cats, 'rest', [Get('rest/*rest')], [Param('rest')])
UseGuards(HeaderGuard)(Cats)
Controller('cats')(Cats)

class Things {
  version() {
    return 'two'
  }
}
method(Things, 'version', [Get('version')])
Controller({ path: 'things', version: '2' })(Things)

class Health {
  check() {
    return 'ok'
  }
}
method(Health, 'check', [Get()])
Controller('health')(Health)

class PathHeader {
  use(req, res, next) {
    res.setHeader('X-Path', req.baseUrl + ' of ' + req.originalUrl)
    next()
  }
}

class App {
  configure(consumer) {
    consumer.apply(PathHeader).exclude('health', 'cats/raw').forRoutes('*splat')
  }
}
Module({ controllers: [Cats, Things, Health] })(App)

module.exports = async function run() {
  const app = await NestFactory.create(App, { logger: false })
  app.setGlobalPrefix('api', { exclude: ['health'] })
  app.enableVersioning({ type: VersioningType.URI })
  app.enableCors()
  app.useBodyParser('text')
  await app.listen(0, '127.0.0.1')
  const lines = await requests(app.getHttpServer().address().port, [
    'GET /api/cats?a=1&b[c]=2',
    'GET /api/cats/',
    'GET /API/CATS',
    'HEAD /api/cats',
    'OPTIONS /api/cats',
    ['GET /api/cats', undefined, { 'x-deny': '1' }],
    ['GET /api/cats', undefined, { 'if-none-match': '*' }],
    'GET /api/cats/one/7',
    'GET /api/cats/one/x',
    'GET /api/cats/%zz',
    ['POST /api/cats', { a: [1] }],
    ['POST /api/cats', '{"a":'],
    ['POST /api/cats', 'a=1&b[]=2', { 'content-type': 'application/x-www-form-urlencoded' }],
    'GET /api/cats/refused',
    'GET /api/cats/thrown',
    'GET /api/cats/moved',
    'GET /api/cats/file',
    'GET /api/cats/events',
    'GET /api/cats/raw',
    'GET /api/cats/text',
    'DELETE /api/cats/one',
    'GET /api/cats/observable',
    'GET /api/cats/rest/a/b/c',
    'GET /api/v2/things/version',
    'GET /api/things/version',
    'GET /health',
    'POST /health',
    'GET /api/none',
    'GET /none'
  ])
  await app.close()
  return lines
}
