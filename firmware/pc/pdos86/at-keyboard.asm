; SPDX-License-Identifier: MIT
; This ROM still uses the cw-board XT BIOS for POST and interrupt services.
; Set BASE_ROM to the pinned 65536-byte i8086-bios.bin before assembling.
bits 16
org 0
incbin BASE_ROM, 0, 0xffc0

at_reset:
    cli
    mov al, 0x60            ; 8042 command: write the controller command byte.
    out 0x64, al
    mov al, 0x01            ; Enable IRQ1. The emulator supplies Set 1 bytes.
    out 0x60, al
    jmp 0xf000:0x005a       ; Original cw-board BIOS reset entry.

times 0xfff0-($-$$) db 0
jmp 0xf000:at_reset
incbin BASE_ROM, 0xfff5, 11
