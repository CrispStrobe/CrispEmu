# PDOS/86 for the 386 AT

Both pinned files come from [Media Lab](https://github.com/CrispStrobe/brickwright-media-lab/tree/3d2e75ba6600458cd7fe2c13343d07e496d8fa92/projects/pdos86).
The floppy's README and the [pinned PDOS source notice](https://github.com/pdos-project/pdos/blob/0fe81209e78d022b40301f86f97c7f4d3e406d0a/readme.txt) dedicate the work to the public domain.
The [MIT cw-board BIOS build](https://github.com/CrispStrobe/cw-board/tree/d6bbc06c8a1b9fd37ddd78d0fb4a7ab31cee600b)
enables IRQ1 on the AT's 8042 controller before standard cw-board POST.
Build it upstream with `node scripts/build-bios.mjs --at-keyboard`.
The distribution inventory records both file hashes.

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
