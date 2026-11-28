#!/bin/sh
# Starts (or restarts) an Ergo oracle container with the checked-in config.
# usage: tools/differ/ergo/start.sh [name] [irc-port] [ws-port]
set -eu
name="${1:-nosplit-oracle}"
port="${2:-16667}"
wsport="${3:-18667}"
dir="$(cd "$(dirname "$0")" && pwd)"
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" -p "127.0.0.1:$port:6667" -p "127.0.0.1:$wsport:8097" \
  -v "$dir/ircd.yaml:/ircd/ircd.yaml:ro" ghcr.io/ergochat/ergo:stable >/dev/null
i=0
until printf 'QUIT\r\n' | nc -w 2 127.0.0.1 "$port" 2>/dev/null | grep -q .; do
  i=$((i + 1))
  [ "$i" -gt 30 ] && { docker logs "$name" | tail -20; exit 1; }
  sleep 0.5
done
echo "$name listening on 127.0.0.1:$port (irc) and ws://127.0.0.1:$wsport (websocket)"
