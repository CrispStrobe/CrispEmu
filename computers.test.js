// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computerProfiles, createComputer} from './computers.js'

const bytes = hex => Uint8Array.from(Buffer.from(hex.replaceAll(' ', ''), 'hex'))
async function session(id, hex = computerProfiles[id][1]) {
  const events = []
  const cpu = await createComputer(id, bytes(hex), (...output) => events.push(output))
  return {cpu, events}
}
function advance(cpu, steps) {
  for (let i = 0; i < steps; i++) {
    const stop = cpu.step()
    if (stop) return stop
  }
}

test('KIM-1 loads main RAM, samples PB with PB6 reserved, drives PA and exits on BRK', async () => {
  const {cpu, events} = await session('kim1', 'A9 FF 8D 01 17 AD 02 17 8D 00 17 00')
  assert.equal(cpu.pc(), 0x200)
  assert.equal(cpu.memory()[0x200], 0xa9)
  assert.throws(() => cpu.input('ZZ'), /hexadecimal/)
  cpu.input('6A')
  assert.equal(advance(cpu, 5), 'halted')
  assert.deepEqual(events, [['PA', 42]])
  assert.equal(cpu.read().registers.a, 42)
  assert.equal(cpu.read().display, '020D00')
  assert.equal(cpu.read().cycles, 21)
})

test('Searle MC6850 accepts and echoes one pending byte at a time', async () => {
  const {cpu, events} = await session('searle', 'DB 81 D3 81 76')
  cpu.input('a5')
  assert.throws(() => cpu.input('55'), /pending/)
  assert.equal(advance(cpu, 3), 'halted')
  assert.deepEqual(events, [['ACIA', 165]])
  assert.equal(cpu.read().registers.rxReady, 0)
})

for (const id of ['spectrum48', 'spectrum128']) {
  test(id + ' shows the border and colored paper cells', async () => {
    const {cpu, events} = await session(id)
    assert.equal(advance(cpu, 10), 'halted')
    assert.deepEqual(events, [['ULA', 42]])
    const {width, height, rgba} = cpu.read().video
    assert.deepEqual([width, height], [288, 224])
    const pixel = (x, y) => Array.from(rgba.subarray(4 * (y * width + x), 4 * (y * width + x + 1)))
    assert.deepEqual(pixel(0, 0), [205, 0, 0, 255])
    assert.deepEqual(pixel(120, 112), [255, 0, 0, 255])
    assert.deepEqual(pixel(128, 112), [0, 255, 0, 255])
  })

  test(id + ' protects ROM and samples held keyboard chords', async () => {
    const {cpu} = await session(id, '3E FE 32 00 00 DB FE C3 00 00')
    cpu.input('caps z')
    assert.throws(() => cpu.input('caps unknown'), /Unknown/)
    advance(cpu, 3)
    assert.equal(cpu.memory()[0], 0x3e)
    assert.equal(cpu.read().registers.a, 0xfc)
    cpu.input('release')
    advance(cpu, 4)
    assert.equal(cpu.read().registers.a, 0xff)
  })
}

test('Spectrum 128K debugger follows the current ROM and RAM page', async () => {
  const rom = new Uint8Array(32768)
  rom.set(bytes('01 FD 7F 3E 13 ED 79'))
  rom.set(bytes('3E A5 32 00 C0 76'), 0x4007)
  const cpu = await createComputer('spectrum128', rom, () => {})
  assert.equal(advance(cpu, 6), 'halted')
  assert.equal(cpu.read().registers.page, 3)
  assert.equal(cpu.memory()[7], 0x3e)
  assert.equal(cpu.memory()[0xc000], 0xa5)
})

test('oversize images are rejected before execution', async () => {
  for (const [id, limit] of Object.entries({kim1: 512, searle: 8192, spectrum48: 16384, spectrum128: 32768})) {
    await assert.rejects(createComputer(id, new Uint8Array(limit + 1), () => {}), /exceeds/)
  }
})
