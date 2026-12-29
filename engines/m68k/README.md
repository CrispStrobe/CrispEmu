# Motorola 68000 bench

The unmodified [cw-board adapter](https://github.com/CrispStrobe/cw-board/blob/480fa501c4a8438430a97411930e4108ddbc30c6/src/m68k-machine.js)
uses the MIT terms in ../LICENSE-MIT.

musashi.mjs, musashi.wasm, manifest.json and all text notices are copied
unchanged from [CrispWright](https://github.com/CrispStrobe/brickwright/tree/18e3e0c1cc1875cd7148078aad479f74c2d440fb/overlay/scratch-gui/static/musashi).
The supplier manifest records the engine revision, compiler and checksums.
Its linux68k.mjs entry belongs to a separate Linux runner omitted here.
See NOTICE.txt for Musashi and the adjacent SoftFloat, Emscripten, MUSL,
compiler-rt and LLVM libc files for runtime notices and licenses.

The 64 KiB ROM starts at $000000. The first eight bytes specify the initial
supervisor stack pointer and PC in big-endian order. RAM occupies $100000
through $1FFFFF. UART status and data are at $F00000 and $F00002.
The initial 40 reset cycles count toward cycles. Each subsequent step gives
Musashi a one-cycle budget. An instruction can take several cycles. STOP
continues to consume idle cycles until the step limit. The bench exposes no
instruction-retirement or stopped flag.
