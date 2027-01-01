; SPDX-License-Identifier: MIT
; Original standalone AT/CGA example. Assemble with NASM -f bin.
bits 16
org 0
times 0x100 db 0

start:
    cli
    cld
    xor ax, ax
    mov ss, ax
    mov sp, 0x7c00
    push cs
    pop ds
    mov ax, 0xb800
    mov es, ax
    mov dx, 0x3d8
    mov al, 0x09              ; 80-column text, video enabled
    out dx, al
    xor di, di
    mov ax, 0x0720
    mov cx, 2000
    rep stosw
    mov di, 164
    mov si, title
    mov ah, 0x0f
.heading:
    lodsb
    test al, al
    jz .chart
    stosw
    jmp .heading

.chart:
    xor bl, bl
paint:
    mov di, 640               ; Start on the fifth text row.
    mov bp, 16
.row:
    mov ah, 0
    mov al, 0xdb              ; CGA full-block character.
    mov bh, 16
.bar:
    push ax
    add ah, bl
    and ah, 0xf
    mov cx, 5
    rep stosw
    pop ax
    inc ah
    dec bh
    jnz .bar
    dec bp
    jnz .row

keyboard:
    in al, 0x64
    test al, 1
    jz keyboard
    in al, 0x60
    test al, 0x80             ; Ignore key releases.
    jnz keyboard
    inc bl
    jmp paint

title db 'CGA 16-colour chart. Press a key to rotate.', 0
times 0xfff0-($-$$) db 0
jmp 0xf000:start
times 0x10000-($-$$) db 0
