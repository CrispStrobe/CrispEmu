# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `52eadb90539756f23cb6654e92af7a8e40e0cad9`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `1f06701e2a6fb8adec707a40c53d92c149daa5fa`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.

The shared `d64.mjs`, `c64-drive8.mjs` and `cpc-drive.mjs` come from the same distribution.
They use MPL-2.0. See LICENSE-MPL-2.0.
