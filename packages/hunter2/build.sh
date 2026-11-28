#!/usr/bin/env bash
# Builds wasm/hunter2.wasm from BearSSL 0.6 and c/hunter2.c. Output is checked in.
set -euo pipefail
cd "$(dirname "$0")"

: "${WASI_SDK:?set WASI_SDK to a wasi-sdk 34 install}"
VERSION=0.6
SHA256=6705bba1714961b41a728dfc5debbe348d2966c117649392f8c8139efc83ff14
CACHE=.cache
TARBALL=$CACHE/bearssl-$VERSION.tar.gz
SRC=$CACHE/bearssl-$VERSION
OBJ=$CACHE/obj

mkdir -p "$CACHE" wasm
if [ ! -f "$TARBALL" ]; then
  curl -fsSL -o "$TARBALL.part" "https://www.bearssl.org/bearssl-$VERSION.tar.gz"
  mv "$TARBALL.part" "$TARBALL"
fi
actual=$( (sha256sum "$TARBALL" 2>/dev/null || shasum -a 256 "$TARBALL") | cut -d' ' -f1)
if [ "$actual" != "$SHA256" ]; then
  echo "bearssl tarball sha256 mismatch: $actual" >&2
  exit 1
fi
rm -rf "$SRC" "$OBJ"
tar -xzf "$TARBALL" -C "$CACHE"
mkdir -p "$OBJ"

# No OS entropy or clock: the host seeds the DRBG, and we never validate certificates.
CFLAGS=(
  --target=wasm32-wasip1 "--sysroot=$WASI_SDK/share/wasi-sysroot"
  -Oz -mbulk-memory -fno-ident "-ffile-prefix-map=$PWD/="
  -DBR_USE_URANDOM=0 -DBR_USE_UNIX_TIME=0 -DBR_USE_WIN32_RAND=0 -DBR_USE_WIN32_TIME=0
  -DBR_RDRAND=0 -DBR_AES_X86NI=0 -DBR_SSE2=0 -DBR_POWER8=0
  "-I$SRC/inc" "-I$SRC/src"
)

export CC_CMD="$WASI_SDK/bin/clang ${CFLAGS[*]}" OBJ
(cd "$SRC/src" && find . -name '*.c') | LC_ALL=C sort |
  xargs -P 8 -n 1 sh -c 'o=$(echo "${0#./}" | tr / _); $CC_CMD -c "$PWD/'"$SRC"'/src/$0" -o "$OBJ/${o%.c}.o"'
(cd "$OBJ" && LC_ALL=C ls ./*.o | LC_ALL=C sort | xargs "$WASI_SDK/bin/llvm-ar" rcsD libbearssl.a)

"$WASI_SDK/bin/clang" "${CFLAGS[@]}" -nostartfiles \
  -Wl,--no-entry -Wl,--gc-sections -Wl,--stack-first -Wl,-z,stack-size=32768 \
  -Wl,--strip-all \
  c/hunter2.c "$OBJ/libbearssl.a" -o "$OBJ/hunter2.wasm"

wasm-opt -Oz --enable-bulk-memory --strip-debug --strip-producers \
  "$OBJ/hunter2.wasm" -o wasm/hunter2.wasm

node -e '
const m = new WebAssembly.Module(require("fs").readFileSync("wasm/hunter2.wasm"));
const imports = WebAssembly.Module.imports(m);
if (imports.length > 0) { console.error("unexpected imports", imports); process.exit(1); }
'
echo "wasm/hunter2.wasm: $(wc -c < wasm/hunter2.wasm | tr -d ' ') bytes, $(gzip -9n < wasm/hunter2.wasm | wc -c | tr -d ' ') gzipped"
