---
title: Express application generator
description: Learn how to use the Express application generator tool to quickly create a skeleton for your Express.js applications, streamlining setup and configuration.
---

# Express application generator

Use the application generator, `@abedmurrar/express-generator`, to quickly create an application skeleton. It is this fork's copy of `express-generator` ([abedmurrar/generator](https://github.com/abedmurrar/generator)): the app it creates depends on this fork under the name `express` (`"express": "npm:@abedmurrar/express@^5.4.1"`), so its code keeps `require('express')`, and runs on Node.js 22.18 or newer. With `--express 6` the app depends on the 6.x line instead: see [Which Express line](#which-express-line).

You can run the application generator with the `npx` command:

```bash
$ npx @abedmurrar/express-generator
```

Or install the application generator as a global npm package and then launch it:

```bash
$ npm install -g @abedmurrar/express-generator
$ express
```

::: info

`npx express-generator` and `npm install -g express-generator` install the official generator, which is still 4.x: its app depends on the official `express`. To switch an app made by it to the fork, run this in the app's directory:

```bash
npm install express@npm:@abedmurrar/express
```

:::

Display the command options with the `-h` option:

```bash
$ express -h

  Usage: express [options] [dir]

  Options:

    -e, --ejs            add ejs engine support
        --pug            add pug engine support
        --hbs            add handlebars engine support
    -H, --hogan          add hogan.js engine support
    -v, --view <engine>  add view <engine> support (dust|ejs|hbs|hjs|jade|pug|twig|vash) (defaults to pug)
        --no-view        use static html instead of view engine
    -c, --css <engine>   add stylesheet <engine> support (less|stylus|compass|sass) (defaults to plain css)
        --api            generate a JSON API app (no views, public files or css)
        --esm            use ES modules (import and export)
        --ts             use TypeScript, run by Node.js without a build step (alias: --typescript)
        --test           add tests on node:test
        --docker         add a Dockerfile and .dockerignore
        --express <version>  use the fork's <version>.x line (5|6) (defaults to 5; 6 needs Node.js 24 or later)
        --git            add .gitignore
    -f, --force          force on non-empty directory
    --version            output the version number
    -h, --help           output usage information
```

What the newer options do:

- `--ts`: `.ts` files that Node.js runs directly, with a `tsconfig.json` and an `npm run typecheck` script.
- `--esm`: `import` and `export` in place of `require()`.
- `--api`: a JSON API with a `/users` route, and no views, public files or stylesheets. It can't be combined with `--view`, `--no-view` or `--css`.
- `--test`: tests in `test/` that start the app and send it requests with `fetch`, run by `npm test` on `node:test`.
- `--docker`: a `Dockerfile` that installs the production dependencies with `npm ci` and runs the app as the unprivileged `node` user. Build it after `npm install`, which writes the `package-lock.json` it copies.

### Which Express line

The fork has two release lines, and the generator makes apps on either:

```bash
$ npx @abedmurrar/express-generator myapp                # 5.x
$ npx @abedmurrar/express-generator --express 6 myapp    # 6.x
```

| | `--express 5` (the default) | `--express 6` |
| --- | --- | --- |
| `express` in package.json | `npm:@abedmurrar/express@^5.4.1` | `npm:@abedmurrar/express@^6.0.0-rc.0` |
| Node.js (`engines`) | 22.18 or newer | 24 or newer |
| `@types/node` with `--ts` | 22 | 24 |

Pick 5 for an app that has to run on Node.js 22, or that moves from Express 5 and should keep its behaviour. Pick 6 for a new app on Node.js 24 or newer that can take a release candidate. The generated code is the same for both. To move an app later, change the `express` range and `engines` in its package.json and run `npm install`; [MIGRATING-6.md](https://github.com/abedmurrar/express/blob/6.x/MIGRATING-6.md) lists what changes.

### The app

Every app also gets a `dev` script, `node --watch`, which restarts the app when a file changes. Outside development, its error handler shows only the messages of errors meant to be shown (`err.expose`, like a 404's), and the standard status text for the others, like a 500's. `--view jade` and `--css compass` still work, with a warning that they are deprecated; `--view dust` and `--css less` warn that their dependencies have known vulnerabilities.

For example, the following creates an Express app named _myapp_. The app will be created in a folder named _myapp_ in the current working directory and the view engine will be <a href="https://pugjs.org/" target="_blank" title="Pug documentation">Pug</a>, the default:

```bash
$ express myapp

   create : myapp/
   create : myapp/public/
   create : myapp/public/javascripts/
   create : myapp/public/images/
   create : myapp/public/stylesheets/
   create : myapp/public/stylesheets/style.css
   create : myapp/routes/
   create : myapp/routes/index.js
   create : myapp/routes/users.js
   create : myapp/views/
   create : myapp/views/error.pug
   create : myapp/views/index.pug
   create : myapp/views/layout.pug
   create : myapp/app.js
   create : myapp/package.json
   create : myapp/bin/
   create : myapp/bin/www
```

Then install dependencies:

```bash
$ cd myapp
$ npm install
```

On MacOS or Linux, run the app with this command:

```bash
$ DEBUG=myapp:* npm start
```

On Windows Command Prompt, use this command:

```bash
> set DEBUG=myapp:* & npm start
```

On Windows PowerShell, use this command:

```bash
PS> $env:DEBUG='myapp:*'; npm start
```

Then, load `http://localhost:3000/` in your browser to access the app.

The generated app has the following directory structure:

```bash
.
├── app.js
├── bin
│   └── www
├── package.json
├── public
│   ├── images
│   ├── javascripts
│   └── stylesheets
│       └── style.css
├── routes
│   ├── index.js
│   └── users.js
└── views
    ├── error.pug
    ├── index.pug
    └── layout.pug

7 directories, 9 files
```

::: info

The app structure created by the generator is just one of many ways to structure Express apps.
Feel free to use this structure or modify it to best suit your needs.

:::
