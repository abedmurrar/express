#!/bin/bash
# Throwaway: runs express-openapi-validator's tests over and over for $2 minutes,
# on the checkout $1 and on Express 5.3.0, and prints the tests that failed and
# what a run that didn't end had open. The tests listen on fixed ports, so each
# of the four loops has a network of its own.
fork=$1
minutes=$2
here=$(cd "$(dirname "$0")" && pwd)
out=$RUNNER_TEMP/hang
mkdir -p "$out"
export ECOSYSTEM_CACHE=$RUNNER_TEMP/suites
(cd "$fork" && node scripts/ecosystem-suites.js express-openapi-validator) || true
suite=$(echo "$ECOSYSTEM_CACHE"/express-openapi-validator-*)

loop() {
  cd "$1" || exit 1
  for ((n = 1; $(date +%s) < $3; n++)); do
    OPEN_OUT=$out/$2-$n.open NODE_ENV=test FORCE_COLOR=0 timeout 150 node_modules/.bin/mocha --no-config \
      --retries 2 --exit \
      --require source-map-support/register --require ts-node/register/transpile-only --require "$here/open.cjs" \
      --files --recursive 'test/**/*.spec.ts' 'test/*.spec.ts' \
      --reporter json --reporter-options "output=$out/$2-$n.json" >"$out/$2.log" 2>&1
    code=$?
    if [ -e "$out/$2-$n.open" ] || [ $code = 124 ]; then echo "$2 $n: exit $code"; cp "$out/$2.log" "$out/$2-$n.log"; fi
  done
}

if [ "$3" = loop ]; then
  loop "$4" "$5" "$6"
  exit
fi

end=$(($(date +%s) + minutes * 60))
for name in fork-1 fork-2 baseline-1 baseline-2; do
  dir=$RUNNER_TEMP/suite-$name
  cp -a "$suite" "$dir"
  case $name in fork*) express=$fork ;; *) express=$fork/node_modules/express-baseline ;; esac
  (cd "$dir" && npm install --no-save --ignore-scripts --no-audit --no-fund "express@file:$express" >/dev/null)
  echo "$name: express is $(realpath "$dir/node_modules/express")"
  sudo ip netns add "$name"
  sudo ip netns exec "$name" ip link set lo up
  sudo ip netns exec "$name" sudo -u "$(id -un)" env PATH="$PATH" HOME="$HOME" RUNNER_TEMP="$RUNNER_TEMP" \
    bash "$here/hang.sh" "$fork" "$minutes" loop "$dir" "$name" "$end" &
done
wait
node "$here/hang-report.cjs" "$out"
