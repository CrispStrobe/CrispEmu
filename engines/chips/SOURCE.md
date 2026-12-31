# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `dfcb84f6f36dfefdaacc22649dc3723694b8fc2d`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `b63c5bfaebec7d794ad2e760e83bc9be901a9b66`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.

The shared `d64.mjs`, `c64-drive8.mjs` and `cpc-drive.mjs` come from the same distribution.
They use MPL-2.0. See LICENSE-MPL-2.0.
