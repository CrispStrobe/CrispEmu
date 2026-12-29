# Countdown CPU bench

A standalone consumer of `@crispstrobe/cpu-cores` 0.4.1. The CLI and static page share one ES module and need no other npm packages, build tools or network access. Supply the packed tarball locally.

## Run offline

From this directory with modern Node and npm, substitute your tarball path below.

```sh
npm install --offline --ignore-scripts --no-save --no-audit --no-fund /path/to/crispstrobe-cpu-cores-0.4.1.tgz
node smoke.js
node cli.js 8
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the bench](http://127.0.0.1:8000/) in a browser with import maps. The local server exposes the project directory on loopback. Stop it with Ctrl+C. Pick a starting byte from 1 through 255 and press **Run all**. Move the slider to inspect each write in decimal and binary. Steps and cycles are totals for the whole run.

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

## Export a standalone folder

Use the CPU 0.4.1 and optional functional PC 0.36.12 archives built from
[cw-board 803521f5](https://github.com/CrispStrobe/cw-board/commit/803521f57f8afc0df9914810d8ebcf356425d839).
The exporter checks pinned inventories before writing. It refuses to overwrite
an existing directory and copies only listed supplier files. The exported
folder includes source, licenses, command-line tools and a browser entry point.
It requires no package installation after relocation. The CLI needs Node 22+
and the GUI needs an HTTP server that serves ES modules and WASM locally.

For the CPU bench and ROM runner alone use `node vendor.js ../cpu-bench`.
For both players use the unpacked PC package directory as well.

```sh
export CW_PORTABLE_PC_PACKAGE=/absolute/path/to/pc-emulator
npm test
node vendor.js ../complete-bench "$CW_PORTABLE_PC_PACKAGE"
cd ../complete-bench
node cli.js 8
node pc-emulator/scripts/pc-run.mjs --demo --guest-ms 8 --serial-in 4:88
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the exported bench](http://127.0.0.1:8000/) to use the linked players.
On macOS, run `swift check-webkit.swift http://127.0.0.1:8000/` from the pilot
checkout in another terminal for a windowless GUI check. This exercises
the countdown, ROM demos, memory inspection and reset, plus PC serial echo
and pause if the PC is included. Stop the local server with Ctrl+C.

## License

The pilot code is under [MPL-2.0](LICENSE). The CPU package is a separate dependency. This repository contains no CPU implementations or tarballs.
