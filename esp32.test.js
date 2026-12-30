// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createEsp32, esp32Profiles} from './esp32.js'
import {parseBytes} from './trace.js'

for (const [id, mhz] of Object.entries({esp32c3: 160, esp32c5: 240, esp32c6: 160, esp32p4: 360, esp32s3: 240})) {
  test(id + ' boots the selected model and executes through the UART store', async () => {
    const events = []
    const cpu = await createEsp32(id, parseBytes(esp32Profiles[id][1]), (...event) => events.push(event))
    const xtensa = id === 'esp32s3'
    assert.equal(cpu.read().clockHz, mhz * 1e6)
    for (let i = 0; i < (xtensa ? 3 : 2); i++) assert.equal(cpu.step(), undefined)
    assert.deepEqual(events, [])
    assert.equal(cpu.step(), undefined)
    assert.deepEqual(events, [['UART0', 42]])
    assert.equal(cpu.read().retired, xtensa ? 4 : 3)
    assert.equal(cpu.step(), xtensa ? undefined : 'halted')
  })
}

test('C3 and P4 use distinct UART addresses', async () => {
  // A store to the C3 address is not a P4 UART transmission.
  const cpu = await createEsp32('esp32p4', parseBytes(esp32Profiles.esp32c3[1]), assert.fail)
  for (let i = 0; i < 3; i++) cpu.step()
  assert.deepEqual(cpu.read().registers, {})
})

test('C5 reports binary UART bytes, including repeated values and zero', async () => {
  // LUI x1,0x60000 / ADDI a0,x0,255 / SW a0 twice / SW x0 / EBREAK.
  const program = parseBytes('B7 00 00 60 13 05 F0 0F 23 A0 A0 00 23 A0 A0 00 23 A0 00 00 73 00 10 00')
  const output = []
  const cpu = await createEsp32('esp32c5', program, (_, value) => output.push(value))
  for (let i = 0; i < 5; i++) cpu.step()
  assert.deepEqual(output, [255, 255, 0])
  assert.equal(cpu.read().registers.uart0, 0)
  assert.equal(cpu.step(), 'halted')
})
