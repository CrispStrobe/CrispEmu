// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {bundledRetroFirmware, retroExamples} from './retro-firmware.js'
import {test} from 'node:test'
import {createRetro, keyCode, typingFramesPerKey} from './retro.js'
import {openD64} from './d64.js'

import {d64Fixture, d64SequentialFixture, diskWithByte, cpcDiskRoms as cpcRoms} from './tools/retro-fixtures.mjs'

function c64Roms() {
  const os = new Uint8Array(8192)
  os.set([0xa9, 42, 0x8d, 0, 0xc0, 0x4c, 5, 0xe0])
  os.set([0, 0xe0, 0, 0xe0, 0, 0xe0], 0x1ffa)
  return {os, basic: new Uint8Array(8192), chars: new Uint8Array(4096)}
}

test('bundled C64 boots into Compact BASIC and prints the arithmetic result', async () => {
  const guest = await createRetro('c64', await bundledRetroFirmware('c64', readFile))
  try {
    guest.loadProgram()
    guest.run(60)
    guest.type(retroExamples.arithmetic + '\n')
    assert.equal(guest.run(100).pendingKeys, 0)
    const screen = Array.from({length: 1000}, (_, offset) => {
      const code = guest.peek(0x0400 + offset)
      return String.fromCharCode(code < 32 ? code + 64 : code)
    }).join('')
    assert.match(screen, /CRISPBASIC COMPACT.*READY.*PRINT 6\*7 +42 +READY/)
  } finally { guest.close() }
})

const cpcDigits42 = [
  '................', '.##.......###...', '.####....##.##..', '.####.......##..',
  '.#####....###...', '...##....##.....', '...##....#####..', '................'
]
function cpcResultPixels({width, rgba}, top) {
  return Array.from({length: 8}, (_, row) => Array.from({length: 16}, (_, column) =>
    rgba[((top + row) * width + 80 + column * 2) * 4] > 40 ? '#' : '.').join(''))
}

test('bundled CPC boots into Compact BASIC and renders the arithmetic result', async () => {
  const guest = await createRetro('cpc6128', await bundledRetroFirmware('cpc6128', readFile))
  try {
    guest.run(60)
    guest.type(retroExamples.arithmetic + '\n')
    assert.equal(guest.run(100).pendingKeys, 0)
    // The result is on the fourth text row. Sample both digits without
    // including the blinking cursor.
    assert.deepEqual(cpcResultPixels(guest.video(), 61), cpcDigits42)
  } finally { guest.close() }
})

test('queued CPC examples survive scrolling and accept numeric input', async () => {
  const guest = await createRetro('cpc6128', await bundledRetroFirmware('cpc6128', readFile))
  try {
    guest.run(60)
    for (const id of ['squares', 'fibonacci', 'tiles']) {
      const command = retroExamples[id] + '\n' + (id === 'tiles' ? '6\n' : '')
      guest.type(command)
      assert.equal(guest.run(command.length * typingFramesPerKey('cpc6128') + 60).pendingKeys, 0)
    }
    // Both earlier examples pushed the tile calculator output down to row 23.
    assert.deepEqual(cpcResultPixels(guest.video(), 221), cpcDigits42)
  } finally { guest.close() }
})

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
  await assert.rejects(createRetro('cpc6128', {...cpcRoms(), disk: new Uint8Array(512)}), /rejected/)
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

test('CPC swaps and ejects drive A while a rejected swap preserves its predecessor', async () => {
  const guest = await createRetro('cpc6128', {...cpcRoms(), disk: diskWithByte(1)})
  try {
    guest.ejectDisk()
    guest.mountDisk(diskWithByte(0xb7))
    assert.throws(() => guest.mountDisk(new Uint8Array(512)), /rejected/)
    guest.run(2)
    assert.equal(guest.peek(0x8000), 0xb7)
  } finally { guest.close() }
  const empty = await createRetro('cpc6128', {...cpcRoms(), disk: diskWithByte(0xb7)})
  try {
    empty.ejectDisk()
    empty.run(2)
    assert.equal(empty.peek(0x8000) & 0x48, 0x48)
  } finally { empty.close() }
})

