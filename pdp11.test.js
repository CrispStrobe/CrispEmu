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

test('SIMH restores a loop across batches without duplicating writes', async () => {
  // MOV #86,R1 / INC @#500 / INC R0 / SOB R1,4 / HALT
  const code = parseBytes('C1 15 56 00 9F 0A 40 01 80 0A 44 7E 00 00')
  const writes = []
  const cpu = await createPdp11('pdp11', code, (_, value) => writes.push(value))
  for (let i = 0; i < 256; i++) assert.equal(cpu.step(), undefined)
  assert.equal(cpu.needsBatch(), true)
  assert.equal(cpu.read().registers.r0, 85)
  assert.equal(cpu.read().ram0500, 85)
  await cpu.prepareRun(4)
  assert.equal(cpu.needsBatch(), false)
  assert.equal(cpu.read().bufferedUntil, 260)
  assert.equal(writes.length, 85)
  for (let i = 0; i < 3; i++) assert.equal(cpu.step(), undefined)
  assert.equal(cpu.step(), 'halted')
  assert.equal(cpu.read().registers.r0, 86)
  assert.deepEqual(writes, Array.from({length: 86}, (_, i) => i + 1))
})

test('PDP-11 loader requires whole words within the trace memory limit', async () => {
  for (const count of [1, 8194]) await assert.rejects(createPdp11('pdp11', new Uint8Array(count), assert.fail), /words/)
})
