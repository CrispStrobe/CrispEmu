# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `6162ed2ed18191d9e7d92cf58ef9ccc147a9ec2a`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `0d620a8c4b5464a8715962821d58a99ed9a6356d`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.

The shared `d64.mjs`, `c64-drive8.mjs` and `cpc-drive.mjs` come from the same distribution.
They use MPL-2.0. See LICENSE-MPL-2.0.
