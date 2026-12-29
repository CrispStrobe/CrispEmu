# Processor lab provenance

The unmodified i8085.js and cdp1802.js modules carry MIT notices. The
riscv32.js interpreter uses the supplier's MPL-2.0 default. See LICENSE-MIT
and the top-level LICENSE. All three are from
https://github.com/CrispStrobe/cw-board/tree/480fa501c4a8438430a97411930e4108ddbc30c6/src
The 8086 and 8088 profiles import the existing pc-emulator package.
See its NOTICE.md for the timing data and licenses.

The classic 8051 and STC profiles use emu8051-stc. The core is by Jari
Komppa (2006, 2022), the STC models by CrispStrobe. Unmodified JS and WASM
match the hashes in stc/BUILD-INFO.md, copied from
https://github.com/CrispStrobe/emu8051-stc/tree/b3d28a7a45d5a49ca14e702f75f9f49d09b58e74/build
See stc/LICENSE-8051 for MIT terms and stc/LICENSE-EMSCRIPTEN for the
Emscripten runtime notices. The package.json marks the upstream JS as
CommonJS for Node. Web workers load the same file as a classic script.
