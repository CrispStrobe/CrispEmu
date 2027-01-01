; SPDX-License-Identifier: MIT
; Original standalone 386 example. Assemble with NASM -f bin.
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
    xor di, di
    mov ax, 0x0720
    mov cx, 2000
    rep stosw

    mov dx, 0x3d8
    mov al, 0x09              ; 80-column text, video enabled
    out dx, al

    xor di, di
    mov si, title
    mov dx, 0x3f8
    mov ah, 0x0f
.heading:
    lodsb
    test al, al
    jz .multiply
    stosw
    out dx, al
    jmp .heading

.multiply:
    mov di, 160
    mov al, 13
    out dx, al
    mov al, 10
    out dx, al
    mov ebx, 0x12345678
    imul ebx, ebx, 3           ; 32-bit operands from a 16-bit reset state.
    mov cx, 8
.digit:
    rol ebx, 4
    mov al, bl
    and al, 0xf
    add al, '0'
    cmp al, '9'
    jbe .emit
    add al, 'A'-'9'-1
.emit:
    stosw
    out dx, al
    loop .digit
    mov al, 13
    out dx, al
    mov al, 10
    out dx, al
    hlt

title db '386 register math: 12345678h * 3', 0
times 0xfff0-($-$$) db 0
jmp 0xf000:start
times 0x10000-($-$$) db 0
