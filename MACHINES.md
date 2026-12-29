# What can run in CrispEmu?

The current distribution uses two unmodified [cw-board packages](https://github.com/CrispStrobe/cw-board/tree/803521f57f8afc0df9914810d8ebcf356425d839/packages).
A chip instruction set, a complete computer and an execution mode are separate promises.

| Available now | Interface | Boundary |
| --- | --- | --- |
| W65C02, NMOS 6502, Z80 | CPU callbacks, ROM CLI and player, instruction trace | Flat RAM in the debugger. NMOS targets documented instructions. Z80 steps instructions. |
| 80386 AT | PC worker, PC CLI and player | Functional devices, built-in demo and user media. Experimental WASM acceleration is an execution option. |
| 8085 | Processor lab, CLI and session API | Instruction execution with local address latch and I/O bus. |
| RCA CDP1802 | Processor lab, CLI and session API | 64 KiB, OUT ports, Q and IDL. |
| 8086 and 8088 | Processor lab, CLI and session API | Real-mode raw programs on two functional boards. 8088 adds estimated timings with fallback counts. |
| RV32IMA | Processor lab, CLI and session API | 64 KiB RAM and byte output at $10000000. No Linux boot profile. |
| 8051 and STC12, STC15, STC89 | Processor lab, CLI and session API | WASM, P1 latch changes, instruction stepping. STC89C52 and STC89C52RC share part ID 2. |
| ATmega48, 88, 168, 328P, 32U4, 2560 | Lab, CLI, session | AVR8js, little-endian flash up to the part limit (256 KiB for 2560), word PC, SRAM, GPIO latch events. No timer or USB models enabled. |
| STM32F030, STM32G030 | Lab, CLI, session | Start with SP and reset vectors at $08000000. RCC-gated GPIO and USART1 TX. Timing estimates. |
| RP2040 | Lab, CLI, session | Single Thumb core in SRAM at $20000000, SIO output latch. No boot ROM, second core or UF2 loader. |
| ESP8266 | Lab, CLI, session | LX106 raw IRAM at $40100000, 32 KiB loader, GPIO_OUT changes and UART0 TX callback. Instruction ticks. No ROM or Wi-Fi firmware. |
| 8052 | Lab, CLI, session | 64 KiB program, mirrored 32 KiB XDATA, P1 and UART TX. Timer 2 unqualified. |
| Motorola 68000 | Lab, CLI, session | Big-endian reset vectors at zero, up to 64 KiB ROM, UART at $F00002. Reset consumes 40 cycles. STOP may consume idle steps until the limit. |
| MC6809 trainer | Lab, CLI, session | Trainer opcode subset with MC6850 serial I/O, 32 KiB RAM and 4 KiB ROM at $F000. |
| 80286 and 80386 functional | Lab, CLI, session | Raw programs start in real mode with 1 MiB RAM. These profiles exercise the CPU cores without PC peripherals. |
| Harris 80C286 wired | Lab, CLI, session | Real-mode boot subset, RAM and ROM wiring, instruction or clock stepping. |
| 80386DX wired | Lab, CLI, session | Reset ROM, four RAM lanes, instruction or phase stepping. Both wired profiles expose the reference and compiled solvers, READY delays and a D0 fault switch. |
| Intel MCS-48 | Lab, CLI, session | 8049 core, 4 KiB address space, P1/P2 latch changes. |
| Kosmos CP1 | Lab, CLI, session | 8049 firmware with 8155 and segment masks. Short images pad to 2048 bytes with $FF. Supply your own firmware to run a monitor. |
| 6507 SBC | Lab, CLI, session | 6532 RIOT and a 13-bit address mask around W65C02. CMOS instruction behavior. ROMs shorter than 4 KiB start at $1000. |
| TMS1600 | Lab, CLI, session | Up to 64 opcodes in LFSR execution order or a 4096-byte physical ROM. Identity output PLA and K held low. |
| Busch Microtronic 2090 | Lab, CLI, session | Behavioral model with key input, display and four-bit output. Independent of the TMS1600 profile. |
| CARDIAC | Lab, CLI, session | Decimal word listings, card input and output, signed accumulator and halt. |

## Next integrations from CrispWright

The [board source](https://github.com/CrispStrobe/cw-board/tree/480fa501/src) contains the following starting points.

| Family | Further qualification |
| --- | --- |
| Intel 8085 and RCA CDP1802 | Add interrupt injection, wired inputs and a front panel. |
| Intel 8086 and 8088 | Add reset-vector firmware, CGA text and keyboard input. Validate the 8088 bus and timing separately. |
| Harris 80C286 | Extend the boot subset and qualify protected-mode transitions separately. |
| 386DX wired | Extend transfer comparisons to peripherals, interrupts and compiled native kernels. |
| 8051 and STC variants | Test timers, UART and GPIO edges per part before exposing peripheral wiring. |
| AVR, RP2040, STM32, ESP8266 | Test timer interrupts, serial receive and external pin transitions against independent traces. Add a firmware loader only for verified image formats. |
| RV32 | Add a UART, interrupts, virtual disks and a separate Linux machine. |
| MCS-48 / 8049, TMS1600, CARDIAC | Add CP1 keypad and front panel display, validate the native Microtronic monitor and connect external CARDIAC I/O. |
| 6809 and 68k | Check interrupt entry, STOP wakeup, bus errors and exception frames against independent traces. |
| KIM-1, Spectrum, CP/M | Add profiles around the 6502 and Z80 cores with monitor, display and keyboard or serial tests. Keep media optional. |
| ESP32 LX6, S3, C3 and C6 | Qualify each supplier separately with reset, GPIO, UART and interrupt tests. A shared architecture alone does not establish support. |
| PDP-11, CPC and C64 | Separate machine packages with media selection, boot tests, input and restart. Keep ROMs and disks out of the default bundle. |
| MakeCode Arcade | Separate game runtime or board profile. Require a reproducible build, working screen, buttons, sound and restart. It is not a CPU instruction set. |

## Admission checks

1. Preserve the supplier source, version, inventory and license notices.
2. Run an original fixture through the API, CLI and browser with no sibling checkout.
3. Check expected output, timing bounds, invalid input, stop, restart and media handling.
4. For a wired target, demonstrate that changing a physical connection affects execution. A functional memory shortcut cannot stand in for an open bus.
5. Label support per target and publish the limits with its tests.
