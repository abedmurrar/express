#!/usr/bin/env bash
# lines.sh <name=dir>...: for four apps, how many lines of machine code one GET runs and which of them miss a 32 KB
# instruction cache: the last Express next to Fastify, then a mounted route next to one in the app
here=$(cd "$(dirname "$0")" && pwd); out=$(mktemp -d); builds=("$@" fastify=fastify)
one() { OTHER=$here/lines-worker.mjs LIMIT=600000 timeout 400 python3 "$here/trace-other.py" "${3#*=}" "$1" "$2/${3%%=*}-$1" 0 > "$2/${3%%=*}-$1.log" 2>&1; }
export -f one; export here
apps=(${APPS:-flat mounted nested nested-read})
for a in "${apps[@]}"; do for b in "${builds[@]}"; do printf '%s\0' "$a" "$out" "$b"; done; done | xargs -0 -n 3 -P "$(nproc)" bash -c 'one "$@"' _
last=${builds[-2]%%=*}
for a in "${apps[@]}"; do for b in "${builds[@]}"; do echo "LINES $a ${b%%=*}: $(python3 "$here/cache.py" "$out/${b%%=*}-$a" | head -n 1 | cut -d: -f2-)"; done; done
for a in "${apps[@]}"; do echo "== $a: $last, then fastify"; python3 "$here/cache.py" "$out/$last-$a" "$out/fastify-$a" | tail -n +3; done
for b in "$last" fastify; do echo "== $b: mounted, then flat"; python3 "$here/cache.py" "$out/$b-mounted" "$out/$b-flat" | tail -n +3; done
echo "== instructions, $last: flat, then mounted"; python3 "$here/diff.py" "$out/$last-flat" "$out/$last-mounted" | head -n 90 | cut -c1-190
[[ " ${apps[*]} " != *" nested "* ]] || { echo "== instructions, $last: mounted, then nested"; python3 "$here/diff.py" "$out/$last-mounted" "$out/$last-nested" | head -n 90 | cut -c1-190; }
grep -L ' instructions, ' "$out"/*.log | while read -r f; do echo "NO COUNT: $f"; tail -n 3 "$f"; done
