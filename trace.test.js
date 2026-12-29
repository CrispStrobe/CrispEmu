// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createTrace, examples, parseBytes, address} from './trace.js'

for (const [model, text] of Object.entries(examples)) {
  test(model + ' breaks before execution and watches committed writes', () => {
    const bytes = parseBytes(text)
    const cpu = createTrace({model, bytes})
    const start = cpu.snapshot()
    bytes.fill(0)
    assert.equal(cpu.run(100, {breakpoint: '0200'}).steps, 0)
    const load = cpu.run(1)
    assert.equal(load.registers.pc, 0x202)
    assert.equal(cpu.run(10, {breakpoint: '0202'}).reason, 'breakpoint')
    for (let i = 8; i; i--) {
      const result = cpu.run(10, {watch: '$4000'})
      assert.equal(result.reason, 'write')
      assert.equal(cpu.peek(0x4000), i)
      assert.deepEqual(result.trace.at(-1).writes, [{address: 0x4000, before: i === 8 ? 0 : i + 1, value: i}])
      result.trace.at(-1).writes[0].value = -1
      assert.equal(cpu.snapshot().trace.at(-1).writes[0].value, i)
    }
    const end = cpu.run(100, {breakpoint: 0x208})
    assert.equal(end.reason, 'breakpoint')
    assert.equal(end.cycles, model === 'Z80' ? 234 : 73)
    assert.equal(end.steps, 25)
    assert.equal(end.trace.reduce((n, row) => n + row.cycles, 0), end.cycles)
    if (model !== 'NMOS6502') {
      const halt = cpu.run(1)
      assert.equal(halt.reason, 'halted')
      assert.deepEqual(cpu.run(1), halt)
    }
    assert.deepEqual(cpu.reset(), start)
    assert.equal(cpu.peek(0x4000), 0)
  })
}

test('loop history retains only the last 64 instructions in order', () => {
  const cpu = createTrace({model: 'Z80', bytes: parseBytes('18 fe'), load: 'FFFE'})
  const result = cpu.run(10000)
  assert.equal(result.reason, 'limit')
  assert.deepEqual(result.trace.map(row => row.step), Array.from({length: 64}, (_, i) => 9937 + i))
  assert.ok(result.trace.every(row => row.pc === 65534 && row.opcode === 0x18))
})

test('malformed bytes, oversized images, invalid addresses and budgets fail before execution', () => {
  for (const bad of ['', '100', 'gg', '0x10', 'ab c']) assert.throws(() => parseBytes(bad))
  for (const bad of [-1, 65536, '10000', 'FFzz', '', 0.5]) assert.throws(() => address(bad))
  const config = {model: 'W65C02', bytes: parseBytes('EA DB')}
  assert.throws(() => createTrace({...config, load: 'FFFF'}))
  assert.throws(() => createTrace({...config, model: 'constructor'}))
  const cpu = createTrace({...config, load: 'c000', start: 'C001'})
  for (const n of [0, 10001, 0.1, NaN]) assert.throws(() => cpu.run(n))
  assert.throws(() => cpu.run(10, {watch: 'typo'}))
  assert.equal(cpu.snapshot().steps, 0)
  assert.equal(cpu.run(1).reason, 'halted')
})

for (const [model, text] of Object.entries(examples)) {
  test(model + ' shows earlier writes without moving execution or mutating memory', () => {
    const cpu = createTrace({model, bytes: parseBytes(text)})
    const live = cpu.run(25)
    for (let step = 0; step <= 25; step++) {
      const page = cpu.memory('4001', step)
      assert.equal(page.base, 0x4000)
      assert.equal(page.focus, 0x4001)
      assert.equal(page.bytes[0], step < 2 ? 0 : 8 - Math.floor((step - 2) / 3))
      assert.equal(page.writes.length, step % 3 === 2 ? 1 : 0)
      if (page.writes.length) page.writes[0].value = 99
      page.bytes.fill(99)
    }
    assert.deepEqual(cpu.snapshot(), live)
    assert.equal(cpu.peek(0x4000), 1)
    assert.equal(cpu.memory(0).bytes.length, 64)
    assert.equal(cpu.memory('FFFF').base, 0xffc0)
    cpu.reset()
    assert.equal(cpu.memory('4000').bytes[0], 0)
    assert.throws(() => cpu.memory(0, 1))
  })
}

