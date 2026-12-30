// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createEsp32, esp32Profiles} from './esp32.js'
import {parseBytes} from './trace.js'
import {createLab} from './lab.js'
import {gpioGuest} from './tools/esp32-gpio.mjs'

for (const [id, mhz] of Object.entries({esp32: 240, esp32c3: 160, esp32c5: 240, esp32c6: 160, esp32p4: 360, esp32s3: 240})) {
  test(id + ' boots the selected model and executes through the UART store', async () => {
    const events = []
    const cpu = await createEsp32(id, parseBytes(esp32Profiles[id][1]), (...event) => events.push(event))
    const xtensa = id === 'esp32' || id === 'esp32s3'
    assert.equal(cpu.read().clockHz, mhz * 1e6)
    for (let i = 0; i < (xtensa ? 3 : 2); i++) assert.equal(cpu.step(), undefined)
    assert.deepEqual(events, [])
    assert.equal(cpu.step(), undefined)
    assert.deepEqual(events, [['UART0', 42]])
    assert.equal(cpu.read().retired, xtensa ? 4 : 3)
    assert.equal(cpu.step(), xtensa ? undefined : 'halted')
  })

  test(id + ' echoes binary UART0 input through the guest FIFO register', async () => {
    // Replace MOVI with L32I a3,a2,0 or ADDI with LW a0,0(x1).
    const hex = esp32Profiles[id][1].replace('32 A0 2A', '32 22 00').replace('13 05 A0 02', '03 A5 00 00')
    const events = []
    const cpu = await createEsp32(id, parseBytes(hex), (...event) => events.push(event))
    assert.throws(() => cpu.input('100'), /hexadecimal UART0/)
    assert.throws(() => cpu.input('xx'), /hexadecimal UART0/)
    cpu.input('A5')
    for (let i = 0; i < 4; i++) if (cpu.step()) break
    assert.deepEqual(events, [['UART0', 0xa5]])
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

const firmware = {firmware: true}

import {c3App, c3Flash, testRom} from './tools/esp-app-fixture.mjs'

test('direct ESP application boot uses the declared entry and initialized data segment', async () => {
  const events = []
  const cpu = await createEsp32('esp32c3', c3App(), (...event) => events.push(event), firmware)
  assert.deepEqual(cpu.read().firmware, {format: 'esp-app', entry: 0x40380040, segments: 2, hash: false})
  for (let i = 0; i < 4; i++) cpu.step()
  assert.deepEqual(events, [['UART0', 0xa5]])
  assert.equal(cpu.step(), 'halted')
})

test('ESP application boot checks chip, segment boundaries, entry, length and integrity', async () => {
  const app = c3App()
  const run = bytes => createEsp32('esp32c3', bytes, assert.fail, firmware)
  await assert.rejects(run(app.with(0, 0)), /application image/)
  await assert.rejects(run(app.with(12, 9)), /chip ID/)
  await assert.rejects(run(app.with(1, 0)), /header/)
  await assert.rejects(run(app.with(4, 0)), /entry point/)
  await assert.rejects(run(app.with(43, 0xff)), /segment length/)
  await assert.rejects(run(app.subarray(0, 40)), /segment header/)
  await assert.rejects(run(app.subarray(0, 77)), /trailing data/)
  await assert.rejects(run(app.with(32, 1)), /checksum/)
  const hashed = new Uint8Array(112)
  hashed.set(app.with(23, 1))
  hashed.set(new Uint8Array(await crypto.subtle.digest('SHA-256', hashed.subarray(0, 80))), 80)
  assert.equal((await run(hashed)).read().firmware.hash, true)
  await assert.rejects(run(hashed.with(111, hashed[111] ^ 1)), /SHA-256/)
  await assert.rejects(run(new Uint8Array(0xf0001)), /983040/)
})

test('ESP32 ROM ELF executes its reset segment and rejects inconsistent headers', async () => {
  const rom = parseBytes(
    '7F 45 4C 46 01 01 01 00 00 00 00 00 00 00 00 00 02 00 5E 00 01 00 00 00 ' +
    '00 04 00 40 34 00 00 00 00 00 00 00 00 00 00 00 34 00 20 00 01 00 28 00 00 00 00 00 ' +
    '01 00 00 00 54 00 00 00 00 04 00 40 00 04 00 40 14 00 00 00 14 00 00 00 05 00 00 00 04 00 00 00 ' +
    '06 01 00 00 00 00 F4 3F 21 FF FF 32 A0 41 32 62 00 06 FF FF')
  const events = []
  const run = bytes => createEsp32('esp32', bytes, (...event) => events.push(event), firmware)
  const cpu = await run(rom)
  assert.equal(rom[46], 40)
  assert.equal(cpu.read().firmware.format, 'xtensa-rom-elf')
  for (let i = 0; i < 4; i++) cpu.step()
  assert.deepEqual(events, [['UART0', 65]])
  await assert.rejects(run(rom.with(18, 243)), /Xtensa ELF32/)
  await assert.rejects(run(rom.with(44, 255)), /program table/)
  await assert.rejects(run(rom.with(24, 4)), /reset vector/)
  await assert.rejects(run(rom.with(76, 4)), /reset vector/)
  await assert.rejects(run(rom.subarray(0, 100)), /load segment/)
})

test('C5, C6, P4 and S3 load RAM application images larger than the raw limit', async () => {
  for (const [id, chip, entry] of [
    ['esp32c5', 23, 0x40800020], ['esp32c6', 13, 0x40800020],
    ['esp32p4', 18, 0x4ff00020], ['esp32s3', 9, 0x40380020]
  ]) {
    const bytes = new Uint8Array(65536 + 48)
    const header = new DataView(bytes.buffer)
    bytes.set([0xe9, 1])
    header.setUint32(4, entry, true)
    header.setUint16(12, chip, true)
    header.setUint32(24, entry, true)
    header.setUint32(28, 65536, true)
    const code = parseBytes(esp32Profiles[id][1])
    bytes.set(code, 32)
    bytes[bytes.length - 1] = code.reduce((sum, byte) => sum ^ byte, 0xef)
    const events = []
    const cpu = await createEsp32(id, bytes, (...event) => events.push(event), firmware)
    assert.equal(cpu.read().firmware.entry, entry)
    for (let i = 0; i < 4; i++) if (cpu.step()) break
    assert.deepEqual(events, [['UART0', 42]], id)
    await assert.rejects(createEsp32(id, bytes, assert.fail), /65536/)
  }
})

const whole = {firmware: true, flash: true}

test('whole flash direct boot runs the C3 application at $10000 with trailing partition data', async () => {
  const events = []
  const flash = c3Flash(0x100001)
  const cpu = await createEsp32('esp32c3', flash, (...event) => events.push(event), whole)
  assert.deepEqual(cpu.read().firmware, {
    format: 'esp-flash', boot: 'app', bytes: flash.length, flashMiB: 2,
    entry: 0x40380040, segments: 2, hash: false, offset: 0x10000
  })
  for (let i = 0; i < 4; i++) cpu.step()
  assert.deepEqual(events, [['UART0', 165]])
  assert.equal(cpu.step(), 'halted')
  assert.equal(flash.at(-1), 0x77)
})

for (const [id, vector, machine] of [
  ['esp32', 0x40000400, 94], ['esp32s3', 0x40000400, 94], ['esp32p4', 0x4fc00000, 243],
  ['esp32c3', 0x40000000, 243], ['esp32c5', 0x40000000, 243], ['esp32c6', 0x40000000, 243]
]) {
  test(id + ' whole flash boot starts at the user ROM reset vector', async () => {
    const events = []
    const rom = testRom(id, vector, machine)
    const cpu = await createEsp32(id, c3Flash(), (...event) => events.push(event), {...whole, rom})
    assert.equal(cpu.read().firmware.boot, 'rom')
    assert.equal(cpu.read().firmware.entry, vector)
    for (let i = 0; i < 4; i++) if (cpu.step()) break
    assert.deepEqual(events, [['UART0', 42]])
  })
}

test('whole flash mode rejects missing and invalid boot inputs', async () => {
  const flash = c3Flash()
  const run = (bytes, options = whole) => createEsp32('esp32c3', bytes, assert.fail, options)
  await assert.rejects(run(flash, {flash: true}), /firmware mode/)
  await assert.rejects(run(flash, {firmware: true, rom: new Uint8Array()}), /whole flash/)
  await assert.rejects(run(flash.subarray(0, 0x10000)), /offset/)
  await assert.rejects(run(flash.with(0x1000c, 9)), /chip ID/)
  await assert.rejects(run(flash.with(0x10020, 0)), /checksum/)
  // An unmapped DRAM address passes the file parser and fails in esp32sim.
  await assert.rejects(run(flash.with(0x1001b, 0x71)), /0x71c80000 not mapped/)
  await assert.rejects(run(flash, {...whole, rom: testRom('esp32', 0x40000400, 94)}), /RISC-V ELF32/)
  await assert.rejects(run(flash, {...whole, rom: testRom('esp32p4', 0x4fc00000, 243)}), /reset vector/)
  await assert.rejects(createEsp32('esp32', flash, assert.fail, whole), /requires a reset ROM/)
})

test('C3 guest reset ROM reads the supplied flash through SPI1, then writes UART0', async () => {
  // SPI1 at $60002000. Set ADDR to $12000, issue FLASH_READ, read W0
  // at +$58 and send the resulting byte to UART0 at $60000000.
  const program = parseBytes('B7 20 00 60 37 21 01 00 23 A2 20 00 37 01 00 80 23 A0 20 00 ' +
    '03 A5 80 05 B7 00 00 60 23 A0 A0 00 73 00 10 00')
  const rom = testRom('esp32c3', 0x40000000, 243, program)
  for (const byte of [0x93, 0x3c]) {
    const events = []
    const flash = c3Flash().with(0x12000, byte)
    const cpu = await createEsp32('esp32c3', flash, (...event) => events.push(event), {...whole, rom})
    for (let i = 0; i < 8; i++) cpu.step()
    assert.equal(cpu.step(), 'halted')
    assert.deepEqual(events, [['UART0', byte]])
  }
})

function assertPulses(state, pin, first) {
  assert.equal(state.reason, 'halted')
  assert.equal(state.retired, state.steps)
  assert.equal(state.registers['gpio' + pin], 0)
  assert.deepEqual(state.events, [first, first + 8].flatMap(step => [
    {step, port: 'GPIO' + pin, value: 1},
    {step: step + 2, port: 'UART0', value: 1 << pin},
    {step: step + 3, port: 'GPIO' + pin, value: 0},
    {step: step + 5, port: 'UART0', value: 0}
  ]))
}

test('C3 direct application selects a GPIO from UART RX and reports the output latch', async () => {
  const {app} = gpioGuest()
  for (const [input, pin] of [['00', 4], ['01', 5]]) {
    const lab = await createLab('esp32c3', app, {firmware: true})
    lab.input(input)
    const high = lab.run(10)
    assert.equal(high.registers['gpio' + pin], 1)
    assert.equal(high.firmware.format, 'esp-app')
    assert.equal(high.firmware.entry, 0x40380040)
    const result = lab.run(30)
    assert.equal(result.steps, 26)
    assertPulses(result, pin, 10)
  }
})

test('C3 reset ROM selects a GPIO from SPI flash independently of the direct app', async () => {
  const {flash, rom} = gpioGuest()
  for (const [selector, pin] of [[1, 5], [0, 4]]) {
    const lab = await createLab('esp32c3', flash.with(0x12000, selector), {firmware: true, flash: true, rom})
    // The app would use this opposite selection from UART0 instead.
    lab.input(selector ? '00' : '01')
    const result = lab.run(40)
    assert.equal(result.firmware.boot, 'rom')
    assert.equal(result.firmware.entry, 0x40000000)
    assert.equal(result.steps, 31)
    assertPulses(result, pin, 15)
  }
})
