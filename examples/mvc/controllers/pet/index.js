'use strict'

/**
 * Module dependencies.
 */

const db = require('../../db')

exports.engine = 'ejs'

exports.before = function (req, res, next) {
  const id = req.params.pet_id
  // digits only: db.pets['__proto__'] is Array.prototype, which update would change
  const pet = /^\d+$/.test(id) ? db.pets[id] : undefined
  if (!pet) return next('route')
  req.pet = pet
  next()
}

exports.show = function (req, res, next) {
  res.render('show', { pet: req.pet })
}

exports.edit = function (req, res, next) {
  res.render('edit', { pet: req.pet })
}

exports.update = function (req, res, next) {
  const body = req.body
  req.pet.name = body.pet.name
  res.message('Information updated!')
  res.redirect('/pet/' + req.pet.id)
}
