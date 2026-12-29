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
