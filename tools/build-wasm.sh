#!/bin/sh
# Requires rustc with the wasm32-unknown-unknown standard library.
set -eu
cd "$(dirname "$0")/.."
"${RUSTC:-rustc}" --edition=2021 --target wasm32-unknown-unknown --crate-type cdylib \
  -C opt-level=3 -C panic=abort -C strip=symbols -C link-arg=--export=__heap_base \
  rust/light.rs -o public/light.wasm
