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
