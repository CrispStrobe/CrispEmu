// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createLab, profiles} from './lab.js'
import {parseBytes} from './trace.js'

const programs = {
  mcs48: ['23 29 39 04 03', 'P1', 'a', 41, 'limit'],
  cp1: ['23 29 39 04 03', 'P1', 'a', 41, 'limit'],
  sbc6507: ['A9 FF 85 81 A9 29 85 80 4C 08 10', 'PA', 'a', 41, 'limit'],
  tms1600: ['71 0A 83', 'O', 'a', 9, 'limit'],
  cardiac: ['00 68 01 F8 03 84 00 29', 'CARD', 'acc', 41],
  microtronic: ['01 90 0F E0 0F 00', 'OUT', 'r0', 9],
  i8085: ['3E 25 C6 04 D3 01 76', 'OUT 1', 'a', 41],
  cdp1802: ['7B 61 29 7A 00', 'OUT 1', 'q', 0],
  i8086: ['B0 28 FE C0 E6 00 F4', 'OUT 0', 'ax', 41],
  i8088: ['B0 28 FE C0 E6 00 F4', 'OUT 0', 'ax', 41],
  rv32: ['B7 00 00 10 13 05 90 02 23 80 A0 00 73 00 10 00', 'OUT', 'x10', 41]
}
for (const [id, [, source]] of Object.entries(profiles)) {
  test(id + ' executes edited bytes and keeps stepping independent of other sessions', async () => {
    const [hex, port, reg, expected, reason] = programs[id] || ['74 28 04 F5 90 80 FE', 'P1', 'acc', 41]
    const bytes = parseBytes(hex)
    const cpu = await createLab(id, bytes)
    bytes.fill(0)
    const demo = await createLab(id, parseBytes(source))
    assert.equal(cpu.run(1).steps, 1)
    const editedValue = ['microtronic', 'tms1600'].includes(id) ? 9 : 41
    const output = demo.run(10)
    assert.ok(output.events.some(e => e.value === editedValue + 1 && e.port === port))
    assert.equal(output.reason, reason ?? (!programs[id] ? 'limit' : id === 'cdp1802' ? 'waiting' : 'halted'))
    if (output.reason !== 'limit') assert.deepEqual(demo.run(1), output)
    const result = cpu.run(10)
    assert.equal(result.registers[reg], expected)
    assert.ok(result.events.some(e => e.value === editedValue && e.port === port))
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

for (const [id, source, invalid, input, result] of [
  ['cardiac', '00 04 01 F8 03 84', '1000', '-37', -37],
  ['microtronic', '0F F0 0F E0 0F 00', '10', 'e', 14]
]) {
  test(id + ' resumes input without restarting or losing a pending request', async () => {
    const m = await createLab(id, parseBytes(source))
    assert.throws(() => m.input(input), /No input/)
    const waiting = m.run()
    assert.equal(waiting.reason, 'waiting')
    assert.throws(() => m.input(invalid))
    assert.deepEqual(m.run(), waiting)
    m.input(input)
    const end = m.run()
    assert.equal(end.reason, 'halted')
    assert.equal(end.steps, 3)
    assert.equal(end.events[0].value, result)
    assert.throws(() => m.input(input), /No input/)
  })
}

test('reject truncated words and unsupported program layouts', async () => {
  for (const [id, size] of [['microtronic', 1], ['microtronic', 514], ['cardiac', 3], ['cardiac', 200],
    ['mcs48', 4097], ['cp1', 2049], ['sbc6507', 4097], ['tms1600', 65], ['tms1600', 4097]]) {
    await assert.rejects(createLab(id, new Uint8Array(size)), Error, id)
  }
})

test('6507 honors a full image reset vector and mirrored RIOT addressing', async () => {
  const rom = new Uint8Array(4096)
  rom.set([0x80, 0x10], 0xffc)
  rom.set(parseBytes('A9 0F 8D 81 20 A9 2A 8D 80 20'), 0x80)
  const cpu = await createLab('sbc6507', rom)
  assert.equal(cpu.snapshot().registers.pc, 0x1080)
  assert.deepEqual(cpu.run(4).events, [{step: 4, port: 'PA', value: 10}])
})

test('TMS1600 physical ROM starts on page 15 and follows LFSR order', async () => {
  const rom = new Uint8Array(4096)
  rom.set([0x79, 0x0a, 0x00, 0x83], 0x3c0)
  const cpu = await createLab('tms1600', rom)
  assert.equal(cpu.snapshot().registers.pc, 0x3c0)
  assert.deepEqual(cpu.run(10).events, [{step: 2, port: 'O', value: 10}])
})

test('native trainer listings preserve addresses, comments and entry', async () => {
  const m = await createLab('cardiac', '@12\n10: 900\n12: 580 ; OUT\n900\n80: -022')
  assert.equal(m.snapshot().registers.pc, 12)
  assert.equal(m.run().events[0].value, -22)
  const n = await createLab('microtronic', '00: C10\n10: 1B0 FE0 F00 ; print B')
  assert.equal(n.run().events[0].value, 11)
  await assert.rejects(createLab('cardiac', '12: 001\n12: 002'), /twice/)
  await assert.rejects(createLab('microtronic', '00: XYZ'))
  await assert.rejects(createLab('cp1', '123'))
})

test('browser worker keeps the card reader alive across bad input and repeated requests', async t => {
  const replies = []
  globalThis.self = {postMessage: value => replies.push(value)}
  t.after(() => { delete globalThis.self })
  await import('./lab-worker.js')
  async function send(data) {
    await self.onmessage({data: {limit: 100, ...data}})
    return replies.shift()
  }
  const bytes = '080\n081\n180\n281\n682\n582\n900'
  assert.equal((await send({id: 'cardiac', bytes})).reason, 'waiting')
  assert.match((await send({input: 'x'})).fault, /card/)
  assert.equal((await send({input: '17'})).reason, 'waiting')
  const result = await send({input: '25'})
  assert.equal(result.steps, 7)
  assert.equal(result.events[0].value, 42)
  assert.equal(result.reason, 'halted')
  const reset = await send({id: 'cardiac', bytes, limit: 0})
  assert.deepEqual(reset.events, [])
  assert.equal(reset.steps, 0)
})
