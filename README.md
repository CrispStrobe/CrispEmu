# CrispEmu

[Run the demo](https://crispstrobe.github.io/CrispEmu/) · [Processor lab](https://crispstrobe.github.io/CrispEmu/lab.html) · [Instruction debugger](https://crispstrobe.github.io/CrispEmu/trace.html) · [CPU ROM runner](https://crispstrobe.github.io/CrispEmu/cpu-cores/demo/) · [386 PC](https://crispstrobe.github.io/CrispEmu/pc-emulator/player/)

Compare a program on **W65C02, NMOS 6502 and Z80**, inspect the instructions that changed a byte, or boot a **functional 80386 AT**. The [53 lab profiles](MACHINES.md) include KIM-1, ZX Spectrum, Searle Z80, a CP/M board, resumable PDP-11 execution, six ESP32 variants, ATmega AVR, STM32, RP2040, ESP8266, 8052, 68000, 8085, CDP1802, 8086, 8088, RV32IMA, 8051, STC devices, a 6809 trainer, six teaching profiles and functional or wired x86 execution. CrispEmu runs in a browser and from the command line. The examples include their own small programs. No OS image or account is required.

Try **Instruction trace → Run** twice, then select step 2. RAM at $4000 goes back from 7 to 8. Choose **Latest** to return to the stopped CPU. In **386 PC**, start the built-in demo and send text over COM1 to see it echoed.

## Downloads

[Portable ZIP](https://github.com/CrispStrobe/CrispEmu/releases/download/preview-0.37.0/CrispEmu-portable.zip) · [Mac Apple silicon (previous 0.2.0)](https://github.com/CrispStrobe/CrispEmu/releases/download/preview-0.2.0/CrispEmu-darwin-arm64.tar.gz) · [Checksums and preview notes](https://github.com/CrispStrobe/CrispEmu/releases/tag/preview-0.37.0)

The portable ZIP needs Node for the CLI or a local web server for the GUI. The Mac preview bundles Node. From its extracted directory, run `./crispemu gui` or `./crispemu countdown 8`. It is a terminal launcher with a browser interface and is unsigned. Use the source or portable build if macOS blocks it.

## Run locally

Download the [source ZIP](https://github.com/CrispStrobe/CrispEmu/archive/refs/heads/main.zip) and extract it, or use Git. With Node.js 22.16 or later, no package installation or build is required.

```sh
git clone https://github.com/CrispStrobe/CrispEmu.git
cd CrispEmu
node crispemu.js gui
```

Open [127.0.0.1:8000](http://127.0.0.1:8000/) and stop the server with Ctrl+C. Use `gui 0` for an available port. Use HTTP so the browser can load modules, workers and WebAssembly. Once downloaded, the workbench can run offline.

The machine library opens the 386, Commodore 64, and Amstrad CPC sessions.
The 386 includes keyboard and serial, CGA color, and 32-bit multiplication
ROMs under **Run example**. Select **PDOS/86 floppy** to boot the public-domain
guest with an AT keyboard adapter for cw-board's MIT BIOS. Its PCOMM prompt
appears after about 90 seconds of guest time. The preset starts at 4×.
CPC and C64 include six runnable BASIC examples.
See the [firmware inventory](firmware/README.md) for sources and guest media.
The display stays central, with boot and playback controls above it.
**Setup** holds firmware and machine configuration, and **Media** holds
disk tools. Open **Tools** from the library for the processor lab,
instruction trace, ROM runner, and countdown.

## CLI

```sh
node crispemu.js countdown 8
node crispemu.js trace --cpu Z80 --memory 4000 --at 2
node crispemu.js rom --help
node crispemu.js pc --demo --guest-ms 8 --serial-in 4:88
```

The first two commands print JSON. The PC command prints `386 demo ready` and echoes `X`. See [PC options](pc-emulator/README.md) for BIOS, disks, keyboard, video capture and experimental WASM execution. Supply your own guest media. The PC player is separate from the 8-bit debugger.

## Commodore 64

Machines offers the CrispC64 player for the original demo, open BASIC,
local PRG or CRT media and quick saves. Choose **floooh/chips** for
CrispBASIC Compact and the writable Drive 8 workflow.

## NES

Choose **NES** in Machines to boot the original demo. Use **Open ROM** to
load a local cartridge. The player runs the pinned MIT-licensed
[CrispNES](https://github.com/CrispStrobe/CrispNES) WebAssembly package.
Start it locally with `node crispemu.js gui`. The complete portable export
includes the same player and cartridge. Open **Debugger** in the NES player
for CPU registers, read-only memory, instruction stepping and a breakpoint.
Use the engine selector for the independent JSNES JavaScript core.

On macOS, with the local GUI server running, run
`swift check-retro-intake.swift http://127.0.0.1:8000/crispc64/web/player.html`
to check BASIC typing, video and state restore in non-activating WebKit.
The same probe accepts the NES player URL, with or without `?engine=jsnes`.

## Handheld firmware

Open **Handheld firmware** on the NES or Commodore 64 machine card. The
micro:bit downloads target BBC micro:bit v2 with the ELECFREAKS EF08282
Arcade shield. Copy the file to the USB drive named MICROBIT to install
the original demo. PyBadge downloads use the UF2 bootloader drive.

Complete exports include the exact firmware images and each supplier's
micro:bit media packer. To package a local cartridge or program, run
`python3 crispnes/firmware/microbit_v2/pack_hex.py game.nes game.hex`
or `python3 crispc64/firmware/microbit_v2/pack_hex.py game.prg game.hex`.
CrispC64 also accepts supported CRT cartridges.

## Processor lab

Open **Processor lab**, choose a processor and press **Run**. Every supplied
program outputs 42 ($2A) or, on the two four-bit targets, 10 ($0A).
The CPU selector shows each program format and its starting address.
Open a binary or edit the example directly. Use **Step** for one processor step, **Reset** to reload
the current bytes, and **Stop** to discard the running worker. The output log
keeps the most recent 64 events. The lab accepts up to 10,000 steps per request.

```sh
node crispemu.js lab --help
node crispemu.js lab --cpu i8085 --hex "3E 25 C6 04 D3 01 76"
node crispemu.js lab --cpu cdp1802
node crispemu.js lab --cpu i8086
node crispemu.js lab --cpu i8088
node crispemu.js lab --cpu rv32
node crispemu.js lab --cpu 8051 --steps 2
node crispemu.js lab --cpu stc15w408as --steps 20
node crispemu.js lab --cpu atmega328p --steps 4
node crispemu.js lab --cpu stm32f030 --steps 8
node crispemu.js lab --cpu stm32g030 --steps 8
node crispemu.js lab --cpu rp2040 --steps 4
node crispemu.js lab --cpu esp8266 --steps 4
node crispemu.js lab --cpu 8052 --steps 2
node crispemu.js lab --cpu m68000 --input 41 --steps 2 --hex "00 20 00 00 00 00 00 08 10 39 00 F0 00 02 13 C0 00 F0 00 02"
node crispemu.js lab --cpu stc89c52 program.bin
```

The 68000 example reads byte $41 from the UART and echoes it. In the GUI, enter two hex digits after Reset to send a byte.

The edited 8085 example outputs 41. The 8051 examples loop after writing P1,
so a step-limit stop is expected. Supported STC selectors are STC12C5A60S2,
STC12C5A16S2, STC15F2K60S2, STC15W408AS, STC89C52 and STC89C52RC.
The two STC89 selectors share the same model. P1 shows latch changes sampled
after each instruction, not a waveform. On 8088, check predicted and fallback
counts before comparing timings. Guest cycles have different meanings across
models. See [machine boundaries](MACHINES.md).

Import `createLab` from `./lab.js`, then use
`const session = await createLab('i8085', Uint8Array.of(0x3e, 42, 0x76))`
and `session.run(10)`. Use a worker for user programs. Browser hosts for
8051 must load `engines/stc/emu8051.js` as a classic script or use the supplied
classic worker. See [lab sources and licenses](engines/NOTICE.md).

### Inspect execution

Open **Debugger** in the lab. Enter up to 16 comma-separated hexadecimal PCs.
**Watch** stops after a live byte changes. Writing the same value does
not trigger a stop. **Refresh** inspects memory without advancing the CPU.
Use Run to stop before the instruction. Run again to execute it and stop on
the next visit. **Last 64 steps** records the PCs visited in order. **Inspect**
shows up to 32 bytes. The result labels the data as live memory or the original
binary file. Peripheral reads never take place just to refresh this view.
AVR uses word PCs and byte addresses for data. On x86 enter IP or EIP.

```sh
node crispemu.js lab --cpu i8085 --break 2,5 --history --memory 0
node crispemu.js lab --cpu i8085 --hex '3E 2A 32 00 20 76' --watch 2000 --memory 2000
node crispemu.js lab --cpu atmega328p --input PB0=1 --hex '03 B1 05 B9 FF CF'
node crispemu.js lab --cpu rv32uart --input 41 --hex 'B7 00 00 10 03 C5 00 00 23 80 A0 00 73 00 10 00'
node crispemu.js lab --cpu pdp11
node crispemu.js lab --cpu pdp11 --disk rl02.img
node crispemu.js lab --cpu esp32c3 --firmware app.bin
node crispemu.js lab --cpu esp32 --firmware reset.elf
node crispemu.js lab --cpu esp32c3 --flash combined.bin
node crispemu.js lab --cpu esp32 --flash --rom reset.elf combined.bin
node crispemu.js lab --cpu pdp11 --disk rl02.img --boot
node crispemu.js lab --cpu atmega2560 --ihex program.hex
node crispemu.js lab --cpu i8085 --hex 'DB 01 D3 02 76' --input IN01=2A
node crispemu.js lab --cpu cdp1802 --hex '34 03 00 7B 00' --input EF1=1
```

The debugger offers next-instruction text on the functional real-mode x86
boards, Z80 machines, MCS-48, CP1, 6507 ROM and captured PDP-11 steps.
ESP32 accepts hex UART0 input and exposes counters and UART events.
Classic ESP32 starts raw LX6 code at 0x40000400 without vendor ROM services.

Use the dedicated firmware picker or `--firmware` for direct image entry.
Classic ESP32 expects a little-endian Xtensa ELF32 ROM containing the reset
entry. C3, C5, C6, P4 and S3 take an ESP application BIN for the selected
chip. Appended SHA-256 checks require localhost or HTTPS in the browser.
For combined flash dumps, use **Combined flash BIN** or `--flash` (up to
16 MiB). Without a ROM, the five newer models start the application at
offset 0x10000. Direct boot does not select OTA partitions or process signed
trailers. For hardware reset entry, attach a matching **Reset ROM ELF**
(up to 4 MiB) after mounting flash. Classic ESP32 requires it. These files
come from you. The simulator supplies no vendor ROM services. The API
uses `{firmware: true, flash: true, rom}` with optional ROM bytes. Raw binaries still use **Open binary**. The API
accepts `{firmware: true}`. Unload returns to the previous raw code. On C3 the lab reports
GPIO output transitions. Run the original [GPIO fixture](tools/esp32-gpio.mjs)
from a source checkout to create a direct application and a separate reset
ROM. The application reads UART input to select GPIO4 or GPIO5. The reset
ROM reads the corresponding selector from SPI flash.

8085 accepts hex input ports 00–FF (`IN01=2A`) and interrupts `TRAP`,
`RST55`, `RST65` and `RST75`. Send an enabled interrupt to wake HLT.
CDP1802 accepts ports 1–7, switch levels (`EF1=1` through `EF4=1`) and
`DMA=2A` to write a byte at R0, increment R0 and wake IDL. Use Reset to
initialize the input field before the first instruction.

Choose **Intel HEX** or `--ihex` on all 19 AVR, 8051, 8052 and STC
profiles. Import validates checksums, byte addresses, extended linear and
segment records, overlap and EOF. Sparse gaps are filled with FF. Nonzero
start records are rejected because execution starts at reset. To import in
a host, pass `loadIntelHex(id, text)` from lab.js to `createLab`.

ATmega accepts a decimal byte with `RX=65` on its first USART or
`RX3=65` on USART3 where present. The model supports one outgoing frame
per port and no 9-bit mode, double buffering or electrical serial pins.

PDP-11/45 buffers up to 256 SIMH steps initially. The GUI, CLI and
`await session.runAsync(300)` can resume from a saved simulator state
for one additional batch of up to 1024 steps per call. Synchronous calls
stop at the buffer boundary. Reset starts over. The RAM 0500 event
uses octal notation. The debugger address controls always use hex.

Mount a raw 10 MiB RL02 image with the PDP-11 disk picker, `--disk`,
or the API option `diskImage`. The built-in disk program clears the volume
check, reads sector zero via RL11 DMA into octal 02000 and copies the first
little-endian word into R0 and RAM 0500. You can also supply your own
program alongside the disk. Media stay read-only across checkpoint restores.
Select **Boot RL0** after mounting a bootable disk, or add `--boot` without
a program. The API uses `createLab('pdp11', null, {diskImage, boot: true})`.
Step from SIMH’s bootstrap at octal 02002 or break at PC 0 to inspect the
handoff after the first four sectors load. The debugger file view shows the
original disk bytes. A synthetic boot sector is tested. The stepping lab keeps RL02 media read-only.

In the lab, select **PDP-11/45**, mount the kit’s raw RL02 disk, enable
**UNIX V7 console**, then press **Boot UNIX V7**. Enter a shell command
and press Enter. Each command runs to completion at the shell prompt.
Choose **Save disk image** to sync the guest filesystem and download a
bootable copy of the modified RL02 disk. Finish any background writes first.
Stop ends the session. Boot again to start from the mounted image. Mount
the saved disk to continue from its filesystem.

The CLI reports elapsed time, SIMH time, output and exit status. Commands
in one invocation share the guest’s working directory and private disk
copy. Supply the original raw image from the
[Media Lab kit](https://github.com/CrispStrobe/brickwright-media-lab/tree/d8b9d8c97f9bb69ef52cdde4b29f76cd256a4dbb/projects/pdp11-unix-v7).
The API exposes `createV7Console(diskImage)` from pdp11.js for a worker
with a wall-clock deadline.

```sh
node crispemu.js v7 --disk unix_v7_rl.dsk --command 'echo hello > /note' --save-disk work.dsk
node crispemu.js v7 --disk work.dsk --command 'cat /note'
node tools/pdp11-v7.mjs /path/to/unix_v7_rl.dsk
```

For repeated bounded execution use `session.advance(1000)` to return the
stop reason and `session.snapshot()` when the host needs updated state.
Use `session.run(100, {breakpoint: '2', memory: '0', history: true})` for
interactive debugging. Run `node tools/compare-lab.mjs` from the checkout
to compare RV32 cached and uncached decoding and snapshot costs. The probe
checks state equality after each round. The CLI accepts `--uncached` for
rv32 and rv32uart. Wired x86 still uses its bus solver.

### Run a computer

* [KIM-1](https://crispstrobe.github.io/CrispEmu/lab.html#kim1) loads raw
  bytes at $0200. Reset and send a port B input before running.
* [Spectrum 48K](https://crispstrobe.github.io/CrispEmu/lab.html#spectrum48)
  and [128K](https://crispstrobe.github.io/CrispEmu/lab.html#spectrum128)
  show the ULA frame and border. Enter held keys such as `caps z`, then
  `release`. Supply your own ROM for a full system.
* [CP/M board](https://crispstrobe.github.io/CrispEmu/lab.html#cpm64k)
  runs the raw demo at $0100 by default. To boot CP/M, select your
  64K CP/M 2.2 CCP+BDOS image (5632 or 5683 bytes), then **Run to A>**.
  Send `DIR` and `LAB`. The current binary becomes LAB.COM on drive A.
  The supplied demo prints an asterisk. Use **Save disk** before resetting
  or leaving. Reopen the 256256-byte disk instead of supplying a new program.
  Reset restores the initial disk. The CLI refuses to overwrite an existing
  file. API clients can pass `diskImage` and export with `session.saveDisk()`.
  The BIOS is included. The operating system is supplied separately.

```sh
node crispemu.js lab --cpu cpm64k --system cpm22-64k.bin --prompt --input DIR --input LAB --save-disk work.dsk
node crispemu.js lab --cpu cpm64k --disk work.dsk --prompt --input DIR
```

Crispwright and CrispEmu use the cw-board Z80 and CP/M runtime. To verify
the pinned modules and exchange a live drive between the apps, run
`node tools/check-shared-cpm.mjs /path/to/crispwright /path/to/cw-board`.
Use a Crispwright checkout with its locked dependencies installed. The
probe assembles a Z80 program, starts it through the Code launch handler,
sends a Controller key, hits an address breakpoint and reopens the disk in
both apps. Pass an extracted portable release as the optional third path.

Each prompt request runs at most 500,000 steps in chunks of 10,000,
checking for a line ending at the drive A prompt. Interactive programs
that wait at another prompt can use ordinary Run and Step.

### CPC 6128 and C64

Open **Commodore 64** or **Amstrad CPC 6128** from the machine library and
click **Boot**. Bundled firmware starts CrispBASIC Compact offline. Choose
an item in **Examples** when BASIC is ready or click the screen and type
`PRINT 6*7`. The [firmware inventory](firmware/README.md) records where the
binaries come from and which licenses apply.

To use your own ROMs, choose **Use local ROM files** in **Setup**. The CPC
takes 16 KiB OS and BASIC ROMs plus optional AMSDOS and upper ROM slots 1
and 7. The C64 takes 8 KiB KERNAL and BASIC ROMs and a 4 KiB character ROM.
For the bundled firmware in the CLI, run `node crispemu.js retro --machine c64`
or choose `cpc6128`.

CPC can mount, swap and eject a DSK on drive A while running. Use firmware
with a suitable disk interface to issue disk commands. Use **Save DSK** to
download the drive’s current image once disk activity has finished. The
player and CrispWright use the same pinned Chips drive A adapter.

On C64, mount a PRG and click **Load PRG** after the ready prompt, then use
RUN or SYS as appropriate. Under **Browse D64**, select a 35-, 40- or
42-track disk image and choose a closed PRG from its directory. Extract it
or load it after the C64 reaches the ready prompt. To access the disk from
BASIC, click **Mount as drive 8** and enter `LOAD"filename",8` followed by
`RUN` for a BASIC program. Use `LOAD"$",8` and `LIST` to see the disk
catalog, including sequential and other file types. Use `LOAD"$0:T*",8`
to select names beginning with T, or `LOAD"$0:*=S",8` for sequential files.
A consistent standard 35-track map supplies the free-block count.
Use `VERIFY"filename",8` to compare a file with RAM without
replacing the bytes. The CLI reports a completed comparison as
`drive8.verified`. Drive 8 uses the standard KERNAL LOAD and VERIFY entry
and vector. D64 images mount read-only by default. Choose **Create blank
D64** or **Make writable copy**, enter `SAVE"filename",8` from BASIC, and
use **Download D64** to keep the result. Writable copies support standard
35-track images with closed PRG, SEQ and USR entries and a consistent
allocation map. The original image is preserved. Use `0:NAME` with
`LOAD`, `VERIFY` or `SAVE` to specify drive 0 explicitly. Use
`SAVE"@0:NAME",8` to replace an unlocked PRG on the working copy. A
failed replacement preserves the previous file.
Open a closed file with `OPEN 2,8,2,"NOTES,S,R"`, then use
`GET#2` or `INPUT#2` in a BASIC program and finish with `CLOSE 2`.
Specify `S` for SEQ, `P` for PRG or `U` for USR. Without a type, the drive
uses the first matching supported file. A PRG opened this way includes
its two load-address bytes. On a writable disk, `OPEN 2,8,2,"NOTES,S,W"`
and `PRINT#2` create a SEQ file. Use `U` for USR or `P` for PRG. For PRG
output, supply the low and high load-address bytes first, then the payload.
Suppress the automatic carriage return with a trailing semicolon when
writing binary bytes with `PRINT#`.
Use `OPEN 2,8,2,"0:NOTES,A"` to append or `OPEN 2,8,2,"@0:NOTES,S,W"`
to replace an unlocked SEQ file. Use `,U,A` and `,U,W` for USR append
and replacement, or `,P,A` and `,P,W` for PRG. Append keeps the existing
load address on PRG files. `CLOSE 2` commits the data. A second writer
to the same filename is refused while the first channel is open. Closing
the DOS command channel closes the other drive 8 channels and commits
valid pending writes. Unclosed output is discarded when the drive is
unmounted or the machine stops. Use `OPEN 15,8,15` to read disk status with
`INPUT#15,E,M$,T,S`. On a writable copy, `PRINT#15,"R0:NEW=OLD"` renames an
unlocked file when data channels are closed. `I0` initializes the drive
and `UJ` resets its status. On writable media with data channels closed,
`C0:NEW=OLD` copies one file and `C0:NEW=FIRST,SECOND` joins up to four
closed SEQ or USR files of the same type in order. `S0:PATTERN,OTHER`
scratches matching unlocked files. `N0:TITLE,ID` formats the working image.
Omit the ID to clear the directory and allocation map while keeping the
existing ID and the bytes in the newly free data sectors. Scratch status
reports the number of distinct files removed. `V0` or `VALIDATE` frees
allocated blocks that belong to neither a file nor the directory on a
supported writable D64. This also frees manually reserved blocks. The
imported image stays intact. For read-only sector access, open channel 2
with `OPEN 2,8,2,"#"`, open the DOS command channel, and send
`PRINT#15,"U1:2 0 18 0"` to read track 18 sector 0. `PRINT#15,"B-P:2,144"`
positions the buffer at byte 144 for `GET#2`. Physical IEC and raw sector
writes remain pending. The reader checks error maps for the directory
and selected file on read-only images. See the
[VICE D64 format reference](https://vice-emu.sourceforge.io/vice_17.html).

Click the screen to send keys, or send a whole line from the input field.
The player runs at PAL timing and supports pause, resume and full screen.
Select **Enable sound** to hear the CPC PSG or C64 SID. Select a joystick
under **Screen keys** to use the arrow keys and Space, or use the on-screen
joystick buttons. The CPC offers one port and the C64 offers two.

```sh
node crispemu.js retro --machine cpc6128 --os os.rom --basic basic.rom --amsdos amsdos.rom --disk drive.dsk --save-disk copy.dsk
node crispemu.js retro --d64 programs.d64 --list-d64
node crispemu.js retro --d64 programs.d64 --entry 1 --extract-prg example.prg
node crispemu.js retro --machine c64 --os kernal.bin --basic basic.bin --chars chargen.bin --d64 programs.d64 --entry 1 --type $'run\n'
node crispemu.js retro --machine c64 --os kernal.bin --basic basic.bin --chars chargen.bin --drive8 programs.d64 --type $'load"$",8\nlist\n'
node crispemu.js retro --machine c64 --os kernal.bin --basic basic.bin --chars chargen.bin --new-d64 WORK --save-d64 work.d64 --type $'10 PRINT 42\nSAVE"START",8\n'
node crispemu.js retro --machine c64 --os kernal.bin --basic basic.bin --chars chargen.bin --copy-d64 work.d64 --save-d64 work-copy.d64 --type $'10 PRINT 43\nSAVE"SECOND",8\n'
```

The CLI reports the PC, frame dimensions, frame digest and requested bytes.
The API in retro.js exposes bounded PAL frame execution, key input and
CPC disk export with `session.saveDisk()`.

## Countdown

Choose a starting byte from 1 through 255 and press **Run all**. Move the slider to inspect each write in decimal and binary.
The CLI defaults to 8, prints one JSON array and exits nonzero on invalid input. Each model gets fresh 64 KiB RAM and starts directly at $0200. Two instruction encodings implement the same loop. Each writes the counter to $4000, decrements it and branches until zero. The host stops at $0208 and enforces a limit of 1 + 3 × count instructions.

For 8, expect 25 instructions and writes from 8 through 1 on each core. Both 6502 variants take 73 cycles and the Z80 takes 234. These are guest timings, independent of host speed.

## Trace a program

Open **Instruction trace**, choose a CPU and load a raw binary or paste hex
bytes. Load and Start are hexadecimal, with Start defaulting to Load.
The flat 64 KiB memory has no mapped devices. Choose Example after changing
the CPU to replace the current bytes with the matching countdown program.

- **Run** stops before the breakpoint or after a write to the watch address.
  Clear either field to disable that stop. **Step** crosses a breakpoint.
- **Reset** restores the original memory and registers. Editing the bytes,
  addresses or CPU also starts a fresh session. The limit is per run.
- **Save trace** exports a JSON snapshot with the last 64 instructions,
  opcodes, cycle deltas, and memory writes including old and new values.
  It includes the selected RAM view.
- Select a step number or move the slider to inspect the 64-byte block
  containing the watched address, program counter or a fixed address.
  The view highlights writes at the selected step. You can inspect the last
  64 instructions and the state immediately before them. Registers, flags and
  cycle totals follow the selection. Green highlights show changes since the
  previous retained step. Use **−1** and **+1** to browse the history or
  **Latest** to return. **Run** and **Step** always resume from the live CPU.
- **Follow stack pointer** shows the address held in SP. On both 6502 models
  the inspector includes the page-one offset, so S of FD points to $01FD.

The CLI uses the same engine. Omitting the file selects a demo.

```sh
node trace-cli.js --cpu W65C02 --watch 4000
node trace-cli.js --cpu W65C02 --memory 4000 --at 2
node trace-cli.js --cpu NMOS6502 --break 0208
node trace-cli.js --cpu Z80 --at 24
node trace-cli.js --cpu Z80 --load 8000 --steps 200 program.bin
```

The example writes 8 at $4000 on the second instruction. The NMOS example
loops at $0208. The W65C02 and Z80 examples halt after the last write.

Use `--memory HEX` to include a block in the JSON output. The optional
`--at` takes a decimal step within the retained history. In the second
example, `memory.bytes[0]` is 8 at step 2 even though execution has halted.
With or without a memory block, `selected` contains the inspected registers,
flags, stack address, changes and cumulative cycles. Top-level registers and
cycles always describe the final execution state. The same inspection is
available to embedders through `session.stateAt(step)`.

## Embed or vendor

```js
import {createTrace, examples, parseBytes} from './trace.js'

const cpu = createTrace({model: 'Z80', bytes: parseBytes(examples.Z80)})
cpu.run(100, {watch: '4000'})
console.log(cpu.stateAt(), cpu.memory('4000').bytes[0])
```

For custom buses, import the [CPU cores](cpu-cores/README.md) directly from `./cpu-cores/index.js`. For the complete PC, use the [worker API](pc-emulator/README.md). To export only the workbench and 8-bit cores, run `node vendor.js ../cpu-bench`. Add `pc-emulator` as a second argument to include the PC and the processor lab. The destination must be new. The exporter checks both pinned inventories and emits SHA256SUMS.

## Compare functional and wired x86

In **Processor lab**, select **80386DX · wired** and click **Run**.
The board reads its reset vector at $FFFFFFF0 and jumps to F000:0100.
The program stores 42 at $0500, reads it back and halts. Scroll through
**Completed transfers** to see the addresses, widths and available values.
Try the same program on **Harris 80C286 · wired boot CPU**. Its reset
fetch is at $FFFFF0.

- Enable **Open RAM D0** and run again. The disconnected data pin raises
  a floating-wire fault before the guest can read the stored value.
- Clear that switch, set **Hold READY inactive** to 12 and run again.
  The trace reports waits on the initial fetch. The value stays 42.
- Choose **Single bus ticks** to advance one 286 clock or 386DX phase
  per step. Otherwise a step advances to instruction retirement.
- Switch between the compiled and reference circuit solvers to compare
  the same wiring. Changing settings resets the session.

The functional 286 and 386 profiles start at 0000:0000 in flat 1 MiB
RAM and report the byte written at $0500. Wired profiles report the read
at that address. They place short programs at F000:0100 in a ROM with
a reset jump. An exact 64 KiB ROM supplies its own reset vector.
The Harris profile is an experimental real-mode boot subset. For a
complete functional PC and disk boot use **386 PC**.

```sh
node crispemu.js lab --cpu i80286
node crispemu.js lab --cpu i80386
node crispemu.js lab --cpu harris286 --solver reference --hold 12
node crispemu.js lab --cpu i80386dx --phase --steps 100
node crispemu.js lab --cpu i80386dx --disconnect
```

The last command deliberately exits with a fault. The session API takes
a third options argument, for example `{solver: 'compiled', phase: true,
disconnect: false, hold: 12}`. The trace retains up to 64 completed
transfers. Tick counts start after board initialization.

## MC6809 serial example

Select **MC6809 trainer**, replace the program with
`B6 A0 01 B7 A0 01 20 F8`, set the limit to 3 and click **Reset**.
Send the hexadecimal byte `41`, then `42`. Each three-instruction loop
reads the MC6850, writes the byte back and branches. The command-line
equivalent for the first byte is

```sh
node crispemu.js lab --cpu m6809 --steps 3 --input 41 --hex "B6 A0 01 B7 A0 01 20 F8"
```

## Trainer examples

Choose **CARDIAC** and replace its example with these three lines.

```text
004
504
900
```

Press **Run**, enter a signed decimal card and choose **Send and continue**.
The machine stores the card in cell 04, prints it and halts. Save the text
as `cards.txt` to try the same program in the CLI.

```sh
node crispemu.js lab --cpu cardiac --listing cards.txt --input=-37
node crispemu.js lab --cpu microtronic --hex "0F F0 0F E0 0F 00" --input B
node crispemu.js lab --cpu mcs48
node crispemu.js lab --cpu cp1
node crispemu.js lab --cpu sbc6507
node crispemu.js lab --cpu tms1600
```

For Microtronic enter `FF0 FE0 F00` in the GUI to echo a keypad digit.
Use **Open listing** for a text file. Both listing readers support
addresses and comments. The CLI accepts repeated `--input` arguments.
In the session API call `session.input(value)` when the result is
`waiting`, then call `session.run()` to continue. Binary and hex word
images use two bytes per word, high byte first. CARDIAC starts at 01
and uses signed words. Microtronic starts at 00 and uses 12-bit words.

## Shared engines with CrispWright

Both applications use cw-board and emu8051-stc. CrispWright owns its
circuit, Controller and debugger sessions. CrispEmu provides a standalone
CLI and GUI. [CrispWright PR #3088](https://github.com/CrispStrobe/crispwright/pull/3088)
keeps the standalone players out of the application bundle.

Check the trainer sources against the pinned cw-board commit with
`node tools/check-trainers.mjs /path/to/cw-board`. Only the R6507 import
path changes so the 6507 SBC shares the packaged W65C02 core.
Run `python3 tools/board-sources.py /path/to/cw-board` to verify the
additional 6809 and wired x86 modules. The script compares the pinned
Git objects without modifying the checkout. It reuses 16 identical modules
from the PC package. The optional `--write` flag refreshes the projection.
Review the changes, notices and pinned engine inventory before shipping.

Check adapter provenance with
`python3 tools/check-adapters.py /path/to/cw-board /path/to/crispwright /path/to/gui/node_modules --esp32sim /path/to/esp32sim`.
It compares the local supplier revisions and dependencies without installing
or executing them. The PC package includes the missing compactflash.js
dependency of z80-machine.js from the same cw-board revision.

## Builds and tests

Run `npm --offline test` from the checkout. On macOS, with the GUI server running, `swift check-webkit.swift http://127.0.0.1:8000/` exercises a windowless WebKit session.

To check a portable bundle with the open C64 ROMs, run
`node tools/check-c64-drive8.mjs PORTABLE_DIRECTORY C64_ROM_DIRECTORY`
from the checkout. The probe creates its own disk and checks guest LOAD,
VERIFY and missing-file handling.

The [build workflow](.github/workflows/release.yml) is manual or triggered by a version tag. It builds a portable ZIP and cross-compiles a small Go launcher. Each desktop archive contains the emulator source and a matching Node runtime. Extract the entire folder and run `./crispemu gui` or `.\\crispemu.exe gui` on Windows. The GUI uses your browser. The desktop packages are unsigned. The JS cores run on Node, and the optional 386 WASM modules ship with their C sources.

| Build target | Architectures |
| --- | --- |
| macOS | Apple silicon, Intel x64 |
| Windows | x64, ARM64 |
| Linux | x64, ARM64, ppc64le, s390x, x64 musl |
| Portable | Browser or Node.js with the source files |

Cross-compilation alone does not establish runtime compatibility. The workflow includes a Linux x64 smoke test. The Apple silicon preview passed CLI and windowless WebKit checks. Other architectures need native qualification, especially big-endian s390x. For a local build use Python 3.11+, Go 1.25, curl and Node on macOS or Linux. Run `python3 tools/release.py --target darwin-arm64` with no existing dist directory. Omit the target for all archives. Runtime downloads are pinned in [node-sums.txt](tools/node-sums.txt).

## Scope and licenses

See [supported machines and expansion plan](MACHINES.md). CrispEmu is an independent consumer of [cw-board at 803521f5](https://github.com/CrispStrobe/cw-board/commit/803521f57f8afc0df9914810d8ebcf356425d839). Fixes to the cores belong upstream.

The workbench uses [MPL-2.0](LICENSE). The vendored [CPU 0.4.1](cpu-cores/NOTICE.md) and [PC 0.36.12](pc-emulator/NOTICE.md) packages retain their MPL and MIT texts and file-specific notices. Keep these with redistributed copies. Desktop builds include the Go and Node runtime license texts.
