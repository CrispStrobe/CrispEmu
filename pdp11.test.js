// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createPdp11, pdp11Profiles} from './pdp11.js'
import {parseBytes} from './trace.js'

test('SIMH records the MOV operand, RAM change and HALT as separate steps', async () => {
  const output = []
  const cpu = await createPdp11('pdp11', parseBytes(pdp11Profiles.pdp11[1]), (...event) => output.push(event))
  assert.equal(cpu.pc(), 0o1000)
  assert.equal(cpu.step(), undefined)
  assert.equal(cpu.read().registers.r0, 42)
  assert.equal(cpu.pc(), 0o1004)
  assert.deepEqual(output, [])
  assert.equal(cpu.step(), undefined)
  assert.deepEqual(output, [['RAM 0500', 42]])
  assert.equal(cpu.step(), 'halted')
  assert.equal(cpu.pc(), 0o1012)
})

test('SIMH loop ends at the advertised trace boundary', async () => {
  // INC R0, BR back to INC
  const cpu = await createPdp11('pdp11', parseBytes('80 0A FE 01'), assert.fail)
  for (let i = 1; i < 128; i++) assert.equal(cpu.step(), undefined)
  assert.equal(cpu.step(), 'trace-end')
  assert.equal(cpu.read().registers.r0, 64)
  assert.equal(cpu.pc(), 0o1000)
})

test('PDP-11 loader requires whole words within the trace memory limit', async () => {
  for (const count of [1, 8194]) await assert.rejects(createPdp11('pdp11', new Uint8Array(count), assert.fail), /words/)
})
