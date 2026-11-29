#!/bin/sh
# Runs irctest's server tests against an external server and writes a summary.
#
# usage: tools/irctest/run.sh <host> <port[,port,...]> <label> [extra pytest args...]
#
# Extra args reach pytest as given, so quote a -k expression: -k "WhoTestCase or ListTestCase".
# Test paths (irctest/server_tests/who.py, ...::Class::test) replace the default irctest/server_tests.
#
# Several comma-separated ports (independent servers, e.g. several Ergo containers) run
# in parallel with pytest-xdist, one worker per port. One port runs serially: irctest
# reuses nicks and channel names, so parallel workers on one server collide.
#
# Env: IRCTEST_TIMEOUT per-test timeout in seconds (default 60). irctest's client socket
# timeout is a fixed 1 s, but it resynchronises with PING/PONG, so slow servers mostly
# cost time, not correctness. Tests that wait for a reply that never comes loop forever;
# pytest-timeout turns those into failures.
set -eu

IRCTEST_COMMIT=7d5d761b7b67f9031daf7784e743d630def22a96 # progval/irctest master, 2026-10-31

[ $# -ge 3 ] || { sed -n 4p "$0"; exit 2; }
host="$1"
ports="$2"
label="$3"
shift 3

dir="$(cd "$(dirname "$0")" && pwd)"
vendor="$dir/vendor/irctest"
venv="$dir/.venv"
out="$dir/results/$label"

if [ ! -d "$vendor/.git" ]; then
  git clone -q git@github.com:progval/irctest.git "$vendor"
fi

if [ "$(git -C "$vendor" rev-parse HEAD)" != "$IRCTEST_COMMIT" ]; then
  git -C "$vendor" fetch -q origin
  git -C "$vendor" checkout -q --detach "$IRCTEST_COMMIT"
fi

if [ ! -x "$venv/bin/python" ]; then
  python3 -m venv "$venv"
  "$venv/bin/pip" install -q -r "$vendor/requirements.txt" pytest-xdist pytest-timeout
fi

mkdir -p "$out"
node "$dir/src/important.ts" "$venv/bin/python" "$vendor" > "$out/important.txt"

workers="$(printf '%s' "$ports" | tr ',' '\n' | grep -c .)"
parallel=""
if [ "$workers" -gt 1 ] && "$venv/bin/python" -c 'import xdist' 2>/dev/null; then
  parallel="-n $workers"
fi

# Paths among the extra args narrow the run; otherwise the whole server_tests directory.
targets="irctest/server_tests"
for arg in "$@"; do
  case "$arg" in
    irctest/* | *.py | *::*) targets="" ;;
  esac
done

args="--timeout ${IRCTEST_TIMEOUT:-60} $parallel $*"
started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
t0="$(date +%s)"
echo "irctest $label: $host:$ports, pytest $args"

# shellcheck disable=SC2086 # $targets and $parallel are word lists on purpose; "$@" keeps each extra arg whole
(cd "$vendor" && PYTHONPATH="$dir" IRCTEST_SERVER_HOSTNAME="$host" IRCTEST_SERVER_PORT="${ports%%,*}" \
  IRCTEST_SERVER_PORTS="$ports" "$venv/bin/python" -m pytest -p external -p no:cacheprovider \
  --controller irctest.controllers.external_server $targets \
  --junitxml "$out/junit.xml" -q -rN --timeout "${IRCTEST_TIMEOUT:-60}" $parallel "$@" > "$out/pytest.log" 2>&1) || true

tail -1 "$out/pytest.log"
node "$dir/src/summary.ts" --dir "$out" --label "$label" --target "$host:$ports" --commit "$IRCTEST_COMMIT" \
  --started "$started" --seconds "$(($(date +%s) - t0))" --args="$args"
echo "wrote $out/summary.md"
