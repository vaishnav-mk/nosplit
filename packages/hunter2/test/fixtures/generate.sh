#!/usr/bin/env bash
# TEST-ONLY keys and self-signed certificates for the hunter2 tests. Never use them for anything else.
set -euo pipefail
cd "$(dirname "$0")"
subj="/CN=irc.test"
san="subjectAltName=DNS:irc.test,DNS:localhost"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 -subj "$subj" -addext "$san" \
  -keyout test-only-p256.key.pem -out test-only-p256.cert.pem
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "$subj" -addext "$san" \
  -keyout test-only-rsa2048.key.pem -out test-only-rsa2048.cert.pem
