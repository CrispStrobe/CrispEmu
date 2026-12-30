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

The trainers directory uses the same cw-board revision 480fa501 above.
The CARDIAC, Microtronic, TMS1600, MCS-48, CP1, 8155 and CP2 modules
include MIT headers and use LICENSE-MIT. The three 6507 SBC modules
(m6507-machine.js, m6532.js and r6507.js) use the upstream MPL-2.0
default. Only r6507.js has a changed import path to reuse the existing
cpu-cores/src/w65c02.js module. CP1 profile metadata identifies ROMs.
No monitor firmware is bundled with the CP1 profile.

The board directory contains the browser dependency graph of the MC6809
trainer and the experimental Harris 80C286 and 80386DX memory boards from
the same cw-board revision 480fa501 above. bus-chips.js, m6821.js and
m6809-trainer.js are MIT (LICENSE-MIT). The other files use the supplier's
MPL-2.0 default. Imports of matching modules already in pc-emulator/src
are redirected there. tools/board-sources.py checks the full projection
against that commit. The functional 286 and 386 profiles use the existing
pc-emulator package directly.

## Additional processor adapters

The workbench loads each supplier only for its selected profile. Keep the
[AVR8js](avr/NOTICE.md), [Cortex-M and RP2040](arm/NOTICE.md),
[ESP8266js](esp8266/NOTICE.md), [8052](emu8052/NOTICE.md) and
[Musashi](m68k/NOTICE.txt) notices and associated license files with the
modules. See [68000 build details](m68k/README.md).

The [ESP32 modules](esp32/NOTICE.md) use the MIT esp32sim WASM supplier.
See [KIM-1 and Spectrum](computers/README.md) for machine dependencies.
The Z80 and W65C02 disassemblers in computers/ and riscv32-uart.js are
unchanged cw-board files from 480fa501 under its default MPL-2.0 terms.

The [PDP-11 trace](pdp11/NOTICE.md) uses SIMH. The CP/M board uses
cw-board 480fa501 cpm-system.js under MPL-2.0 and the MIT BIOS from
roms/cpm (computers/bios.asm and bios.bin). No CCP or BDOS is bundled.

See [chips/SOURCE.md](chips/SOURCE.md) for the CPC and C64 WASM source and licenses.
