// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createM68k, m68kProfiles} from './m68k.js'

const rom = hex => Uint8Array.from(Buffer.from(hex.replaceAll(' ', ''), 'hex'))

test('68000 reset, instruction boundaries and UART writes', async () => {
  const events = []
  const cpu = await createM68k('m68000', rom(m68kProfiles.m68000[1]), (...event) => events.push(event))
  assert.equal(cpu.read().registers.a7, 0x200000)
  assert.equal(cpu.read().registers.pc, 8)
  assert.equal(cpu.read().cycles, 40)
  cpu.step()
  assert.equal(cpu.read().registers.d0, 42)
  assert.equal(cpu.read().registers.pc, 10)
  assert.equal(cpu.read().cycles, 44)
  assert.deepEqual(events, [])
  cpu.step()
  assert.deepEqual(events, [['UART', 42]])
  assert.equal(cpu.read().cycles, 60)
  cpu.step()
  assert.equal(cpu.read().registers.pc, 16)
  assert.equal(cpu.read().cycles, 70)
})

test('68000 UART echo and idle cycles after STOP', async () => {
  const events = []
  const cpu = await createM68k('m68000', rom('00200000 00000008 1039 00F00002 13C0 00F00002 4E72 2700'),
    (...event) => events.push(event))
  assert.throws(() => cpu.input('100'), /serial byte/)
  cpu.input('7F')
  cpu.step()
  cpu.step()
  assert.deepEqual(events, [['UART', 127]])
  cpu.step()
  const stopped = cpu.read()
  cpu.step()
  assert.deepEqual(cpu.read(), {...stopped, cycles: stopped.cycles + 1})
})

test('68000 requires both reset vectors and at most 64 KiB', async () => {
  for (const size of [7, 65537]) {
    await assert.rejects(createM68k('m68000', new Uint8Array(size), () => {}), /reset vectors/)
  }
})
