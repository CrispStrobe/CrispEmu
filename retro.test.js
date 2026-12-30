// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createRetro, keyCode} from './retro.js'

function diskWithByte(value) {
  const disk = new Uint8Array(1024)
  const encode = string => new TextEncoder().encode(string)
  disk.set(encode('EXTENDED CPC DSK File\r\nDisk-Info\r\n'))
  disk.set([1, 1, 0, 0, 3], 0x30)
  disk.set(encode('Track-Info\r\n'), 256)
  disk.set([2, 1, 0x4e, 0xe5], 0x114)
  disk.set([0, 0, 0xc1, 2, 0, 0, 0, 2], 0x118)
  disk.fill(value, 512)
  return disk
}

function cpcRoms() {
  const os = new Uint8Array(16384)
  // Motor on, READ DATA for C=H=0, R=$C1, N=2 and EOT=$C1.
  // Read the first result byte from the data register and store it at $8000.
  const command = [6, 0, 0, 0, 0xc1, 2, 0xc1, 0x4e, 0xff]
  os.set([
    0xf3, 0x01, 0x7e, 0xfa, 0x3e, 1, 0xed, 0x79, 0x01, 0x7f, 0xfb,
    ...command.flatMap(byte => [0x3e, byte, 0xed, 0x79]),
    0xed, 0x78, 0x32, 0, 0x80, 0x76
  ])
  return {os, basic: new Uint8Array(16384)}
}

function c64Roms() {
  const os = new Uint8Array(8192)
  os.set([0xa9, 42, 0x8d, 0, 0xc0, 0x4c, 5, 0xe0])
  os.set([0, 0xe0, 0, 0xe0, 0, 0xe0], 0x1ffa)
  return {os, basic: new Uint8Array(8192), chars: new Uint8Array(4096)}
}

test('CPC boots original ROM and reads the mounted DSK through the FDC', async () => {
  for (const byte of [0xa5, 0x3c]) {
    const guest = await createRetro('cpc6128', {...cpcRoms(), disk: diskWithByte(byte)})
    try {
      assert.equal(guest.run(2).frames, 2)
      assert.equal(guest.peek(0x8000), byte)
    } finally { guest.close() }
  }
})

test('C64 executes a reset ROM, loads a PRG payload and returns an owned frame', async () => {
  const guest = await createRetro('c64', {...c64Roms(), prg: Uint8Array.of(1, 0xc0, 0xb7)})
  const state = guest.run()
  assert.ok(state.cycles > 0)
  assert.equal(guest.peek(0xc000), 42)
  guest.loadProgram()
  assert.equal(guest.peek(0xc001), 0xb7)
  const {width, height, rgba} = guest.video()
  assert.equal(rgba.length, width * height * 4)
  assert.ok(rgba.some(byte => byte === 255))
  guest.close()
  guest.close()
  assert.throws(() => guest.run(), /closed/)
})

test('invalid disks, ROMs, addresses and queues fail with bounded errors', async () => {
  await assert.rejects(createRetro('cpc6128', {...cpcRoms(), disk: new Uint8Array(256)}), /rejected/)
  await assert.rejects(createRetro('c64', {...c64Roms(), chars: new Uint8Array(8192)}), /4096/)
  await assert.rejects(createRetro('c64', {...c64Roms(), prg: Uint8Array.of(255,255,1,1)}), /exceeds/)
  const guest = await createRetro('c64', c64Roms())
  try {
    assert.throws(() => guest.run(601), /600/)
    assert.throws(() => guest.peek(65536), /64 KiB/)
    assert.throws(() => guest.type('A'.repeat(257)), /256/)
    assert.equal(keyCode('c64', 'p'), 80)
    assert.equal(keyCode('c64', 'P'), 112)
    assert.equal(keyCode('cpc6128', 'Enter'), 13)
  } finally { guest.close() }
})
