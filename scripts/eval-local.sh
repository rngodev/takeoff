#!/usr/bin/env bash
# Runs the rngo eval locally, the way CI runs it against a PR preview:
#
#   pnpm eval            # extra arguments go to `rngo eval`
#
# Starts a fresh Postgres (in Docker, kept in memory) and migrates it, builds
# the app and serves the production build against that database, starts
# Lightpanda, runs `rngo eval --scenario ci`, prints the same summary as CI,
# and stops everything on exit. Your .dev.vars and dev database are untouched.
#
# Needs docker, rngo, lightpanda (`brew install lightpanda-io/browser/lightpanda`)
# and sqlite3. Set LIGHTPANDA to use a lightpanda binary that isn't on PATH.

set -euo pipefail
cd "$(dirname "$0")/.."

lightpanda=${LIGHTPANDA:-lightpanda}
for tool in docker rngo "$lightpanda" sqlite3; do
  if ! command -v "$tool" > /dev/null; then
    echo "eval: $tool is not installed (see scripts/eval-local.sh)" >&2
    exit 1
  fi
done

logs=$(mktemp -d "${TMPDIR:-/tmp}/takeoff-eval.XXXXXX")
container="takeoff-eval-$$"
dev_vars=dist/takeoff/.dev.vars
pids=()

cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2> /dev/null || true; done
  docker rm -f "$container" > /dev/null 2>&1 || true
  # Put back the .dev.vars the build copied, so a later `pnpm preview` of
  # this build doesn't point at the eval database, which is gone.
  if [[ -f "$logs/dev.vars" ]]; then mv "$logs/dev.vars" "$dev_vars"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM

free_port() {
  node -e 'const s = require("net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })'
}

# Waits for a URL to answer; on timeout prints the log of what serves it.
wait_for() {
  local url=$1 log=$2
  if ! curl -sS -o /dev/null --retry 30 --retry-delay 1 --retry-all-errors "$url" 2> /dev/null; then
    echo "eval: $url didn't come up. Its log:" >&2
    cat "$log" >&2
    exit 1
  fi
}

echo "eval: starting Postgres"
docker run -d --rm --name "$container" -p 127.0.0.1::5432 \
  --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_DB=takeoff -e POSTGRES_PASSWORD=postgres \
  postgres:17-alpine > /dev/null
# The image restarts Postgres once after initdb, so wait on a TCP connection
until docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres; do sleep 0.5; done
db_port=$(docker port "$container" 5432/tcp | head -1 | sed 's/.*://')
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$db_port/takeoff"

echo "eval: migrating"
pnpm -s db:migrate > "$logs/migrate.log" 2>&1 || { cat "$logs/migrate.log" >&2; exit 1; }

echo "eval: building"
pnpm -s build > "$logs/build.log" 2>&1 || { cat "$logs/build.log" >&2; exit 1; }

# The preview reads the Worker's variables from the copy of .dev.vars the build
# put next to it. Swap in the eval's for this run.
app_port=$(free_port)
export API_BASE_URL="http://127.0.0.1:$app_port"
if [[ -f "$dev_vars" ]]; then cp "$dev_vars" "$logs/dev.vars"; fi
cat > "$dev_vars" << EOF
DATABASE_URL = "$DATABASE_URL"
USE_LOCAL_DB = "true"
BETTER_AUTH_SECRET = "$(openssl rand -hex 32)"
BETTER_AUTH_URL = "$API_BASE_URL"
SENTRY_DSN = ""
EOF

echo "eval: serving the app at $API_BASE_URL"
pnpm exec vite preview --host 127.0.0.1 --port "$app_port" --strictPort \
  > "$logs/preview.log" 2>&1 &
pids+=($!)
wait_for "$API_BASE_URL/api/health" "$logs/preview.log"

echo "eval: starting Lightpanda"
cdp_port=$(free_port)
export CDP_URL="ws://127.0.0.1:$cdp_port"
LIGHTPANDA_DISABLE_TELEMETRY=true "$lightpanda" serve --host 127.0.0.1 --port "$cdp_port" \
  > "$logs/lightpanda.log" 2>&1 &
pids+=($!)
wait_for "http://127.0.0.1:$cdp_port/json/version" "$logs/lightpanda.log"

status=0
touch "$logs/started"
rngo eval --scenario ci "$@" || status=$?

# Only summarize a log from this run, not one left by an earlier run
if [[ .rngo/evals/last/log.sqlite -nt "$logs/started" ]]; then
  sqlite3 -box .rngo/evals/last/log.sqlite < scripts/eval-summary.sql
fi
echo "eval: logs for the app and Lightpanda are in $logs"
exit "$status"
