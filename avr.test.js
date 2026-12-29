// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {avrProfiles, createAvr} from './avr.js'

for (const [id, flash, stack, mask] of [
  ['atmega48', 4096, 0x2ff, 0x7f],
  ['atmega88', 8192, 0x4ff, 0x7f],
  ['atmega168', 16384, 0x4ff, 0x7f],
  ['atmega328p', 32768, 0x8ff, 0x7f],
  ['atmega32u4', 32768, 0xaff, 0xc0],
  ['atmega2560', 262144, 0x21ff, 0xff]
]) {
  test(id + ' wraps at flash boundary and uses model-specific stack and GPIO', async () => {
    await assert.rejects(createAvr(id, new Uint8Array(flash + 2)), /flash/)
    await assert.rejects(createAvr(id, Uint8Array.of(0)), /16-bit/)
    const bytes = new Uint8Array(flash)
    // RJMP to last word. A second run replaces the jump with LDI.
    bytes.set([0xfe, 0xcf, 0x07, 0xb9, 0x08, 0xb9, 0x01, 0xd0, 0xff, 0xcf, 0x08, 0x95])
    bytes.set([0x0f, 0xef], flash - 2) // LDI r16,255
    const events = []
    const cpu = await createAvr(id, bytes, (...event) => events.push(event))
    cpu.step()
    assert.equal(cpu.read().registers.pc, flash / 2 - 1)
    cpu.step()
    assert.equal(cpu.read().registers.pc, 0)
    assert.equal(cpu.read().registers.r16, 255)
    // LDI r16,255 / OUT DDRC,r16 / OUT PORTC,r16 / RCALL / RJMP / RET
    bytes.set([0x0f, 0xef])
    const call = await createAvr(id, bytes, (...event) => events.push(event))
    for (let i = 0; i < 4; i++) call.step()
    const {registers} = call.read()
    assert.equal(registers.sp, stack - (id === 'atmega2560' ? 3 : 2))
    assert.equal(registers.pinc, mask)
    assert.deepEqual(events, [['PORTC', mask]])
    call.step()
    assert.equal(call.read().registers.sp, stack)
    assert.equal(call.read().registers.pc, 4)
  })
}

test('AVR demo drives PORTB and writing PINB flips a latched bit', async () => {
  const events = []
  const bytes = Uint8Array.from(avrProfiles.atmega328p[1].split(' '), x => parseInt(x, 16))
  bytes.set([0x18, 0x9a], 8) // SBI PINB,0
  const cpu = await createAvr('atmega328p', bytes, (...event) => events.push(event))
  for (let i = 0; i < 5; i++) cpu.step()
  assert.deepEqual(events, [['PORTB', 42], ['PORTB', 43]])
  assert.equal(cpu.read().cycles, 6)
  assert.equal(cpu.read().registers.pinb, 43)
})

test('ATmega2560 STS reaches extended PORTL', async () => {
  const events = []
  const cpu = await createAvr('atmega2560', Uint8Array.of(0x0a, 0xe2, 0x00, 0x93, 0x0b, 0x01),
    (...event) => events.push(event))
  cpu.step()
  cpu.step()
  assert.deepEqual(events, [['PORTL', 42]])
  assert.equal(cpu.read().registers.pc, 3)
})
