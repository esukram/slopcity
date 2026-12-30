#!/bin/sh
# Runs all checks side by side and fails if one of them fails.
# Usage: sh scripts/check.sh
tmp=$(mktemp -d)
run() {
  name=$1
  shift
  ("$@" >"$tmp/$name.log" 2>&1 || echo "$name" >>"$tmp/failed") &
}
run types bunx tsc --noEmit
run lint bunx biome check --diagnostic-level=error .
# The test script allows a minute per test. Bun cannot stop these tests at a limit, it only fails them on a busy computer.
run fast bun run test test/terrain.test.ts test/supply.test.ts test/traffic.test.ts test/models.test.ts test/particles.test.ts test/streams.test.ts test/disasters.test.ts test/ships.test.ts
run commands bun run test test/commands.test.ts test/state.test.ts
run balance bun run test test/balance.test.ts
wait
grep -hE "^ *[0-9]+ (pass|fail)$" "$tmp"/*.log | awk '{n[$2] += $1} END {print n["pass"] + 0 " tests passed, " n["fail"] + 0 " failed"}'
if [ -f "$tmp/failed" ]; then
  for name in $(cat "$tmp/failed"); do
    echo "--- $name"
    grep -vE "^\(pass\)" "$tmp/$name.log" | tail -60
  done
  rm -r "$tmp"
  exit 1
fi
rm -r "$tmp"
echo "All checks passed"
