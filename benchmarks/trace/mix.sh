#!/usr/bin/env bash
# mix.sh <name=dir>...: the instructions of one answer of each of the 13 kinds in mix-worker.mjs, after a warm-up with all
# of them, for each Express and for Fastify; then where the last Express and Fastify differ most
here=$(cd "$(dirname "$0")" && pwd); out=$(mktemp -d); builds=("$@" fastify=fastify)
kinds=("GET /api/users/7" "GET /api/users" "POST /api/users" "PUT /api/users/7" "DELETE /api/users/7" "GET /api/orders/7?full=1" "GET /admin/stats 401" "GET /admin/stats" "GET /health" "HEAD /health" "GET /old 302" "GET /nope 404" "GET /broken 500")
one() { WHICH=$1 OTHER=$here/mix-worker.mjs LIMIT=600000 timeout 300 python3 "$here/trace-other.py" "${3#*=}" mix "$2/${3%%=*}-$1" 0 > "$2/${3%%=*}-$1.log" 2>&1; }
export -f one; export here
for w in "${!kinds[@]}"; do for b in "${builds[@]}"; do printf '%s\0' "$w" "$out" "$b"; done; done | xargs -0 -n 3 -P "$(nproc)" bash -c 'one "$@"' _
for w in "${!kinds[@]}"; do
  line="MIX $(printf '%-26s' "${kinds[w]}")"
  for b in "${builds[@]}"; do line+=" | ${b%%=*} $(grep -aoE '^[0-9]+ instructions' "$out/${b%%=*}-$w.log" | cut -d' ' -f1 || true)"; done
  echo "$line"
done
last=${builds[-2]%%=*}
for w in 0 4; do echo "== ${kinds[w]}: fastify, then $last"; python3 "$here/diff.py" "$out/fastify-$w" "$out/$last-$w" | head -n 40 | cut -c1-190; done
grep -L ' instructions, ' "$out"/*.log | while read -r f; do echo "NO COUNT: $f"; tail -n 3 "$f"; done
