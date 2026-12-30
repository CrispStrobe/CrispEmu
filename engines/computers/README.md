# KIM-1 and Z80 machines

The JavaScript modules here come from
[cw-board 480fa501](https://github.com/CrispStrobe/cw-board/tree/480fa501c4a8438430a97411930e4108ddbc30c6/src).
The KIM-1 files including the generated independent monitor are MIT licensed
(../LICENSE-MIT). The only changes are relative imports in kim1-k1013.js and
kim1-machine.js to reuse the existing CPU and device modules in cpu-cores
and pc-emulator.

The KIM-1 profile runs the teaching monitor with BRK as the exit to the
monitor. No original KIM-1 or ZX Spectrum ROM is distributed.

The Spectrum and Searle profiles use pc-emulator/src/z80-machine.js.
Its compactflash.js dependency comes from the same
[cw-board package revision](https://github.com/CrispStrobe/cw-board/blob/803521f5/src/compactflash.js)
under the default MPL-2.0 terms (../../LICENSE).
