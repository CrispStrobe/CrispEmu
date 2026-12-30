# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `ee524262fb54377a150018a06aa614605754fdaa`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `9cf31f578e63c5fb0afb6ff028448e36e42ae72a`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.
