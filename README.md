# Countdown CPU bench

A standalone consumer of `@crispstrobe/cpu-cores` 0.4.x. The CLI and static page share one ES module and need no other npm packages, build tools or network access. Supply the packed tarball locally.

## Run offline

From this directory with modern Node and npm, substitute your tarball path below.

```sh
npm install --offline --ignore-scripts --no-save --no-audit --no-fund /path/to/crispstrobe-cpu-cores-0.4.0.tgz
node smoke.js
node cli.js 8
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the bench](http://127.0.0.1:8000/) in a browser with import maps. The local server exposes the project directory on loopback. Stop it with Ctrl+C. Pick a starting byte from 1 through 255 and press **Run all**. Move the slider to inspect each write in decimal and binary. Steps and cycles are totals for the whole run.

The CLI defaults to 8, prints one JSON array and exits nonzero on invalid input. Each model gets fresh 64 KiB RAM and starts directly at $0200. Two instruction encodings implement the same loop. Each writes the counter to $4000, decrements it and branches until zero. The host stops at $0208 and enforces a limit of 1 + 3 × count instructions.

For 8, expect 25 instructions and writes from 8 through 1 on each core. Both 6502 variants take 73 cycles and the Z80 takes 234. These are guest timings, independent of host speed.

## License

The pilot code is under [MPL-2.0](LICENSE). The CPU package is a separate dependency. This repository contains no CPU implementations or tarballs.
