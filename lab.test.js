// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createLab, imageLimit, profiles} from './lab.js'
import {parseBytes} from './trace.js'

const edited = 'B8 29 00 A3 00 05 A1 00 05 F4'
import {avrProfiles} from './avr.js'
const programs = {
  cpm64k: ['3E 29 D3 81 C9','ACIA','a',41],
  pdp11: ['C0 15 29 00 1F 10 40 01 00 00', 'RAM 0500', 'r0', 41],
  kim1: ['A9 FF 8D 01 17 A9 29 8D 00 17 00','PA','a',41],
  spectrum48: ['3E 29 D3 FE 76','ULA','a',41],
  spectrum128: ['3E 29 D3 FE 76','ULA','a',41],
  searle: ['3E 29 D3 81 76','ACIA','a',41],
  ...Object.fromEntries(['esp32c3','esp32c5','esp32c6','esp32p4'].map(id =>
    [id, [profiles[id][1].replace('A0 02','90 02'), 'UART0','uart0',41]])),
  esp32: [profiles.esp32[1].replace('2A','29'),'UART0','uart0',41,'limit'],
  esp32s3: [profiles.esp32s3[1].replace('2A','29'),'UART0','uart0',41,'limit'],
  ...Object.fromEntries(Object.keys(avrProfiles).map(id => [id, ['0F EF 04 B9 09 E2 05 B9 FF CF', 'PORTB', 'r16', 41, 'limit']])),
  ...Object.fromEntries(['stm32f030', 'stm32g030'].map(id => [id, [profiles[id][1].replace('2A 20', '29 20'), 'GPIOA ODR', 'r0', 41]])),
  rp2040: ['01 49 29 20 08 60 00 BE 10 00 00 D0', 'SIO GPIO_OUT', 'r0', 41],
  m68000: ['00 20 00 00 00 00 00 08 70 29 13 C0 00 F0 00 02 60 FE', 'UART', 'd0', 41, 'limit'],
  '8052': ['74 28 04 F5 90 80 FE', 'P1', 'acc', 41, 'limit'],
  esp8266: [profiles.esp8266[1].replace('A0 2A', 'A0 29'), 'GPIO_OUT', 'a2', 41, 'limit'],
  m6809: ['86 29 B7 A0 01 20 FE', 'ACIA', 'a', 41, 'limit'],
  i80286: [edited, 'RAM 0500', 'ax', 41],
  i80386: [edited, 'RAM 0500', 'eax', 41],
  harris286: [edited, 'RAM 0500', 'ax', 41],
  i80386dx: [edited, 'RAM 0500', 'eax', 41],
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
  rv32uart: [profiles.rv32uart[1].replace('A0 02','90 02'), 'UART', 'x10', 41],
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

for (const id of ['harris286', 'i80386dx']) {
  const example = parseBytes(profiles[id][1])
  test(id + ' has matching physical transfers by tick and instruction with READY delayed', async () => {
    const reference = await createLab(id, example, {solver: 'reference', hold: 12})
    const compiled = await createLab(id, example, {solver: 'compiled', phase: true, hold: 12})
    const initial = compiled.run(1)
    assert.equal(initial.retired, 0)
    assert.equal(initial.ticks, 1)
    const expected = reference.run(8)
    const actual = compiled.run(128)
    assert.equal(expected.reason, 'halted')
    assert.equal(actual.reason, 'halted')
    assert.equal(actual.retired, 5)
    assert.equal(actual.steps, actual.ticks)
    assert.equal(actual.ticks, expected.ticks)
    assert.deepEqual(actual.registers, expected.registers)
    assert.deepEqual(actual.transfers, expected.transfers)
    const reset = actual.transfers[0]
    assert.equal(reset.address, id === 'harris286' ? 0xfffff0 : 0xfffffff0)
    assert.equal(reset.value, 0xea)
    assert.ok(reset.waits > 0)
    assert.deepEqual(actual.transfers.filter(t => t.address === 0x500).map(t => t.kind),
      ['memory-write', 'memory-read'])
    assert.equal(actual.events[0].value, 42)
    actual.transfers[0].value = 0
    assert.equal(compiled.snapshot().transfers[0].value, 0xea)
  })
  test(id + ' has no hidden memory fallback with RAM D0 open', async () => {
    for (const solver of ['reference', 'compiled']) {
      const session = await createLab(id, example, {solver, disconnect: true})
      const state = session.run(8)
      assert.equal(state.reason, 'fault')
      assert.match(state.fault, /FLOATING: ram0.d0/)
      assert.equal(state.events.length, 0)
      assert.deepEqual(session.run(), state)
    }
  })
  test(id + ' rejects overlap and invalid bus settings', async () => {
    await assert.rejects(createLab(id, new Uint8Array(0xfef1)), /reset vector/)
    await assert.rejects(createLab(id, example, {hold: -1}), /READY/)
    await assert.rejects(createLab(id, example, {solver: 'invented'}), /solver/)
  })
}

test('functional x86 refuses wire options and executes port output', async () => {
  for (const id of ['i80286', 'i80386']) {
    const bytes = parseBytes('B0 31 E6 80 F4')
    await assert.rejects(createLab(id, bytes, {disconnect: true}), /wired/)
    const m = await createLab(id, bytes)
    assert.deepEqual(m.run().events, [{step: 2, port: 'OUT 128', value: 49}])
  }
})

test('MC6809 ACIA accepts a new character once the previous byte has been read', async () => {
  const m = await createLab('m6809', parseBytes('B6 A0 01 B7 A0 01 20 F8'))
  assert.throws(() => m.input('100'), /hexadecimal/)
  m.input('41')
  assert.throws(() => m.input('42'), /pending/)
  assert.equal(m.run(3).registers.rxReady, 0)
  m.input('42')
  assert.deepEqual(m.run(3).events.map(e => e.value), [65, 66])
  await assert.rejects(createLab('m6809', new Uint8Array(4097)), /4096/)
  const bad = await createLab('m6809', Uint8Array.of(0x01))
  assert.equal(bad.run().reason, 'fault')
})

test('Microtronic retains program display during a loop and stops on the halt address', async () => {
  const panel = await createLab('microtronic', '1A0 F10 C02')
  assert.equal(panel.run(3).display.trim(), 'A')
  assert.equal(panel.run(20).display.trim(), 'A')
  const interactive = await createLab('microtronic', 'FF0 F10 F00')
  assert.equal(interactive.run(2).reason, 'waiting')
  interactive.input('B')
  assert.equal(interactive.run(1).display.trim(), 'B')
  const end = interactive.run(1)
  assert.equal(end.reason, 'halted')
  assert.equal(end.registers.pc, 2)
})

test('68000 accepts further UART input in the running lab session', async () => {
  const console = await createLab('m68000', parseBytes('00 20 00 00 00 00 00 08 10 39 00 F0 00 02 13 C0 00 F0 00 02 60 F2'))
  for (const byte of ['41', '42']) {
    console.input(byte)
    assert.equal(console.run(3).events.at(-1).value, parseInt(byte, 16))
  }
})

test('ATmega2560 can jump beyond 64 KiB without relaxing limits for other targets', async () => {
  const size = imageLimit('atmega2560')
  assert.equal(size, 262144)
  const bytes = new Uint8Array(size)
  bytes.set([0x0d, 0x94, 0x00, 0x00]) // JMP $10000 in words
  bytes.set([0x0a, 0xe2], 0x20000)
  const session = await createLab('atmega2560', bytes)
  assert.equal(session.run(2).registers.r16, 42)
  await assert.rejects(createLab('atmega2560', new Uint8Array(size + 1)))
  await assert.rejects(createLab('atmega328p', bytes))
  assert.equal(imageLimit('8051'), 65536)
})

test('8085 input latches persist through reads and vectored interrupts wake HLT', async () => {
  for (const [irq, vector] of [['TRAP', 0x24], ['RST55', 0x2c], ['RST65', 0x34], ['RST75', 0x3c]]) {
    const bytes = new Uint8Array(65)
    bytes.set(parseBytes('DB FF D3 01 FB 00 76'))
    bytes.set(parseBytes('DB FF D3 02 76'), vector)
    const s = await createLab('i8085', bytes)
    s.input('INFF=BA')
    assert.equal(s.run().reason, 'halted')
    assert.throws(() => s.input('RST85'))
    s.input(irq)
    const result = s.run()
    assert.equal(result.reason, 'halted')
    assert.deepEqual(result.events.map(e => [e.port, e.value]), [['OUT 1', 186], [irq, vector], ['OUT 2', 186]])
  }
})

test('8085 keeps disabled maskable interrupts pending and accepts TRAP', async () => {
  const s = await createLab('i8085', parseBytes('76'))
  s.run()
  s.input('RST75')
  assert.equal(s.run().reason, 'halted')
  s.input('trap')
  assert.equal(s.run(1).registers.pc, 0x24)
})

test('1802 flag branches select port input and DMA wakes IDL at the next R0', async () => {
  const s = await createLab('cdp1802', parseBytes('34 03 00 69 00 00 7B 00'))
  assert.throws(() => s.input('IN0=23'))
  assert.throws(() => s.input('IN8=23'))
  s.input('IN1=00')
  s.input('EF1=1')
  assert.equal(s.run().registers.pc, 5)
  s.input('DMA=42')
  const result = s.run(2, {memory:'5'})
  assert.equal(result.memory.bytes[0], 0x42)
  assert.equal(result.registers.q, 1)
  assert.equal(result.reason, 'waiting')
})

test('firmware is explicit and restricted to ESP32 devices', async () => {
  const {c3App} = await import('./tools/esp-app-fixture.mjs')
  const s = await createLab('esp32c3', c3App(), {firmware: true})
  const result = s.run()
  assert.equal(result.firmware.entry, 0x40380040)
  assert.equal(result.events[0].value, 165)
  assert.equal(imageLimit('esp32c3'), 65536)
  assert.equal(imageLimit('esp32c3', true), 0xf0000)
  await assert.rejects(createLab('i8085', c3App(), {firmware:true}), /ESP32/)
  await assert.rejects(createLab('esp32c3', c3App(), {firmware:'false'}), /boolean/)
})

test('Intel HEX handles extended linear and segment addresses without wrapping', async () => {
  const {intelHex} = await import('./intel-hex.js')
  const {loadIntelHex} = await import('./lab.js')
  const image = new Uint8Array(262144).fill(255)
  for (let bank = 0; bank < 4; bank++) image[bank * 65536] = bank
  image[262143] = 123
  const source = intelHex(image)
  assert.deepEqual(loadIntelHex('atmega2560', source), image)
  assert.throws(() => loadIntelHex('atmega328p', source), /exceeds flash/)
  const sparse = ':020000020001FB\r\n:010001002AD4\r\n:00000001FF'
  assert.deepEqual(loadIntelHex('8051', sparse), Uint8Array.of(...Array(17).fill(255), 42))
  assert.deepEqual(loadIntelHex('atmega328p', ':010000002AD5\n:00000001FF'), Uint8Array.of(42,255))
})

test('Intel HEX rejects damaged records, overlap, missing EOF and wrong profiles', async () => {
  const {loadIntelHex} = await import('./lab.js')
  const row = ':010000002AD5\n'
  const eof = ':00000001FF'
  for (const [source, reason] of [[row,/EOF/],[row+row+eof,/overlap/],[row+eof+'\n'+row,/after EOF/],
    [':010000002AD6',/checksum/],[':020000002AD5',/byte count/],[':GG',/invalid record/],
    [':0400000500000001F6',/start address/]]) assert.throws(() => loadIntelHex('8051',source),reason)
  assert.throws(() => loadIntelHex('pdp11',row+eof), /requires AVR/)
})

test('Intel HEX programs run on every supported MCU profile', async () => {
  const {intelHex} = await import('./intel-hex.js')
  const {acceptsIntelHex, loadIntelHex} = await import('./lab.js')
  const ids = Object.keys(profiles).filter(acceptsIntelHex)
  assert.equal(ids.length, 19)
  for (const id of ids) {
    const bytes = loadIntelHex(id, intelHex(parseBytes(profiles[id][1])))
    const cpu = await createLab(id, bytes)
    assert.ok(cpu.run(8).events.some(e => e.value === 42), id)
  }
})

test('disk boot and flash selections reject contradictory inputs', async () => {
  const bytes = Uint8Array.of(0,0)
  await assert.rejects(createLab('pdp11', null, {boot:true}), /RL02/)
  await assert.rejects(createLab('pdp11', bytes, {boot:true,diskImage:bytes}), /instead of program/)
  await assert.rejects(createLab('esp32', bytes, {flash:true}), /firmware/)
  await assert.rejects(createLab('esp32c3', bytes, {rom:bytes}), /flash/)
  await assert.rejects(createLab('i8085', bytes, {flash:true, firmware:true}), /ESP32/)
})
