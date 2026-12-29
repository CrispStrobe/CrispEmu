// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {armProfiles, createArm} from './arm.js'
import {parseBytes} from './trace.js'

function run(cpu, limit) {
  for (let step = 1; step <= limit; step++) {
    const reason = cpu.step()
    if (reason) return [step, reason]
  }
}

for (const [id, sp, clockHz, gpio] of [
  ['stm32f030', 0x20001000, 8000000, 0x48000000],
  ['stm32g030', 0x20002000, 16000000, 0x50000000]
]) {
  const demo = parseBytes(armProfiles[id][1])
  test(id + ' boots from vectors and uses family GPIO and HSI', async () => {
    const events = []
    const cpu = await createArm(id, demo, (...event) => events.push(event))
    assert.equal(cpu.read().registers.sp, sp)
    assert.equal(cpu.read().registers.pc, 0x08000008)
    assert.equal(cpu.read().clockHz, clockHz)
    run(cpu, 7)
    assert.deepEqual(events, [])
    cpu.step()
    assert.deepEqual(events, [['GPIOA ODR', 42]])
    assert.equal(cpu.read().registers.r1, gpio)
    assert.equal(cpu.step(), 'halted')
  })

  test(id + ' detects disabled GPIO and wrong-family addresses', async () => {
    const image = demo.slice()
    image.fill(0, 32, 36) // clear RCC enable mask
    const gated = await createArm(id, image, assert.fail)
    assert.throws(() => run(gated, 8), /GPIOA.*clock off/)
    image[39] = gpio === 0x48000000 ? 0x50 : 0x48
    const unmapped = await createArm(id, image, assert.fail)
    assert.throws(() => run(unmapped, 8), /Unmapped access/)
  })
}

test('STM32 checks flash capacity and Thumb reset vector before execution', async () => {
  const bytes = parseBytes(armProfiles.stm32f030[1])
  await assert.rejects(createArm('stm32f030', bytes.slice(0, 6), assert.fail), /vectors/)
  bytes[4] = 8
  await assert.rejects(createArm('stm32f030', bytes, assert.fail), /Thumb/)
  await assert.rejects(createArm('stm32f030', new Uint8Array(16385), assert.fail), /16384/)
})

test('RP2040 SRAM program changes SIO via SET and XOR and reads the latch back', async () => {
  // LDR r1, =SIO_GPIO_OUT / MOVS r0,#7 / STR [r1,#4] / MOVS r0,#3 /
  // STR [r1,#12] / LDR r2,[r1] / BKPT / NOP / literal
  const bytes = parseBytes('03 49 07 20 48 60 03 20 C8 60 0A 68 00 BE 00 BF 10 00 00 D0')
  const events = []
  const cpu = await createArm('rp2040', bytes, (...event) => events.push(event))
  assert.equal(cpu.read().registers.pc, 0x20000000)
  assert.equal(cpu.read().registers.sp, 0x20042000)
  assert.deepEqual(run(cpu, 7), [7, 'halted'])
  assert.deepEqual(events, [['SIO GPIO_OUT', 7], ['SIO GPIO_OUT', 4]])
  assert.equal(cpu.read().registers.r2, 4)
})

test('undefined instructions fault and WFI waits', async () => {
  const image = parseBytes('00 10 00 20 09 00 00 08 00 DE')
  const invalid = await createArm('stm32f030', image, assert.fail)
  assert.throws(() => invalid.step(), /Undefined Thumb/)
  image.set([0x30, 0xbf], 8)
  const waiting = await createArm('stm32f030', image, assert.fail)
  assert.equal(waiting.step(), 'waiting')
})
