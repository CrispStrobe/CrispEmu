# 8052 console engine

CrispWright revision `18e3e0c1cc1875cd7148078aad479f74c2d440fb` supplies the unmodified files `core.mjs`, `core.wasm`, `LICENSE` and `provenance.json` from `overlay/scratch-gui/static/emu8052/`, plus `scripts/patches/emu8052-console.patch`. The base emu8051-stc engine is MIT licensed. The CrispWright patch is covered by LICENSE-CrispWright (BSD-3-Clause). The upstream source revision, compiler version and binary hashes are recorded in provenance.json.

The adapter uses the console initialization and serial ring layout from CrispWright's bench.mjs. Its instruction stepping and byte output do not use the ACK runtime's exit convention.
