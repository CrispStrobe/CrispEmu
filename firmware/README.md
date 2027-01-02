# Bundled open firmware

The default 8-bit profiles boot CrispBASIC Compact, a clean-room C89 interpreter. The examples menu includes loops, a Fibonacci sequence and a tile calculator that reads from the keyboard. Files are pinned in the per-machine manifests. The distribution inventory records every file digest.

- **C64.** The independently written Pascual KERNAL is MIT-licensed. The character ROM uses Spleen and original graphics. CrispBASIC Compact is built with the LLVM-MOS SDK runtime. The emulator makes an in-memory copy of the KERNAL and reconnects its cold-start jump to the standard BASIC reset vector. The small first-party loader at that vector starts the bundled Compact program. The original KERNAL binary is shipped unmodified. Microsoft-derived BASIC is outside this bundle.
- **CPC 6128.** Open CPC firmware boots the Compact slot 0, 1, and 2 ROMs. The matching firmware extension is in slot 7. These binaries use the upstream BSD licenses. The distribution does not include Locomotive BASIC, AMSDOS, or a manufacturer ROM.
- **386.** The keyboard and serial example uses the pinned PC engine's original AT/CGA ROM. The color chart and 32-bit multiplication ROMs in [pc/](pc/) are original MIT-licensed examples assembled from the matching NASM source. Run `nasm -f bin example.asm -o example.rom` to rebuild either. The color chart responds to a key press and the multiplication result also goes to COM1. Setup accepts local BIOS, VGA ROM, floppy and ATA images.

The **PDOS/86 floppy** preset uses the [Media Lab floppy and MIT cw-board BIOS](pc/pdos86/README.md). [Media Lab](https://github.com/CrispStrobe/brickwright-media-lab/blob/main/docs/CANDIDATES.md) also tracks [MikeOS](https://github.com/CrispStrobe/brickwright-media-lab/tree/main/projects/mikeos-at), a reviewed BSD-3-Clause floppy with a different verified firmware configuration.

The 8-bit firmware selector also accepts complete local ROM sets. Only the built-in profile uses the Compact examples. Their source is in `retro-firmware.js`.
