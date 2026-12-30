// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createLab, profiles} from './lab.js'
import {parseBytes} from './trace.js'

const lab = (id, program = profiles[id][1], opts) => createLab(id, parseBytes(program), opts)

test('break before execution, resume exactly once and stop on loop re-entry', async () => {
  const s = await lab('i8085', '3E 2A 32 00 20 C3 02 00')
  const debug = {breakpoint: '$2', memory: '0x2000', history: true}
  const a = s.run(8, debug)
  assert.equal(a.reason, 'breakpoint')
  assert.deepEqual(a.history, [0])
  assert.equal(a.memory.bytes[0], 0)
  assert.throws(() => s.run(1, {memory: 'fffff'}))
  const b = s.run(8, debug)
  assert.deepEqual(b.history, [0, 2, 5])
  assert.equal(b.memory.bytes[0], 42)
  assert.equal(b.reason, 'breakpoint')
  assert.throws(() => s.run(3, {breakpoint: 'xyz'}))
})

test('RV32 cached and uncached UART echo agree across chunks and stop at EBREAK', async () => {
  const program = 'B7 00 00 10 03 C5 00 00 23 80 A0 00 73 00 10 00'
  const states = []
  for (const decodeCache of [true, false]) {
    const s = await lab('rv32uart', program, {decodeCache})
    s.input('a5')
    s.run(1)
    const result = s.run(4)
    assert.equal(result.reason, 'halted')
    assert.equal(result.events[0].value, 165)
    states.push(result)
  }
  assert.deepEqual(states[0], states[1])
})

test('pin stimulus and bounded execution history use AVR word addresses', async () => {
  const s = await lab('atmega328p', '03 B1 05 B9 FF CF')
  s.input('PB0=1')
  const state = s.run(130, {history: true, memory: '25'})
  assert.equal(state.memory.bytes[0], 1)
  assert.equal(state.history.length, 64)
  assert.ok(state.history.every(addr => addr === 2))
})

test('debug inspection works on each profile without changing ordinary execution', async () => {
  for (const id of Object.keys(profiles)) {
    const s = await lab(id)
    const noPc = id.startsWith('esp32')
    if (noPc) assert.throws(() => s.run(1, {history: true}), /program counter/)
    const state = s.run(1, {history: !noPc})
    assert.equal(state.steps, 1, id)
    if (!noPc) assert.equal(state.history.length, 1, id)
    if (['mcs48','cp1','sbc6507','spectrum48','spectrum128','searle','i8086','i8088','i80286','i80386'].includes(id))
      assert.ok(state.instruction, id)
  }
})

test('deferred snapshot execution stops at HALT and returns the same machine state', async () => {
  for (const id of ['rv32', 'spectrum128', 'i8085', 'atmega2560']) {
    const normal = await lab(id), fast = await lab(id)
    const expected = normal.run(20)
    fast.advance(1)
    assert.equal(fast.advance(19), expected.reason)
    assert.deepEqual(fast.snapshot(), expected)
    assert.throws(() => fast.advance(10001))
  }
})

test('CP/M board raw mode has no implicit OS, bad media is refused', async () => {
  const s = await lab('cpm64k')
  assert.throws(() => s.runToPrompt(), /system image/)
  assert.equal(s.run(10).display, '*')
  await assert.rejects(lab('cpm64k', undefined, {system: new Uint8Array(512)}), /CCP/)
})

test('inspection preserves a pending resume across multiple breakpoints', async () => {
  const s = await lab('i8085', '3E 2A 32 00 20 C3 02 00')
  const debug = {breakpoint: '0, 2, 5', history: true}
  assert.equal(s.run(4, debug).steps, 0)
  assert.equal(s.inspect({memory: '0'}).memory.bytes[1], 42)
  assert.equal(s.run(4, debug).steps, 1)
  assert.deepEqual(s.inspect(debug).history, [0])
  assert.equal(s.run(4, debug).registers.pc, 5)
  assert.deepEqual(s.run(4, debug).history, [0, 2, 5])
  assert.throws(() => s.run(4, {breakpoint: '3,,8'}))
})

test('watchpoints stop after change and ignore stores of the same value', async () => {
  const s = await lab('i8085', '3E 2A 32 00 20 C3 02 00')
  const first = s.run(12, {watch: '2000'})
  assert.equal(first.reason, 'watchpoint')
  assert.equal(first.steps, 2)
  assert.deepEqual(first.change, {address: 8192, before: 0, after: 42})
  assert.equal(s.run(12, {watch: '2000'}).reason, 'limit')
  assert.throws(() => s.run(1, {watch: '10000'}))
  const noMemory = await lab('8051')
  assert.throws(() => noMemory.run(1, {watch: '0'}), /live memory/)
})

test('a Spectrum 128K bank change can trip a logical memory watchpoint', async () => {
  const rom = new Uint8Array(32768)
  rom.set([1, 253, 127, 62, 19, 237, 121])
  rom[16384] = 77
  const s = await createLab('spectrum128', rom)
  assert.equal(s.run(5, {watch: '0'}).change.after, 77)
})

test('saved CP/M disks are isolated from the session and carry the boot tracks', async () => {
  const system = new Uint8Array(5632).fill(42)
  const s = await lab('cpm64k', undefined, {system})
  const diskImage = s.saveDisk()
  diskImage[10000] = 17
  assert.notEqual(s.saveDisk()[10000], 17)
  const reopened = await lab('cpm64k', undefined, {diskImage})
  assert.deepEqual(reopened.saveDisk(), diskImage)
  diskImage[0]++
  assert.equal(reopened.saveDisk()[0], 42)
  await assert.rejects(lab('cpm64k', undefined, {system, diskImage}), /different CCP/)
  await assert.rejects(lab('cpm64k', undefined, {diskImage: diskImage.slice(0, 9000)}), /disk image/)
})
