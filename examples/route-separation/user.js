'use strict'

// Fake user database

const users = [
  { name: 'TJ', email: 'tj@vision-media.ca' },
  { name: 'Tobi', email: 'tobi@vision-media.ca' }
]

exports.list = function (req, res) {
  res.render('users', { title: 'Users', users: users })
}

exports.load = function (req, res, next) {
  const id = req.params.id
  // digits only: users['__proto__'] is Array.prototype, which update() would change
  if (/^\d+$/.test(id) && users[id]) {
    req.user = users[id]
    next()
  } else {
    const err = new Error('cannot find user ' + id)
    err.status = 404
    next(err)
  }
}

exports.view = function (req, res) {
  res.render('users/view', {
    title: 'Viewing user ' + req.user.name,
    user: req.user
  })
}

exports.edit = function (req, res) {
  res.render('users/edit', {
    title: 'Editing user ' + req.user.name,
    user: req.user
  })
}

exports.update = function (req, res) {
  // Normally you would handle all kinds of
  // validation and save back to the db
  const user = req.body.user
  req.user.name = user.name
  req.user.email = user.email
  res.redirect(req.get('Referrer') || '/')
}
