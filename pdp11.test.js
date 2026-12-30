// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createPdp11, pdp11Profiles, RL02_BYTES, rl02Demo, createV7Console, validateV7Command} from './pdp11.js'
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

test('RL02 media survives a refill and the RL11 transfers sector zero by DMA', async () => {
  const diskImage = new Uint8Array(RL02_BYTES)
  diskImage.set([0x2a, 0x07])
  const output = []
  // MOV #255,R2 / SOB R2,1. The controller runs only after a restore.
  const bytes = parseBytes('C2 15 FF 00 81 7E ' + rl02Demo)
  const cpu = await createPdp11('pdp11', bytes, (...event) => output.push(event), {diskImage})
  diskImage.fill(0)
  for (let i = 0; i < 256; i++) assert.equal(cpu.step(), undefined)
  assert.equal(cpu.needsBatch(), true)
  await cpu.prepareRun(100)
  let stop
  for (let i = 0; !stop && i < 100; i++) stop = cpu.step()
  assert.equal(stop, 'halted')
  const {registers} = cpu.read()
  assert.equal(registers.rlcs & 0x8080, 0x80) // controller ready, no error
  assert.equal(registers.rlba, 0o2400) // 256 bytes from octal 2000
  assert.equal(registers.rlda, 1)
  assert.equal(registers.rlmp, 0)
  assert.equal(registers.r0, 0x072a)
  assert.deepEqual(output, [['RAM 0500', 0x072a]])
})

test('RL02 rejects truncated media before starting SIMH', async () => {
  await assert.rejects(createPdp11('pdp11', parseBytes(rl02Demo), assert.fail,
    {diskImage: new Uint8Array(256)}), /10485760.*RL02/)
})

test('RL02 boot steps SIMH’s bootstrap and runs the disk program at zero', async () => {
  const diskImage = new Uint8Array(RL02_BYTES)
  // MOV #1234,R0 / MOV R0,@#500 / HALT
  diskImage.set(parseBytes('C0 15 34 12 1F 10 40 01 00 00'))
  const writes = []
  const cpu = await createPdp11('pdp11', parseBytes('00 00'), (...event) => writes.push(event),
    {diskImage, boot: true})
  assert.equal(cpu.read().boot, 'rl0')
  assert.equal(cpu.pc(), 0o2002)
  assert.equal(cpu.step(), undefined)
  assert.equal(cpu.read().registers.sp, 0o2000)
  for (let i = 0; i < 128 && cpu.pc() !== 0; i++) assert.equal(cpu.step(), undefined)
  assert.equal(cpu.pc(), 0)
  assert.equal(cpu.read().registers.rlda, 4)
  assert.equal(cpu.step(), undefined)
  assert.equal(cpu.read().registers.r0, 0x1234)
  assert.equal(cpu.step(), undefined)
  assert.deepEqual(writes, [['RAM 0500', 0x1234]])
  assert.equal(cpu.step(), 'halted')
  assert.equal(cpu.pc(), 0o12)
})

test('RL02 boot rejects missing media', async () => {
  await assert.rejects(createPdp11('pdp11', null, assert.fail, {boot: true}), /requires an RL02/)
})

test('V7 console checks media and command bounds before launching SIMH', async () => {
  await assert.rejects(createV7Console(new Uint8Array(512)), /UNIX V7 RL02/)
  for (const bad of [null, '', '  ', 'ls\npwd', 'ls\r', 'ls\0', 'é', 'x'.repeat(129)])
    assert.throws(() => validateV7Command(bad), /printable ASCII/)
  validateV7Command('x'.repeat(128))
  validateV7Command('echo "V7 # ready"')
})
