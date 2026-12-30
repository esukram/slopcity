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
# Bun cannot stop a test that hangs without a pause, so this limit ends the whole run. Bun then names the file.
run tests timeout 300 bun run test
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