test('retained memory spans exactly the ring and preceding boundary', () => {
  const cpu = createTrace({model: 'W65C02', bytes: parseBytes('EE FF FF 80 FB')})
  cpu.run(129)
  assert.equal(cpu.memory('FFFF').bytes[63], 65)
  assert.equal(cpu.memory('FFFF', 65).bytes[63], 33)
  assert.equal(cpu.memory('FFFF', 66).bytes[63], 33)
  assert.throws(() => cpu.memory(0, 64))
  assert.throws(() => cpu.memory(0, 130))
  assert.throws(() => cpu.memory(0, 65.5))
  assert.throws(() => cpu.memory(65536))
})

test('two-byte stack writes are undone together', () => {
  const cpu = createTrace({model: 'Z80', bytes: parseBytes('31 02 40 01 34 12 C5 76')})
  cpu.run(4)
  assert.deepEqual(cpu.memory('4000', 2).bytes.slice(0, 2), [0, 0])
  assert.deepEqual(cpu.memory('4000', 3).bytes.slice(0, 2), [52, 18])
  assert.equal(cpu.memory('4000', 3).writes.length, 2)
})

for (const [model, text] of Object.entries(examples)) {
  test(model + ' register and cycle history agrees with single stepping', () => {
    const config = {model, bytes: parseBytes(text)}
    const cpu = createTrace(config)
    const reference = createTrace(config)
    const live = cpu.run(25)
    for (let i = 0; i <= 25; i++) {
      const expected = i ? reference.run(1) : reference.snapshot()
      const state = cpu.stateAt(i)
      assert.deepEqual(state.registers, expected.registers)
      assert.equal(state.cycles, expected.cycles)
      assert.equal(state.step, cpu.memory(0, i).step)
      if (i === 24) {
        assert.equal(state.flags.Z, 1)
        assert.ok(state.changedFlags.includes('Z'))
        assert.ok(state.changed.includes(model === 'Z80' ? 'af' : 'x'))
      }
      state.registers.pc = -1
      assert.equal(cpu.stateAt(i).registers.pc, expected.registers.pc)
    }
    assert.deepEqual(cpu.snapshot(), live)
    assert.deepEqual(cpu.run(1), reference.run(1))
    cpu.reset()
    assert.equal(cpu.stateAt().step, 0)
    assert.deepEqual(cpu.stateAt().changed, [])
    assert.throws(() => cpu.stateAt(1))
  })
}

test('oldest retained registers match the boundary after multiple wraps', () => {
  const config = {model: 'W65C02', bytes: parseBytes('E8 80 FD')}
  const cpu = createTrace(config)
  const reference = createTrace(config)
  cpu.run(200)
  const boundary = reference.run(136)
  assert.deepEqual(cpu.stateAt(136).registers, boundary.registers)
  assert.equal(cpu.stateAt(136).cycles, boundary.cycles)
  assert.deepEqual(cpu.stateAt(136).changed, [])
  for (let i = 137; i <= 200; i++) assert.deepEqual(cpu.stateAt(i).registers, reference.run(1).registers)
  for (const step of [135, 201, 140.5, '136', NaN]) assert.throws(() => cpu.stateAt(step))
})

test('stack pointer is a page-one address on both 6502s and a word on Z80', () => {
  for (const model of ['W65C02', 'NMOS6502']) {
    const cpu = createTrace({model, bytes: parseBytes('A2 00 9A 48')})
    cpu.run(3)
    assert.equal(cpu.stateAt(2).stack, 0x100)
    assert.equal(cpu.stateAt(3).stack, 0x1ff)
  }
  const cpu = createTrace({model: 'Z80', bytes: parseBytes('31 02 40 C5')})
  cpu.run(2)
  assert.equal(cpu.stateAt(1).stack, 0x4002)
  assert.equal(cpu.stateAt().stack, 0x4000)
})

test('status changes decode carry, sign and overflow for each processor', () => {
  for (const model of ['W65C02', 'NMOS6502', 'Z80']) {
    const z80 = model === 'Z80'
    const cpu = createTrace({model, bytes: parseBytes(z80 ? '3E 7F C6 01 37' : 'A9 7F 69 01 38')})
    cpu.run(3)
    const state = cpu.stateAt(2)
    assert.equal(state.flags[z80 ? 'S' : 'N'], 1)
    assert.equal(state.flags[z80 ? 'P/V' : 'V'], 1)
    assert.equal(state.flags.C, 0)
    assert.equal(cpu.stateAt().flags.C, 1)
    assert.ok(cpu.stateAt().changedFlags.includes('C'))
  }
})
