# Benchmark comparison

Every PR gets one full run of this benchmark before it counts as done (see `ROADMAP.md`). One run per PR, not per edit.

It compares, under the same load and on the same machine:

| Target | What it is |
|---|---|
| express 5.3.0 (npm) | The original Express, installed as `express-original` |
| base | This repository at `--against` (default `master`), checked out into a temporary worktree |
| head | This repository as it is now, including uncommitted changes |
| same headers as fastify | The head with `etag` and `x-powered-by` off. Fastify sends neither by default, and the ETag is a SHA-1 of every body, so this is the row to hold against Fastify for the same work |
| fastify, koa, hono, polka | Other frameworks, with their usual defaults |
| node:http | Plain Node doing the same work by hand, as a reference point |

## Scenarios

| Scenario | Request | Work |
|---|---|---|
| `hello` | `GET /` | Send a short text body |
| `json` | `GET /` | Send a small JSON object |
| `params` | `GET /user/abc` | Read a route parameter |
| `mw10` | `GET /` | 10 middleware, each updating per-request state, then text |
| `routes100` | `GET /r99/abc` | 100 parameter routes, hitting the last one |
| `api100` | `GET /repos/octo/hello/statuses/42` | 100 routes that all start with `/repos/:owner/:repo/` |
| `mounted` | `GET /users/7/friends/42` | 16 routes in a router mounted at `/users` |
| `post-json` | `POST /echo` | Parse a JSON body and send it back |
| `not-found` | `GET /nope` | No matching route: 404 |
| `query` | `GET /search?q=express+router&page=2&sort=desc&limit=20&tag=a&tag=b` | Read a flat query string (Express with the extended parser) and send it as JSON |
| `mixed` | twelve in turn | One API as a real server has it, in `mixed.ts`: lists, a JSON `POST` and `PUT`, a `DELETE`, an async handler with a query, a login check with and without a token, a redirect, a 404 and an error |

Before measuring each target and scenario, the harness checks the response (status and body). A framework that answers differently is reported as "check failed" and not measured, so every number compares the same work.

## Running it

```sh
cd ~/Dev/express
npm --prefix benchmarks/compare install
node benchmarks/compare/run.ts                 # full run, about 30 minutes
node benchmarks/compare/run.ts --quick         # 1 round of 3 s, 4 targets: only while iterating
node benchmarks/compare/run.ts --against v5.3.0 --scenarios hello,json
```

Options: `--against <ref>`, `--rounds` (3), `--duration` seconds (5), `--warmup` seconds (2), `--connections` (50), `--targets original,base,head,head-same-headers,fastify,koa,hono,polka,node-http`, `--scenarios`, `--name` (the results file name; defaults to the branch), `--keep-base`.

Results go to `benchmarks/results/<branch>.md` and `.json`. Commit both with the PR.

### On GitHub, by hand

A change of 1% to 5% needs more rounds than the full run's three, and more than one kind of CPU: GitHub's runners differ by more than two times in speed, and a change can help on one and not on another. The Benchmark workflow takes the targets, the scenarios, the rounds and the number of runners:

```sh
gh workflow run benchmark.yml --ref my-branch -f targets=base,head,fastify -f scenarios=hello,routes100 -f rounds=9 -f 'machines=[1,2,3,4,5,6]'
```

Every runner writes its own table to the run's summary, and its results files are an artifact (`benchmark-results-<number>`). Compare the targets within one table only, never across runners. The workflow must be on the branch it runs on (merge `master` into an older branch first).

## Starting

`start.ts` measures something else: how long a new process takes from loading a framework to its first answer, without and with Node's compile cache. The Measure workflow runs it on a GitHub runner, the branch next to its merge-base, Express 5.3.0, Fastify, Koa, Hono and plain `node:http`, and writes the table to the run's summary:

```sh
gh workflow run measure.yml --ref my-branch -f task=start
```

## Keeping the numbers honest

- Run it on an idle machine: no builds, test runs or other benchmarks at the same time. The load average at the start is written into the results.
- On Linux, the server runs on CPUs 0 and 4 (one physical core), and the load generator runs on the other CPUs.
- Targets run in a different order each round, and the median of the rounds is reported.
- Servers run with Node's own settings. Until 2026-12-28 each had `--max-old-space-size=256`, which could cost the fork about 40% of its requests per second in a round of `not-found` (24 µs of CPU per request instead of 14): with so little memory and an app this small, V8's first full collection can fall on the first requests, take their objects for long-lived ones and allocate them the slow way from then on (see "404s that are slow from the start" in `ROADMAP.md`).
- Everything is strict TypeScript that Node 24 runs directly. Check it with `npm --prefix benchmarks/compare run typecheck`.
