// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {avrProfiles, createAvr} from './avr.js'

for (const [id, flash, stack, mask] of [
  ['atmega48', 4096, 0x2ff, 0x7f],
  ['atmega88', 8192, 0x4ff, 0x7f],
  ['atmega168', 16384, 0x4ff, 0x7f],
  ['atmega328p', 32768, 0x8ff, 0x7f],
  ['atmega16u4', 16384, 0x5ff, 0xc0],
  ['atmega32u4', 32768, 0xaff, 0xc0],
  ['atmega640', 65536, 0x21ff, 0xff],
  ['atmega1280', 131072, 0x21ff, 0xff],
  ['atmega1281', 131072, 0x21ff, 0xff],
  ['atmega2560', 262144, 0x21ff, 0xff],
  ['atmega2561', 262144, 0x21ff, 0xff]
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
    assert.equal(registers.sp, stack - (flash > 131072 ? 3 : 2))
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
    if (!['atmega640', 'atmega1280', 'atmega2560'].includes(id)) assert.throws(() => cpu.input('PL0=1'), /pin/)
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

for (const [id, channel, base, vector] of [
  ['atmega48', 0, 0xc0, 18],
  ['atmega328p', 0, 0xc0, 36],
  ['atmega16u4', 1, 0xc8, 50],
  ['atmega32u4', 1, 0xc8, 50],
  ['atmega640', 2, 0xd0, 102],
  ['atmega1280', 0, 0xc0, 50],
  ['atmega1281', 1, 0xc8, 72],
  ['atmega2560', 3, 0x130, 108],
  ['atmega2561', 1, 0xc8, 72]
]) {
  test(id + ' USART' + channel + ' receives and echoes a byte via interrupt', async () => {
    const bytes = new Uint8Array(256)
    // Enable RX, TX and RX interrupt. SEI, RJMP .
    bytes.set([8, 0xe9, 0, 0x93, (base + 1) & 255, base >> 8, 0x78, 0x94, 0xff, 0xcf])
    const udr = (base + 6) & 255
    bytes.set([0x10, 0x91, udr, base >> 8, 0x10, 0x93, udr, base >> 8, 0x18, 0x95], vector * 2)
    const events = []
    const cpu = await createAvr(id, bytes, (...event) => events.push(event))
    const {sp} = cpu.read().registers
    const status = 'ucsr' + channel + 'a'
    cpu.input(channel === 0 || id.endsWith('u4') ? 'RX=65' : 'RX' + channel + '=65')
    for (let i = 0; i < 82; i++) cpu.step()
    assert.equal(cpu.read().registers.pc, 4)
    assert.equal(cpu.read().registers[status], 0x20)
    cpu.step()
    const before = cpu.read()
    assert.equal(before.registers.pc, vector)
    assert.equal(before.registers[status], 0xa0)
    const wide = id.startsWith('atmega256')
    assert.equal(before.registers.sp, sp - (wide ? 3 : 2))
    assert.equal(before.cycles, 164 + (wide ? 5 : 4))
    cpu.step()
    assert.equal(cpu.read().registers[status], 0x20)
    cpu.step()
    assert.deepEqual(events, [['USART' + channel, 65]])
    assert.equal(cpu.read().registers[status], 0)
    cpu.step()
    assert.equal(cpu.read().registers.pc, 4)
    assert.equal(cpu.read().registers.sp, sp)
    for (let i = 0; i < 80; i++) cpu.step()
    assert.equal(cpu.read().registers[status], 0x60)
  })
}

test('USART input is bounded and rejects unavailable channels', async () => {
  const cpu = await createAvr('atmega32u4', Uint8Array.of(0xff, 0xcf))
  assert.throws(() => cpu.input('RX0=3'), /USART/)
  assert.throws(() => cpu.input('RX=256'), /255/)
  for (let i = 0; i < 256; i++) cpu.input('RX=0')
  assert.throws(() => cpu.input('RX=0'), /full/)
})

test('UDRE remains pending through SEI and RETI until firmware writes UDR', async () => {
  const bytes = new Uint8Array(80)
  // UDRIE0 + TXEN0, SEI, NOP, NOP. The handler returns immediately.
  bytes.set([8, 0xe2, 0, 0x93, 0xc1, 0, 0x78, 0x94])
  bytes.set([0x18, 0x95], 38 * 2)
  const cpu = await createAvr('atmega328p', bytes)
  for (const pc of [1, 3, 4, 38, 5, 38]) {
    cpu.step()
    assert.equal(cpu.read().registers.pc, pc)
  }
})

test('double-speed receive queues a second byte until firmware reads the first', async () => {
  // UCSR0A = U2X, UCSR0B = RXEN, 80 NOPs, LDS r16,UDR0, 80 NOPs, LDS r17,UDR0.
  const bytes = new Uint8Array(340)
  bytes.set([2, 0xe0, 0, 0x93, 0xc0, 0, 0, 0xe1, 0, 0x93, 0xc1, 0])
  bytes.set([0, 0x91, 0xc6, 0], 172)
  bytes.set([0x10, 0x91, 0xc6, 0], 336)
  const cpu = await createAvr('atmega328p', bytes)
  cpu.input('RX=17')
  cpu.input('RX=23')
  for (let i = 0; i < 83; i++) cpu.step()
  assert.equal(cpu.read().registers.ucsr0a, 0x22)
  cpu.step()
  assert.equal(cpu.read().registers.ucsr0a, 0xa2)
  cpu.step()
  assert.equal(cpu.read().registers.r16, 17)
  assert.equal(cpu.read().registers.ucsr0a, 0x22)
  for (let i = 0; i < 40; i++) cpu.step()
  assert.equal(cpu.read().registers.ucsr0a, 0x22)
  for (let i = 0; i < 41; i++) cpu.step()
  assert.equal(cpu.read().registers.r17, 23)
})

for (const id of ['atmega16u4', 'atmega32u4', 'atmega640', 'atmega1280', 'atmega1281', 'atmega2560', 'atmega2561']) {
  test(id + ' has the correct timer banks and dispatches Timer0 compare A', async () => {
    // OCR0A = 3, TIMSK0 = OCIE0A, TCCR0B = 1, SEI, RJMP .
    const bytes = Uint8Array.of(3, 0xe0, 7, 0xbd, 2, 0xe0, 0, 0x93, 0x6e, 0, 1, 0xe0, 5, 0xbd, 0x78, 0x94, 0xff, 0xcf)
    const cpu = await createAvr(id, bytes)
    for (let i = 0; i < 8; i++) cpu.step()
    const {registers} = cpu.read()
    assert.equal(registers.pc, 42)
    assert.deepEqual(Object.keys(registers).filter(key => key.startsWith('tcnt')),
      id.endsWith('u4') ? ['tcnt0', 'tcnt1', 'tcnt3'] : ['tcnt0', 'tcnt1', 'tcnt2', 'tcnt3', 'tcnt4', 'tcnt5'])
  })

  test(id + ' routes PE6 to INT6 through EICRB', async () => {
    // EICRB = 0x30, EIMSK = 0x40, SEI, RJMP .
    const cpu = await createAvr(id, Uint8Array.of(0, 0xe3, 0, 0x93, 0x6a, 0, 0, 0xe4, 0x0d, 0xbb, 0x78, 0x94, 0xff, 0xcf))
    for (let i = 0; i < 6; i++) cpu.step()
    assert.equal(cpu.read().registers.pc, 6)
    cpu.input('PE6=1')
    assert.equal(cpu.read().registers.eifr, 0x40)
    cpu.step()
    assert.equal(cpu.read().registers.pc, 14)
  })
}

test('U4 Timer3 compare A toggles PC6', async () => {
  // DDRC = 64, TCCR3A = 64, OCR3A = 3, TCCR3B = 1, RJMP .
  const bytes = Uint8Array.of(0, 0xe4, 7, 0xb9, 0, 0x93, 0x90, 0, 3, 0xe0, 0, 0x93, 0x98, 0,
    1, 0xe0, 0, 0x93, 0x91, 0, 0xff, 0xcf)
  const events = []
  const cpu = await createAvr('atmega32u4', bytes, (...event) => events.push(event))
  for (let i = 0; i < 9; i++) cpu.step()
  assert.deepEqual(events, [['PORTC', 64]])
  assert.equal(cpu.read().registers.pinc, 64)
})

test('Timer5 compare C can enable a pending interrupt on the extended register bank', async () => {
  // OCR5C = 3, TCCR5B = 1, four NOPs, TIMSK5 = 8, SEI, RJMP .
  const bytes = Uint8Array.of(3, 0xe0, 0, 0x93, 0x2c, 1, 1, 0xe0, 0, 0x93, 0x21, 1,
    0, 0, 0, 0, 0, 0, 0, 0, 8, 0xe0, 0, 0x93, 0x73, 0, 0x78, 0x94, 0xff, 0xcf)
  const cpu = await createAvr('atmega2560', bytes)
  for (let i = 0; i < 8; i++) cpu.step()
  assert.equal(cpu.read().registers.tifr5, 8)
  for (let i = 0; i < 4; i++) cpu.step()
  assert.equal(cpu.read().registers.pc, 98)
  assert.equal(cpu.read().registers.tifr5, 0)
})

test('large Mega PCINT0 uses the PORTB mask and vector 9', async () => {
  const cpu = await createAvr('atmega1281',
    Uint8Array.of(1, 0xe0, 0, 0x93, 0x6b, 0, 0, 0x93, 0x68, 0, 0x78, 0x94, 0xff, 0xcf))
  for (let i = 0; i < 4; i++) cpu.step()
  cpu.input('PB0=1')
  cpu.step()
  assert.equal(cpu.read().registers.pc, 18)
})

// LDI r16, value / STS address, r16
function writeRegister(address, value) {
  return [value & 15, 0xe0 | (value >> 4), 0, 0x93, address & 255, address >> 8]
}

for (const id of ['atmega640', 'atmega1280', 'atmega1281', 'atmega2560', 'atmega2561']) {
  test(id + ' routes PE0 to PCINT1 and exposes only available groups', async () => {
    const bytes = Uint8Array.of(...writeRegister(0x6c, 1), ...writeRegister(0x68, 255), 0x78, 0x94, 0xff, 0xcf)
    const cpu = await createAvr(id, bytes)
    for (let i = 0; i < 5; i++) cpu.step()
    const {registers} = cpu.read()
    const hasK = !id.endsWith('1')
    assert.equal(registers.pcicr, hasK ? 7 : 3)
    assert.equal(registers.pcmsk1, 1)
    assert.equal(registers.pcmsk2, hasK ? 0 : undefined)
    cpu.input('PE1=1')
    if (hasK) cpu.input('PJ0=1') // PCINT9 needs mask bit 1.
    assert.equal(cpu.read().registers.pcifr, 0)
    cpu.input('PE0=1')
    assert.equal(cpu.read().registers.pcifr, 2)
    cpu.step()
    assert.equal(cpu.read().registers.pc, 20)
    assert.equal(cpu.read().registers.pcifr, 0)
  })
}

for (const id of ['atmega640', 'atmega1280', 'atmega2560']) {
  test(id + ' shares PCINT1 across ports and services it before PCINT2', async () => {
    const bytes = new Uint8Array(48)
    bytes.set([...writeRegister(0x6c, 0x83), ...writeRegister(0x6d, 0x81),
      ...writeRegister(0x68, 6), 0x78, 0x94, 0xff, 0xcf])
    bytes.set([0x18, 0x95], 40) // RETI
    const cpu = await createAvr(id, bytes)
    for (let i = 0; i < 7; i++) cpu.step()
    for (const pin of ['PJ7', 'PJ1', 'PK1']) cpu.input(pin + '=1')
    assert.equal(cpu.read().registers.pcifr, 0)
    cpu.input('PK7=1')
    assert.equal(cpu.read().registers.pcifr, 4)
    cpu.input('PJ6=1')
    cpu.input('PE0=1')
    assert.equal(cpu.read().registers.pcifr, 6)
    cpu.step()
    assert.equal(cpu.read().registers.pc, 20)
    assert.equal(cpu.read().registers.pcifr, 4)
    cpu.step()
    cpu.step()
    assert.equal(cpu.read().registers.pc, 22)
    assert.equal(cpu.read().registers.pcifr, 0)
    cpu.input('PJ0=1')
    assert.equal(cpu.read().registers.pcifr, 2)
    cpu.input('PK0=1')
    assert.equal(cpu.read().registers.pcifr, 6)
  })
}

test('clearing one PCIFR bit preserves other pending groups and their queued vectors', async () => {
  const bytes = Uint8Array.of(...writeRegister(0x6c, 1), ...writeRegister(0x6d, 1),
    ...writeRegister(0x68, 6), 0xd9, 0x98, 0xd9, 0x9a, 0x78, 0x94, 0xff, 0xcf)
  const cpu = await createAvr('atmega2560', bytes)
  for (let i = 0; i < 6; i++) cpu.step()
  cpu.input('PE0=1')
  cpu.input('PK0=1')
  cpu.step() // CBI PCIFR,1 writes zero to the selected flag.
  assert.equal(cpu.read().registers.pcifr, 6)
  cpu.step() // SBI PCIFR,1 clears only PCIF1.
  assert.equal(cpu.read().registers.pcifr, 4)
  cpu.step()
  cpu.step()
  assert.equal(cpu.read().registers.pc, 22)
})

test('PCMSK changes do not discard an edge pending before PCICR enable', async () => {
  const bytes = Uint8Array.of(...writeRegister(0x6c, 2), ...writeRegister(0x6c, 0),
    ...writeRegister(0x68, 2), 0x78, 0x94, 0xff, 0xcf)
  const cpu = await createAvr('atmega1280', bytes)
  cpu.input('PJ0=1')
  cpu.step()
  cpu.step()
  cpu.input('PJ0=0')
  for (let i = 0; i < 6; i++) cpu.step()
  assert.equal(cpu.read().registers.pc, 20)
  assert.equal(cpu.read().registers.pcmsk1, 0)
})

test('SBI on EIFR preserves an unrelated external interrupt', async () => {
  const bytes = Uint8Array.of(...writeRegister(0x69, 15), ...writeRegister(0x3d, 3), 0xe0, 0x9a)
  const cpu = await createAvr('atmega2560', bytes)
  for (let i = 0; i < 4; i++) cpu.step()
  cpu.input('PD0=1')
  cpu.input('PD1=1')
  assert.equal(cpu.read().registers.eifr, 3)
  cpu.step() // SBI EIFR,0
  assert.equal(cpu.read().registers.eifr, 2)
})

test('SBI on TIFR0 clears only compare A when both channels match', async () => {
  const bytes = Uint8Array.of(...writeRegister(0x47, 2), ...writeRegister(0x48, 2),
    ...writeRegister(0x45, 1), 0, 0, 0, 0, 0xa9, 0x9a)
  const cpu = await createAvr('atmega328p', bytes)
  for (let i = 0; i < 8; i++) cpu.step()
  assert.equal(cpu.read().registers.tifr0, 6)
  cpu.step() // SBI TIFR0,1
  assert.equal(cpu.read().registers.tifr0, 4)
})
