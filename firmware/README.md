# Bundled open firmware

The default 8-bit profiles boot CrispBASIC Compact, a clean-room C89 interpreter. Files are pinned in the per-machine manifests. The distribution inventory records every file digest.

- **C64.** The independently written Pascual KERNAL is MIT-licensed. The character ROM uses Spleen and original graphics. CrispBASIC Compact is built with the LLVM-MOS SDK runtime. The emulator makes an in-memory copy of the KERNAL and reconnects its cold-start jump to the standard BASIC reset vector. The small first-party loader at that vector starts the bundled Compact program. The original KERNAL binary is shipped unmodified. Microsoft-derived BASIC is outside this bundle.
- **CPC 6128.** Open CPC firmware boots the Compact slot 0, 1, and 2 ROMs. The matching firmware extension is in slot 7. These binaries use the upstream BSD licenses. The distribution does not include Locomotive BASIC, AMSDOS, or a manufacturer ROM.
- **386.** The default launch action starts the original AT/CGA demo ROM defined in the pinned PC engine. Users can select a local BIOS, VGA ROM, floppy or ATA disk in Setup.

The 8-bit firmware selector also accepts complete local ROM sets. Only the built-in profile uses the Compact examples. Their source is in `retro-firmware.js`.
