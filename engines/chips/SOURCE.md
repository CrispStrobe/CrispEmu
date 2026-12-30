# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `87739711f8c73a9690b9f2ff5aa3f643aba415fe`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `3d2878b8139fc8ea419bed2b3d3f294f950c2b2c`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.

The shared `d64.mjs` and `c64-drive8.mjs` come from the same distribution.
They use MPL-2.0. See LICENSE-MPL-2.0.
