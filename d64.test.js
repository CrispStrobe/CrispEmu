// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createD64, openD64} from './d64.js'
import {d64Fixture} from './tools/retro-fixtures.mjs'

test('D64 reads standard and extended geometries with or without error maps', () => {
  for (const tracks of [35, 40, 42]) for (const errors of [false, true]) {
    const {image, program} = d64Fixture(tracks, errors)
    const disk = openD64(image)
    assert.equal(disk.title, 'CRISPEMU')
    assert.equal(disk.tracks, tracks)
    assert.deepEqual(disk.entries, [
      {number: 1, name: 'RUN ME', blocks: 1},
      {number: 2, name: 'TWO BLOCKS', blocks: 2}
    ])
    assert.deepEqual(disk.readPrg(1), program)
    const file = disk.readPrg(2)
    assert.equal(file.length, 256)
    assert.deepEqual(file.subarray(254), Uint8Array.of(0x39, 0x72))
    assert.ok(file.subarray(2, 254).every(value => value === 0x5a))
    image.fill(0)
    file.fill(0)
    assert.deepEqual(disk.readPrg(1), program)
    assert.equal(disk.readPrg(2)[2], 0x5a)
  }
})

test('D64 follows linked directory sectors and bounds both chains', () => {
  const {image, directory} = d64Fixture()
  image.set([18, 2], directory)
  image.set([0, 0xff, 0x82, 1, 0, 65], directory + 256)
  image.fill(0xa0, directory + 262, directory + 277)
  assert.equal(openD64(image).entries.at(-1).name, 'A')
  assert.throws(() => openD64(image.with(directory + 256, 18).with(directory + 257, 1)), /directory chain/)
  assert.throws(() => openD64(image.with(512, 1).with(513, 1)).readPrg(2), /file chain/)
  assert.throws(() => openD64(image.with(256, 43)).readPrg(2), /Invalid D64 sector/)
  assert.throws(() => openD64(image.with(257, 21)).readPrg(2), /Invalid D64 sector/)
  assert.throws(() => openD64(image.with(513, 0)).readPrg(2), /final sector length/)
  assert.throws(() => openD64(image.subarray(0, -1)), /tracks|track/)
  assert.throws(() => openD64(image).readPrg(0), /PRG entry/)
})

test('D64 consults error bytes for directory and selected program sectors', () => {
  const {image, directory} = d64Fixture(35, true)
  assert.throws(() => openD64(image.with(174848 + directory / 256, 2)), /error map/)
  const disk = openD64(image.with(174848 + 2, 2))
  assert.equal(disk.entries.length, 2)
  assert.ok(disk.readPrg(1).length)
  assert.throws(() => disk.readPrg(2), /error map/)
})

test('D64 supports exact names, wildcards and relocated BASIC directory links', () => {
  const {image} = d64Fixture()
  const disk = openD64(image)
  const encode = name => new TextEncoder().encode(name)
  assert.equal(disk.findPrg(encode('RUN ME')), 1)
  assert.equal(disk.findPrg(encode('T?O*')), 2)
  assert.equal(disk.findPrg(encode('RUN')), undefined)
  const listing = disk.directoryPrg(0xc000)
  const word = at => listing[at] | listing[at + 1] << 8
  assert.equal(word(0), 0xc000)
  let offset = 2
  for (const number of [0, 1, 2]) {
    const next = word(offset) - 0xc000 + 2
    assert.equal(word(offset + 2), number)
    assert.equal(listing[next - 1], 0)
    offset = next
  }
  assert.equal(word(offset), 0)
  assert.throws(() => disk.directoryPrg(0xfffe), /exceeds/)
})

test('new D64 saves multi-sector PRGs, extends the directory and preserves older files', () => {
  const disk = createD64('Class disk')
  const encode = name => new TextEncoder().encode(name)
  const {image} = d64Fixture()
  const program = openD64(image).readPrg(2)
  for (let i = 1; i <= 9; i++) disk.savePrg(encode('FILE ' + i), program)
  const snapshot = disk.snapshot()
  const reopened = openD64(snapshot)
  assert.equal(reopened.title, 'CLASS DISK')
  assert.equal(reopened.entries.length, 9)
  assert.equal(reopened.entries[8].blocks, 2)
  for (let i = 1; i <= 9; i++) assert.deepEqual(reopened.readPrg(i), program)
  assert.throws(() => disk.savePrg(encode('FILE 1'), program), /already exists/)
  assert.throws(() => disk.savePrg(encode('@FILE'), program), /DOS syntax/)
  assert.deepEqual(disk.snapshot(), snapshot)
  snapshot.fill(0)
  assert.equal(openD64(disk.snapshot()).entries.length, 9)
})

test('a failed D64 save never changes the disk or the BAM', () => {
  const disk = createD64()
  const program = new Uint8Array(65537).fill(42, 2)
  disk.savePrg(Uint8Array.of(65), program)
  disk.savePrg(Uint8Array.of(66), program)
  const before = disk.snapshot()
  assert.throws(() => disk.savePrg(Uint8Array.of(67), program), /disk is full/)
  assert.deepEqual(disk.snapshot(), before)
  assert.equal(openD64(before).entries.length, 2)
})
