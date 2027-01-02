# What can run in CrispEmu?

The current distribution uses two [cw-board packages](https://github.com/CrispStrobe/cw-board/tree/803521f57f8afc0df9914810d8ebcf356425d839/packages).
The PC package adds the Z80 CompactFlash dependency from that same revision.
A chip instruction set, a complete computer and an execution mode are separate promises.

| Available now | Interface | Boundary |
| --- | --- | --- |
| W65C02, NMOS 6502, Z80 | CPU callbacks, ROM CLI and player, instruction trace | Flat RAM in the debugger. NMOS targets documented instructions. Z80 steps instructions. |
| 80386 AT | PC worker, PC CLI and player | Functional devices, built-in demo and user media. Experimental WASM acceleration is an execution option. |
| NES | Cartridge player | CrispNES WASM and JSNES JavaScript with an original demo and local cartridges. CrispNES provides the CPU debugger and portable save states. |
| CrispC64 | Cartridge and program player | Open BASIC, MIT demo, local PRG and CRT, keyboard, joystick, SID audio, and save states. |
| 8085 | Processor lab, CLI and session API | Instruction execution with local address latch, input ports and TRAP/RST interrupt injection. |
| RCA CDP1802 | Processor lab, CLI and session API | 64 KiB, INP and OUT ports, EF1–4, Q, IDL and DMA input. |
| 8086 and 8088 | Processor lab, CLI and session API | Real-mode raw programs on two functional boards. 8088 adds estimated timings with fallback counts. |
| KIM-1 | Lab, CLI, session | Teaching monitor, NMOS 6502, 512-byte user program at $0200, PA/PB and display. |
| ZX Spectrum 48K and 128K | Lab, CLI, session | ULA frames, keys, border and 128K banking. Raw ROMs supplied by user. |
| Searle Z80 | Lab, CLI, session | 8 KiB ROM and MC6850 ACIA. |
| Z80 CP/M 64K | Lab, CLI, session | Raw transient program or real CP/M 2.2 with external system image. Save and remount a full drive A image between sessions. |
| ESP32 classic, C3, C5, C6, P4, S3 | Lab, CLI, session | Raw code, classic Xtensa ROM ELF or chip-specific ESP application BIN, counters and bidirectional UART0. C3 reports GPIO output edges. Combined flash and user ELF reset entry. The backend exposes cycle budgets without PC or interactive registers. |
| Amstrad CPC 6128 | CPC and C64 player, CLI and session | Open CPC firmware and CrispBASIC Compact, local ROM sets, CPC DSK drive A with swap and eject, video, keyboard, joystick and PSG audio. Export the mounted DSK with completed sector writes. |
| Commodore 64 | CPC and C64 player, CLI and session | Independent KERNAL and CrispBASIC Compact, local ROM sets, PRG loading, D64 extraction and guest drive 8 with filtered directory listings, LOAD and VERIFY, and SAVE and PRG replacement on writable D64s, typed PRG/SEQ/USR reads, writes, append and replacement, and DOS status, rename, copy and concatenation, multi-pattern scratch, quick/full format, allocation validation, command-channel close and direct sector reads, video, keyboard, two joystick ports and SID audio. |
| PDP-11/45 | Lab, CLI, session | Resumable SIMH execution in bounded batches with registers and one RAM probe. Read-only RL02 sector access via RL11 DMA. Optional SIMH RL0 bootstrap with tested sector handoff. UNIX V7 browser and CLI consoles boot user media resume shell commands from checkpoints, and export a synced disk image. |
| RV32IMAC UART | Lab, CLI, session | NS16550A register model at $10000000 with machine external interrupt, serial input and output. |
| RV32IMA | Processor lab, CLI and session API | 64 KiB RAM and byte output at $10000000. No Linux boot profile. |
| 8051 and STC12, STC15, STC89 | Processor lab, CLI and session API | WASM, P1 latch changes, instruction stepping. STC89C52 and STC89C52RC share part ID 2. |
| ATmega48, 88, 168, 328P, 16U4, 32U4, 640, 1280, 1281, 2560, 2561 | Lab, CLI, session | AVR8js, little-endian flash up to the part limit (256 KiB for 2560), word PC, SRAM, GPIO latch events. Driven inputs and USART interrupts on all eleven. Timers 0–2, INT0/1 and pin-change interrupts on 48, 88, 168 and 328P. U4 timers 0, 1, 3 and INT0–3/6. Larger Mega timers 0–5 and INT0–7. Both have PORTB pin-change interrupts. Large Mega also supports PE0 and, where bonded, PJ0–6 and PK0–7. No USB. |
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
| Intel 8085 and RCA CDP1802 | Add wired inputs and a front panel. |
| Intel 8086 and 8088 | Add reset-vector firmware, CGA text and keyboard input. Validate the 8088 bus and timing separately. |
| Harris 80C286 | Extend the boot subset and qualify protected-mode transitions separately. |
| 386DX wired | Extend transfer comparisons to peripherals, interrupts and compiled native kernels. |
| 8051 and STC variants | Test timers, UART and GPIO edges per part before exposing peripheral wiring. |
| AVR, RP2040, STM32, ESP8266 | Test timer interrupts, serial receive and external pin transitions against independent traces. Add a firmware loader only for verified image formats. |
| RV32 | Qualify interrupt handlers, virtual disks and a separate Linux machine. |
| MCS-48 / 8049, TMS1600, CARDIAC | Add CP1 keypad and front panel display, validate the native Microtronic monitor and connect external CARDIAC I/O. |
| 6809 and 68k | Check interrupt entry, STOP wakeup, bus errors and exception frames against independent traces. |
| KIM-1, Spectrum, CP/M | Add keypad interaction, tape and snapshot import, persistent RAM disks for other boards and optional VDP output. |
| ESP32 | Qualify ROM services, expose PC and register access upstream and test GPIO and interrupt delivery. |
| PDP-11, CPC and C64 | Qualify C64 drive emulation. Keep original manufacturer firmware and guest disks user-supplied. |
| MakeCode Arcade | Separate game runtime or board profile. Require a reproducible build, working screen, buttons, sound and restart. It is not a CPU instruction set. |

## Admission checks

1. Preserve the supplier source, version, inventory and license notices.
2. Run an original fixture through the API, CLI and browser with no sibling checkout.
3. Check expected output, timing bounds, invalid input, stop, restart and media handling.
4. For a wired target, demonstrate that changing a physical connection affects execution. A functional memory shortcut cannot stand in for an open bus.
5. Label support per target and publish the limits with its tests.
