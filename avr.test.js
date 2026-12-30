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

for (const id of Object.keys(avrProfiles)) {
  test(id + ' samples external pins and lets output drivers take precedence', async () => {
    // IN r16,PINB / OUT DDRB,r16 / OUT DDRB,r0 / IN r17,PINB
    const cpu = await createAvr(id, Uint8Array.of(3, 0xb1, 4, 0xb9, 4, 0xb8, 0x13, 0xb1))
    assert.throws(() => cpu.input('PB8=1'), /pin/)
    assert.throws(() => cpu.input('PB0=2'), /pin/)
    if (id !== 'atmega2560') assert.throws(() => cpu.input('PL0=1'), /pin/)
    cpu.input('PB5=1')
    cpu.input('pb0=1')
    cpu.step()
    assert.equal(cpu.read().registers.r16, 33)
    cpu.step()
    assert.equal(cpu.read().registers.pinb, 0)
    cpu.input('PB0=0')
    cpu.step()
    cpu.step()
    assert.equal(cpu.read().registers.r17, 32)
  })
}

for (const [id, stride] of [['atmega48', 1], ['atmega88', 1], ['atmega168', 2], ['atmega328p', 2]]) {
  test(id + ' executes Timer0 compare A handler and returns from interrupt', async () => {
    const bytes = new Uint8Array(64)
    // OCR0A = 3, TIMSK0 = OCIE0A, TCCR0B = 1, SEI, RJMP .
    bytes.set([3, 0xe0, 7, 0xbd, 2, 0xe0, 0, 0x93, 0x6e, 0, 1, 0xe0, 5, 0xbd, 0x78, 0x94, 0xff, 0xcf])
    bytes.set([0x1a, 0xe2, 0x18, 0x95], 14 * stride * 2) // LDI r17,42 / RETI
    const cpu = await createAvr(id, bytes)
    const {sp} = cpu.read().registers
    for (let i = 0; i < 8; i++) cpu.step()
    const {registers} = cpu.read()
    assert.equal(registers.pc, 14 * stride)
    assert.equal(registers.sp, sp - 2)
    assert.equal(registers.timsk0, 2)
    assert.equal(registers.tifr0 & 2, 0)
    cpu.step()
    cpu.step()
    assert.equal(cpu.read().registers.pc, 8)
    assert.equal(cpu.read().registers.sp, sp)
    assert.equal(cpu.read().registers.r17, 42)
  })

  test(id + ' dispatches PCINT0 from an external PB0 edge', async () => {
    // Jump over vectors. Set PCMSK0 and PCICR, SEI, RJMP .
    const bytes = new Uint8Array(32)
    bytes.set([7, 0xc0])
    bytes.set([1, 0xe0, 0, 0x93, 0x6b, 0, 0, 0x93, 0x68, 0, 0x78, 0x94, 0xff, 0xcf], 16)
    const cpu = await createAvr(id, bytes)
    for (let i = 0; i < 5; i++) cpu.step()
    cpu.input('PB1=1')
    cpu.step()
    assert.equal(cpu.read().registers.pc, 14)
    cpu.input('PB0=1')
    assert.equal(cpu.read().registers.pcifr, 1)
    cpu.step()
    assert.equal(cpu.read().registers.pc, 3 * stride)
    assert.equal(cpu.read().registers.pcifr, 0)
  })
}

test('simultaneous timers advance independently of debugger snapshots', async () => {
  // Write 1 to TCCR0B, TCCR1B, TCCR2B and loop.
  const bytes = Uint8Array.of(1, 0xe0, 5, 0xbd, 0, 0x93, 0x81, 0, 0, 0x93, 0xb1, 0, 0xff, 0xcf)
  const cpu = await createAvr('atmega328p', bytes)
  for (let i = 0; i < 160; i++) cpu.step()
  const state = cpu.read()
  assert.deepEqual(cpu.read(), state)
  assert.ok(state.registers.tcnt1 > 255)
  assert.equal(state.registers.tcnt0, (state.registers.tcnt1 + 2) & 255)
  assert.equal(state.registers.tcnt2, (state.registers.tcnt1 - 2) & 255)
  assert.equal(state.registers.tifr0 & 1, 1)
})

test('INT0 responds to a rising edge on PD2', async () => {
  const bytes = new Uint8Array(32)
  bytes.set([7, 0xc0])
  // EICRA = 3, EIMSK = 1, SEI, RJMP .
  bytes.set([3, 0xe0, 0, 0x93, 0x69, 0, 1, 0xe0, 0x0d, 0xbb, 0x78, 0x94, 0xff, 0xcf], 16)
  const cpu = await createAvr('atmega328p', bytes)
  for (let i = 0; i < 7; i++) cpu.step()
  assert.equal(cpu.read().registers.pc, 14)
  cpu.input('PD2=1')
  assert.equal(cpu.read().registers.eifr, 1)
  cpu.step()
  assert.equal(cpu.read().registers.pc, 2)
})

test('Timer0 output compare toggles PD6 without changing the PORTD latch', async () => {
  // DDRD = 64, TCCR0A = COM0A0 | WGM01, OCR0A = 3, TCCR0B = 1, RJMP .
  const bytes = Uint8Array.of(0, 0xe4, 0x0a, 0xb9, 2, 0xe4, 4, 0xbd, 3, 0xe0, 7, 0xbd, 1, 0xe0, 5, 0xbd, 0xff, 0xcf)
  const events = []
  const cpu = await createAvr('atmega328p', bytes, (...event) => events.push(event))
  for (let i = 0; i < 10; i++) cpu.step()
  assert.equal(cpu.read().registers.portd, 0)
  assert.equal(cpu.read().registers.pind, 64)
  cpu.step()
  cpu.step()
  assert.deepEqual(events, [['PORTD', 64], ['PORTD', 0]])
})
