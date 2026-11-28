#!/bin/sh
# Local Ergo for developing the web client: TCP on 16668, WebSocket on 18097.
set -e
dir=$(cd "$(dirname "$0")" && pwd)
docker rm -f nosplit-web-ergo >/dev/null 2>&1 || true
docker run -d --name nosplit-web-ergo \
  -p 16668:6667 -p 18097:8097 \
  -v "$dir/ircd.yaml:/ircd/ircd.yaml:ro" \
  ghcr.io/ergochat/ergo:stable
