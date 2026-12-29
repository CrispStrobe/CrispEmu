// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createLab, profiles} from './lab.js'
import {parseBytes} from './trace.js'

test('LX106 reports latch transitions once and advances its virtual clock', async () => {
  const cpu = await createLab('esp8266', parseBytes(profiles.esp8266[1]))
  assert.equal(cpu.run(3).registers.a3, 0x60000300)
  assert.deepEqual(cpu.run(1).events, [{step: 4, port: 'GPIO_OUT', value: 42}])
  const state = cpu.run(10)
  assert.equal(state.cycles, 14)
  assert.equal(state.events.length, 1)
})

test('LX106 rejects oversized images and stops on IRAM escape', async () => {
  await assert.rejects(createLab('esp8266', new Uint8Array(32769)), /IRAM/)
  const cpu = await createLab('esp8266', parseBytes('06 FE FF'))
  const end = cpu.run(4)
  assert.equal(end.reason, 'fault')
  assert.match(end.fault, /IRAM/)
})
