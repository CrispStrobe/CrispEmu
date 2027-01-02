# PDOS/86 for the 386 AT

- `flop360.img` is the [Media Lab copy of the publisher's 360 KiB floppy](https://github.com/CrispStrobe/brickwright-media-lab/tree/4b260041fcaf2ecddf9416d62c9e61352452c188/projects/pdos86). The floppy's README and the [pinned PDOS source notice](https://github.com/pdos-project/pdos/blob/0fe81209e78d022b40301f86f97c7f4d3e406d0a/readme.txt) dedicate the work to the public domain.
- `at-bios.rom` adapts the MIT-licensed cw-board XT BIOS with a small reset shim that enables keyboard IRQ1 on the AT's 8042 controller. It then jumps to the original BIOS reset entry. See the [upstream assembly](https://github.com/CrispStrobe/cw-board/blob/a7921f68fb21aeebd2a8cc8bee2b57b51d5ea77e/rom/bios.asm), [CrispWright provenance](https://github.com/CrispStrobe/brickwright/blob/e98e9232f3/overlay/scratch-gui/static/roms/i8086-bios.provenance.json), and [license](../LICENSE). The base ROM is CrispWright's `i8086-bios.bin` with SHA-256 `996e0a1d14a9a96747b42dc0b1035544f596586a4f6e7ac77ea888a507412f4c`.

From this directory, build the adapter with the verified base ROM at `./i8086-bios.bin`:

```sh
nasm -f bin -DBASE_ROM='"i8086-bios.bin"' at-keyboard.asm -o at-bios.rom
```

CrispEmu mounts the bundled image read-only on the functional AT/CGA profile.
PDOS reads the kernel and command interpreter while the screen stays on the BIOS
banner. Expect the PCOMM prompt after about 90 seconds of guest time. The preset
starts at 4× speed, with actual wall time depending on the host. The BIOS does
not provide AT RTC services and messages about probing disks 80h through 83h
are expected on this floppy-only configuration.

Click the screen and enter `DIR` or `TYPE README.TXT` when you see `A:\]`.

Run `node tools/check-pdos86.mjs` from the CrispEmu checkout to verify the
cold boot and both commands. The checker accepts an extracted portable
distribution as an optional argument.
