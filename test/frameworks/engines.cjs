'use strict'

// A page in each of the view engines people use with Express, on the ways to
// reach a view: by name, with its extension, from a callback and app.render(),
// with res.locals, one that doesn't exist and one whose data is missing.
// nunjucks puts its own class in the `view` setting.

const express = require('express')
const path = require('node:path')
const requests = require('./request.cjs')

const views = path.join(__dirname, 'views')

const ENGINES = {
  pug: () => {},
  ejs: () => {},
  hbs(app) {
    const hbs = require('hbs').create()
    hbs.registerPartial('part', 'part of {{name}}')
    app.engine('hbs', hbs.__express)
  },
  handlebars(app) {
    const options = { layoutsDir: views, partialsDir: views, defaultLayout: 'layout' }
    app.engine('handlebars', require('express-handlebars').engine(options))
  },
  njk(app) {
    require('nunjucks').configure(views, { express: app })
  },
  mustache(app) {
    app.engine('mustache', require('mustache-express')())
  },
  twig: () => {},
  liquid(app) {
    app.engine('liquid', new (require('liquidjs').Liquid)().express())
  }
}

module.exports = async function run() {
  const lines = []
  const data = { name: '<Tobi>', list: [1, 2] }

  for (const [extension, configure] of Object.entries(ENGINES)) {
    const app = express()
    app.set('views', views)
    configure(app)
    app.set('view engine', extension)
    app.get('/', (req, res) => res.render('page', data))
    app.get('/extension', (req, res) => res.render('page.' + extension, data))
    app.get('/locals', (req, res) => {
      res.locals.name = 'from res.locals'
      res.render('page', { list: [3] })
    })
    app.get('/callback', (req, res) => {
      res.render('page', data, (err, html) => res.json({ error: err?.message, html }))
    })
    app.get('/app', (req, res, next) => app.render('page', data, (err, html) => (err ? next(err) : res.send(html))))
    app.get('/none', (req, res) => {
      res.render('none', data, (err) => res.json(err.message.replaceAll(__dirname, '')))
    })
    app.get('/error', (req, res) => res.render('page', {}))
    const server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    // `/` again: the second time, the view comes from the cache
    const paths = ['/', '/', '/extension', '/locals', '/callback', '/app', '/none', '/error']
    const answers = await requests(
      server.address().port,
      paths.map((url) => 'GET ' + url)
    )
    lines.push(...answers.map((line) => extension + ' | ' + line))
  }
  return lines
}
