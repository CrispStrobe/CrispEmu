# What can run in CrispEmu?

The current distribution uses two unmodified [cw-board packages](https://github.com/CrispStrobe/cw-board/tree/803521f57f8afc0df9914810d8ebcf356425d839/packages).
A chip instruction set, a complete computer and an execution mode are separate promises.

| Available now | Interface | Boundary |
| --- | --- | --- |
| W65C02, NMOS 6502, Z80 | CPU callbacks, ROM CLI and player, instruction trace | Flat RAM in the debugger. NMOS targets documented instructions. Z80 steps instructions. |
| 80386 AT | PC worker, PC CLI and player | Functional devices, built-in demo and user media. Experimental WASM acceleration is an execution option. |

## Candidates from CrispWright

These are integration candidates. No entry below is a working CrispEmu target yet.
The [board source](https://github.com/CrispStrobe/cw-board/tree/480fa501/src) contains the following starting points.

| Family | First independently testable deliverable |
| --- | --- |
| Intel 8085 and RCA CDP1802 | Add each to the ROM runner with a port loopback, interrupt and halt test. Start with i8085.js and cdp1802.js. |
| Intel 8086 and 8088 | Extract the functional machine, segment addressing and port bus. Check BIOS reset, CGA text and keyboard input. Validate the 8088 bus and timing separately. |
| Harris 80C286 | Keep the experimental boot CPU and protected-mode work distinct. Test reset, real-mode RAM, READY waits and a disconnected data pin. |
| 386DX wired | Expose the circuit bus separately from the functional AT. Compare clock stepping and accelerated wired transfers against the same pin traces and broken connections. |
| 8051 and STC variants | Package the emu8051-stc WASM dependency and its adapter. Pin each device profile and test timers, UART and GPIO edges. Mark polling fallback explicitly. |
| AVR, RP2040, STM32, ESP8266 | Keep their external engines separate. Verify peripheral access and license provenance per adapter before offering a download. |
| RV32 | Start with a bounded bare-metal UART program. Add interrupts, virtual disks and Linux only at machine level. |
| MCS-48 / 8049, TMS1600, CARDIAC | Separate the chip and teaching-machine APIs. Test CP1 keypad and display, Microtronic program I/O and CARDIAC cards without bundling unreviewed ROMs. |
| 6507, 6809 and 68k | Assess the 6507 machine, 6809 trainer and 68k adapter individually. Check reset vectors, device access and upstream terms. |
| KIM-1, Spectrum, CP/M | Add profiles around the 6502 and Z80 cores with monitor, display and keyboard or serial tests. Keep media optional. |
| MakeCode Arcade | Separate game runtime or board profile. Require a reproducible build, working screen, buttons, sound and restart. It is not a CPU instruction set. |

## Admission checks

1. Preserve the supplier source, version, inventory and license notices.
2. Run an original fixture through the API, CLI and browser with no sibling checkout.
3. Check expected output, timing bounds, invalid input, stop, restart and media handling.
4. For a wired target, demonstrate that changing a physical connection affects execution. A functional memory shortcut cannot stand in for an open bus.
5. Label support per target and publish the limits with its tests.
