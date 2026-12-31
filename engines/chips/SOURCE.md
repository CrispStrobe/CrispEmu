# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `7c7eca73172218d47d7af629a5e05f9876a98c77`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `6a3817f731ddf8fb0ff1d5c2709eb115d8c8ff87`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.

The shared `d64.mjs`, `c64-drive8.mjs` and `cpc-drive.mjs` come from the same distribution.
They use MPL-2.0. See LICENSE-MPL-2.0.