test('C64 exposes actual SID samples and independent joystick ports through the CIA', async () => {
  const roms = c64Roms()
  const tone = [
    0xa9, 0x30, 0x8d, 0, 0xd4, 0xa9, 0x20, 0x8d, 1, 0xd4,
    0xa9, 0xf0, 0x8d, 6, 0xd4, 0xa9, 0x21, 0x8d, 4, 0xd4,
    0xa9, 15, 0x8d, 0x18, 0xd4
  ]
  roms.os.set([...tone, 0xad, 0, 0xdc, 0x8d, 2, 0xc0, 0xad, 1, 0xdc, 0x8d, 3, 0xc0,
    0x4c, tone.length, 0xe0])
  const guest = await createRetro('c64', roms)
  const blocks = []
  try {
    guest.setJoystick(1, 16)
    guest.setJoystick(2, 5)
    guest.run(5, {onAudio(samples, rate) {
      assert.equal(rate, 44100)
      assert.ok(samples instanceof Float32Array)
      blocks.push(samples)
    }})
    assert.equal(guest.peek(0xc002) & 31, 31 ^ 5)
    assert.equal(guest.peek(0xc003) & 31, 31 ^ 16)
    assert.ok(blocks.some(samples => samples.some(sample => Math.abs(sample) > 0.001)))
    guest.setJoystick(1, 0)
    guest.setJoystick(2, 0)
    guest.run()
    assert.equal(guest.peek(0xc002) & 31, 31)
    assert.equal(guest.peek(0xc003) & 31, 31)
    assert.throws(() => guest.setJoystick(1, 32), /0–31/)
  } finally { guest.close() }
})

test('CPC programs the PSG through its PPI and supplies audio blocks', async () => {
  const {os, basic} = cpcRoms()
  const write = (port, byte) => [0x01, 0, port, 0x3e, byte, 0xed, 0x79]
  const psg = (register, value) => [
    ...write(0xf4, register), ...write(0xf6, 0xc0), ...write(0xf6, 0),
    ...write(0xf4, value), ...write(0xf6, 0x80), ...write(0xf6, 0)
  ]
  os.set([
    0xf3, ...write(0xf7, 0x82),
    ...psg(0, 0x20), ...psg(1, 0), ...psg(7, 0xfe), ...psg(8, 15), 0x76
  ])
  const guest = await createRetro('cpc6128', {os, basic})
  let samplesWithSignal = 0
  try {
    guest.run(4, {onAudio(samples) {
      samplesWithSignal += samples.filter(sample => Math.abs(sample) > 0.001).length
    }})
    assert.ok(samplesWithSignal > 0)
  } finally { guest.close() }
})

test('CPC saves completed FDC writes and fresh machines read both DSK formats', async () => {
  for (const extended of [false, true]) {
    const disk = diskWithByte(1, extended)
    const writer = await createRetro('cpc6128', {...cpcRoms(0x5a), disk})
    let saved
    try {
      writer.run(2)
      saved = writer.saveDisk()
      assert.deepEqual(saved.subarray(0, 512), disk.subarray(0, 512))
      assert.ok(saved.subarray(512).every(byte => byte === 0x5a))
      assert.ok(disk.subarray(512).every(byte => byte === 1))
      saved[513] = 0xff
      assert.equal(writer.saveDisk()[513], 0x5a, 'the export must be an owned copy')
    } finally { writer.close() }

    const reader = await createRetro('cpc6128', {...cpcRoms(), disk: saved})
    try {
      reader.run(2)
      assert.equal(reader.peek(0x8000), 0x5a)
    } finally { reader.close() }
  }
})

test('CPC export rejects incomplete FDC writes and absent media', async () => {
  const guest = await createRetro('cpc6128', cpcRoms(0x5a, true))
  try {
    assert.throws(() => guest.saveDisk(), /mount a disk/i)
    guest.mountDisk(diskWithByte(1))
    guest.run(2)
    assert.throws(() => guest.saveDisk(), /transfer to finish/i)
  } finally { guest.close() }
})

test('C64 KERNAL LOAD relocates bytes and VERIFY reports matches without changing RAM', async () => {
  const {image, program} = d64Fixture()
  const roms = c64Roms()
  roms.os.set(new TextEncoder().encode('RUN ME'), 0x100)
  // Initialize SETNAM/SETLFS workspace and the standard ILOAD vector.
  // Call the KERNAL entry with A=0 for LOAD and A=1 for VERIFY.
  const store = (address, value) => [0xa9, value, 0x8d, address & 255, address >> 8]
  const setup = [[0x0330, 0xa5], [0x0331, 0xf4], [0xb7, 6], [0xba, 8],
    [0xbb, 0], [0xbc, 0xe1]].flatMap(([address, value]) => store(address, value))
  const call = mode => [0xa9, mode, 0xa2, 0, 0xa0, 0xc1, 0x20, 0xd5, 0xff]
  roms.os.set([
    ...setup, ...call(0),
    0x8e, 1, 0xc0, 0x8c, 2, 0xc0, 0x08, 0x68, 0x8d, 3, 0xc0,
    ...call(1), 0xa5, 0x90, 0x8d, 4, 0xc0,
    ...store(0xc100, 0x5a), ...call(1), 0xa5, 0x90, 0x8d, 5, 0xc0, 0x02
  ])
  const guest = await createRetro('c64', {...roms, drive8: image})
  try {
    assert.throws(() => guest.mountDrive8(image, {writable: true}), /standard directory entries/)
    const transfer = {filename: 'RUN ME', address: 0xc100, bytes: program.length - 2}
    assert.deepEqual(guest.run(1).drive8, transfer)
    assert.deepEqual(guest.run(1).drive8, {...transfer, verified: true})
    assert.deepEqual(guest.run(2).drive8, {...transfer, verified: false})
    assert.equal(guest.peek(0xc003) & 1, 0)
    assert.equal(guest.peek(0xc001) | guest.peek(0xc002) << 8, 0xc100 + program.length - 2)
    assert.equal(guest.peek(0xc004), 0x40)
    assert.equal(guest.peek(0xc005), 0x50)
    assert.equal(guest.peek(0xc100), 0x5a, 'VERIFY leaves the changed byte intact')
    assert.deepEqual(Uint8Array.from(program.subarray(3), (_, i) => guest.peek(0xc101 + i)), program.subarray(3))
  } finally { guest.close() }
})

