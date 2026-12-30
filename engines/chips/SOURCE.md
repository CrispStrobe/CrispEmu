# Chips WASM

CPC 6128 and C64 binaries and notices from the CrispStrobe/chips
bw-web distribution commit `1d21b6b620ebf6ad21e435dbc10b6b3068fab8b7`. The source and build
command are in manifest.json. The copy of web/bw-chips.c comes from the
exact source commit `47cd0d8e6d27f1e46c2673209d8f0ee4d62786d4`. This revision includes CPC disk
validation and export and the opt-in C64 drive 8 KERNAL disk service.
The corresponding systems/c64.h extends the debug callback so the host
can return bytes on the guest data bus. See LICENSE and NOTICE.
