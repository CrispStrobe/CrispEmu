// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createLab, profiles} from './lab.js'
import {parseBytes} from './trace.js'

const programs = {
  i8085: ['3E 25 C6 04 D3 01 76', 'OUT 1', 'a', 41],
  cdp1802: ['7B 61 29 7A 00', 'OUT 1', 'q', 0],
  i8086: ['B0 28 FE C0 E6 00 F4', 'OUT 0', 'ax', 41],
  i8088: ['B0 28 FE C0 E6 00 F4', 'OUT 0', 'ax', 41],
  rv32: ['B7 00 00 10 13 05 90 02 23 80 A0 00 73 00 10 00', 'OUT', 'x10', 41]
}
for (const [id, [, source]] of Object.entries(profiles)) {
  test(id + ' executes edited bytes and keeps stepping independent of other sessions', async () => {
    const [hex, port, reg, expected] = programs[id] || ['74 28 04 F5 90 80 FE', 'P1', 'acc', 41]
    const bytes = parseBytes(hex)
    const cpu = await createLab(id, bytes)
    bytes.fill(0)
    const demo = await createLab(id, parseBytes(source))
    assert.equal(cpu.run(1).steps, 1)
    const output = demo.run(10)
    assert.ok(output.events.some(e => e.value === 42 && e.port === port))
    assert.equal(output.reason, !programs[id] ? 'limit' : id === 'cdp1802' ? 'waiting' : 'halted')
    if (output.reason !== 'limit') assert.deepEqual(demo.run(1), output)
    const result = cpu.run(10)
    assert.equal(result.registers[reg], expected)
    assert.ok(result.events.some(e => e.value === 41 && e.port === port))
    result.events.length = 0
    assert.ok(cpu.snapshot().events.length)
    assert.throws(() => cpu.run(10001))
    if (id === 'cdp1802') assert.deepEqual(output.events.map(e => e.value), [1, 42, 0])
    if (id === 'i8088') {
      assert.ok(output.timing.predicted > 0)
      assert.equal(output.timing.predicted + output.timing.fellBack, output.steps)
    }
    if (id === 'i8086') assert.equal(output.timing, null)
  })
}

test('invalid programs, flash boundaries and RV traps are reported', async () => {
  await assert.rejects(createLab('constructor', Uint8Array.of(0)))
  await assert.rejects(createLab('rv32', new Uint8Array(0)))
  await assert.rejects(createLab('stc89c52', new Uint8Array(8193)), /8192/)
  const cpu = await createLab('rv32', parseBytes('FF FF FF FF'))
  assert.match(cpu.run().fault, /illegal-instruction/)
  assert.equal(cpu.run().steps, 0)
})

test('outputs are bounded across repeated runs', async () => {
  const cpu = await createLab('i8085', parseBytes('D3 01 C3 00 00'))
  cpu.run(256)
  const result = cpu.run(2)
  assert.equal(result.events.length, 64)
  assert.equal(result.events.at(-1).step, 257)
})

test('full-size 8051 and STC images can execute the last instruction in flash', async () => {
  for (const [id, length] of [['8051', 65536], ['stc12c5a60s2', 61440], ['stc89c52', 8192]]) {
    const bytes = new Uint8Array(length)
    const target = length - 3
    bytes.set([0x02, target >> 8, target & 255]) // LJMP
    bytes.set([0x75, 0x90, 0x37], target) // MOV P1,#55
    const session = await createLab(id, bytes)
    assert.equal(session.run(2).registers.p1, 55, id)
  }
})
