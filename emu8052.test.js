// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {create8052} from './emu8052.js'
import {parseBytes} from './trace.js'

test('8052 steps past multi-cycle MOVX operations and mirrors 32 KiB XDATA', async () => {
  // Write at $8000 and retrieve the same byte at $0000.
  const cpu = await create8052('8052', parseBytes('74 2A 90 80 00 F0 E4 90 00 00 E0'), assert.fail)
  for (const pc of [2, 5, 6, 7, 10, 11]) {
    cpu.step()
    assert.equal(cpu.read().registers.pc, pc)
  }
  assert.equal(cpu.read().registers.acc, 42)
  assert.ok(cpu.read().cycles > 6)
})

test('8052 delivers every UART byte across a serial ring wrap', async () => {
  // Timer 1 mode 2, UART mode 1. Send A through T, polling TI after each byte.
  const code = parseBytes('75 89 20 75 8D FF 75 8B FF 75 98 50 D2 8E 74 41 F5 99 30 99 FD C2 99 04 80 F6')
  const output = []
  const cpu = await create8052('8052', code, (port, value) => {
    assert.equal(port, 'UART')
    output.push(value)
  })
  for (let i = 0; i < 500 && output.length < 20; i++) cpu.step()
  assert.equal(String.fromCharCode(...output), 'ABCDEFGHIJKLMNOPQRST')
})

test('8052 executes code at the top of a full 64 KiB image', async () => {
  const code = new Uint8Array(65536)
  code.set([0x02, 0xff, 0xfe])
  code.set([0x74, 42], 65534)
  const cpu = await create8052('8052', code, assert.fail)
  cpu.step()
  cpu.step()
  assert.equal(cpu.read().registers.acc, 42)
})