test('C64 sequential KERNAL channels read across sectors and close at end of information', async () => {
  const {image, data} = d64SequentialFixture()
  const roms = c64Roms()
  roms.os.set(new TextEncoder().encode('TEXT,S,R'), 0x100)
  const store = (address, value) => [0xa9, value, 0x8d, address & 255, address >> 8]
  const setup = [[0xb7, 8], [0xb8, 2], [0xb9, 2], [0xba, 8], [0xbb, 0], [0xbc, 0xe1]]
    .flatMap(([address, value]) => store(address, value))
  roms.os.set([
    ...setup, 0x20, 0x4a, 0xf3,             // OPEN
    0xa2, 2, 0x20, 0x0e, 0xf2,             // CHKIN
    0xa0, 0, 0x20, 0x57, 0xf1,             // loop: CHRIN
    0x99, 0, 0xc1, 0xc8, 0xd0, 0xf7,       // copy 256 bytes to RAM
    0xa5, 0x90, 0x8d, 0, 0xc0,             // record READST workspace
    0xa9, 2, 0x20, 0x91, 0xf2,             // CLOSE
    0xa5, 0x98, 0x8d, 1, 0xc0, 0x02       // record file count and halt
  ])
  const guest = await createRetro('c64', {...roms, drive8: image})
  try {
    assert.deepEqual(guest.run(2).drive8Open, {filename: 'TEXT,S,R', logicalFile: 2, bytes: 256})
    assert.deepEqual(Uint8Array.from(data, (_, i) => guest.peek(0xc100 + i)), data)
    assert.equal(guest.peek(0xc000), 0x40)
    assert.equal(guest.peek(0xc001), 0)
    assert.equal(guest.peek(0x99), 0)
  } finally { guest.close() }
})

test('C64 sequential output commits a multi-sector file only when CLOSE executes', async () => {
  const roms = c64Roms()
  roms.os.set(new TextEncoder().encode('NOTES,S,W'), 0x100)
  const store = (address, value) => [0xa9, value, 0x8d, address & 255, address >> 8]
  const setup = [[0xb7, 9], [0xb8, 2], [0xb9, 2], [0xba, 8], [0xbb, 0], [0xbc, 0xe1]]
    .flatMap(([address, value]) => store(address, value))
  roms.os.set([
    ...setup, 0x20, 0x4a, 0xf3,             // OPEN
    0xa2, 2, 0x20, 0x50, 0xf2,             // CHKOUT
    0xa0, 0, 0xa9, 65, 0x20, 0xca, 0xf1,   // write 256 A bytes through CHROUT
    0xc8, 0xd0, 0xfa,
    0xa9, 2, 0x20, 0x91, 0xf2,             // CLOSE
    0xa5, 0x98, 0x8d, 0, 0xc0, 0x02       // record file count and halt
  ])
  const guest = await createRetro('c64', {...roms, newDrive8: 'CLASS DISK'})
  try {
    assert.deepEqual(guest.run(1).drive8Open, {filename: 'NOTES,S,W', logicalFile: 2, mode: 'write'})
    assert.equal(openD64(guest.exportDrive8()).fileCount, 0)
    assert.deepEqual(guest.run(2).drive8Save, {filename: 'NOTES', sequence: 1, bytes: 256, type: 'SEQ'})
    const disk = openD64(guest.exportDrive8())
    assert.deepEqual(disk.readSequential('NOTES'), new Uint8Array(256).fill(65))
    assert.equal(guest.peek(0xc000), 0)
    assert.equal(guest.peek(0x9a), 3)
  } finally { guest.close() }
})
