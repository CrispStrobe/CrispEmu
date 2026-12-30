# SPDX-License-Identifier: MPL-2.0
# Original RV32I guest for ESP32-C3. See esp32-gpio.mjs to assemble and run.
# esp32sim's C3 GPIO block starts at 0x60004000, UART0 at 0x60000000.
# The reset build uses SPI1 FLASH_READ to select a pin from combined flash.
.section .text
.option norvc
.global _start
_start:
    lui t0, 0x60004
    lui t1, 0x60000
.ifdef RESET_ROM
    lui t2, 0x60002
    lui a0, 0x12
    sw a0, 4(t2)          # SPI1 ADDR = flash byte 0x12000
    lui a0, 0x80000
    sw a0, 0(t2)          # SPI1 CMD = FLASH_READ
    lw a0, 0x58(t2)       # W0
.else
    lw a0, 0(t1)          # UART0 RX FIFO
.endif
    andi a0, a0, 1
    addi a0, a0, 4        # selector bit 0 chooses GPIO4 or GPIO5
    addi a1, zero, 1
    sll a0, a1, a0
    sw a0, 0x24(t0)       # GPIO_ENABLE_W1TS
    addi t2, zero, 2
pulse:
    sw a0, 8(t0)          # GPIO_OUT_W1TS
    lw a1, 4(t0)          # read the actual output latch
    sw a1, 0(t1)          # UART0 TX FIFO
    sw a0, 12(t0)         # GPIO_OUT_W1TC
    lw a1, 4(t0)
    sw a1, 0(t1)
    addi t2, t2, -1
    bne t2, zero, pulse
    ebreak
