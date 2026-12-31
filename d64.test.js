// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {copyD64, createD64, openD64} from './d64.js'
import {d64Fixture, d64SequentialFixture} from './tools/retro-fixtures.mjs'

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
  for (const number of [0, 1, 2, 1, 1, 0]) {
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

test('PRG replacement reuses the old chain and preserves locked and other file types', () => {
  const name = text => new TextEncoder().encode(text)
  const disk = createD64()
  const {directory} = d64Fixture()
  const long = new Uint8Array(65537).fill(42, 2)
  const short = Uint8Array.of(1, 8, 0x60)
  disk.savePrg(name('CODE'), long)
  disk.saveSequential(name('NOTES'), name('keep'))
  disk.savePrg(name('FILL'), long)
  const before = disk.snapshot()
  assert.throws(() => disk.savePrg(name('NOTES'), short, {replace: true}), /type mismatch/)
  assert.deepEqual(disk.snapshot(), before)
  const locked = copyD64(before.with(directory + 2, 0xc2))
  assert.throws(() => locked.savePrg(name('CODE'), short, {replace: true}), /locked/)
  assert.deepEqual(locked.snapshot(), before.with(directory + 2, 0xc2))

  disk.savePrg(name('CODE'), short, {replace: true})
  const shorter = disk.snapshot()
  const catalog = openD64(shorter)
  assert.equal(catalog.entries[0].blocks, 1)
  assert.deepEqual(catalog.readPrg(1), short)
  assert.deepEqual(catalog.readPrg(2), long)
  assert.deepEqual(catalog.readSequential('NOTES'), name('keep'))
  assert.deepEqual(copyD64(shorter).snapshot(), shorter)
  disk.savePrg(name('OTHER'), long)
  const filled = disk.snapshot()
  assert.throws(() => disk.savePrg(name('CODE'), long, {replace: true}), /disk is full/)
  assert.deepEqual(disk.snapshot(), filled)
})

test('a writable D64 copy preserves the input and skips allocated directory sectors', () => {
  const builder = createD64('CLASS DISK')
  const encode = name => new TextEncoder().encode(name)
  const {program, directory} = d64Fixture()
  for (let i = 1; i <= 8; i++) builder.savePrg(encode('FILE ' + i), program)
  const source = builder.snapshot()
  const bam = directory - 256
  const reserved = directory + 256
  source[bam + 18 * 4]--
  source[bam + 18 * 4 + 1] &= ~4
  source.fill(0x5a, reserved, reserved + 256)
  const before = source.slice()
  const copy = copyD64(source)
  copy.savePrg(encode('NEW'), program)
  assert.deepEqual(source, before)
  const edited = copy.snapshot()
  assert.equal(edited[directory + 1], 3)
  assert.deepEqual(edited.subarray(reserved, reserved + 256), before.subarray(reserved, reserved + 256))
  assert.equal(openD64(edited).entries.length, 9)
  assert.deepEqual(openD64(edited).readPrg(9), program)
  assert.deepEqual(copyD64(edited).snapshot(), edited)
})

test('writable copies reject dangling, shared, or free file sectors and unsupported layouts', () => {
  const builder = createD64()
  const {program, directory} = d64Fixture()
  builder.savePrg(Uint8Array.of(65), program)
  builder.savePrg(Uint8Array.of(66), program)
  const bam = directory - 256
  const cases = [
    [image => image[bam + 4]++, /free-sector count/],
    [image => { image[bam + 4]++; image[bam + 5] |= 1 }, /marked free/],
    [image => { image[directory + 35] = 1; image[directory + 36] = 0 }, /overlaps/],
    [image => { image[0] = 36 }, /Invalid D64 sector/],
    [image => { image[1] = 0 }, /file chain or block count/],
    [image => { image[directory + 2] = 0x84 }, /standard directory entries/],
    [image => { image[directory + 21] = 1 }, /standard directory entries/]
  ]
  for (const [corrupt, message] of cases) {
    const image = builder.snapshot()
    corrupt(image)
    assert.throws(() => copyD64(image), message)
  }
  assert.throws(() => copyD64(d64Fixture(35, true).image), /without an error map/)
  assert.throws(() => copyD64(d64Fixture(40).image), /standard 35-track/)
})

test('writable copies preserve closed sequential, user and locked program files', () => {
  const builder = createD64()
  const {program, directory} = d64Fixture()
  for (const byte of [65, 66, 67]) builder.savePrg(Uint8Array.of(byte), program)
  const source = builder.snapshot()
  source[directory + 2] = 0x81
  source[directory + 34] = 0x83
  source[directory + 66] = 0xc2
  const writer = copyD64(source)
  writer.savePrg(Uint8Array.of(68), program)
  const exported = writer.snapshot()
  assert.deepEqual(exported.subarray(0, 3 * 256), source.subarray(0, 3 * 256))
  assert.deepEqual(exported.subarray(directory, directory + 96), source.subarray(directory, directory + 96))
  assert.deepEqual(openD64(exported).entries.map(({name}) => name), ['C', 'D'])
})

test('BASIC directories filter file names and types and retain the disk header', () => {
  const {image} = d64Fixture()
  const disk = openD64(image)
  const listing = (filter) => new TextDecoder().decode(disk.directoryPrg(0x0801, filter))
  assert.match(listing('$0'), /"OPEN" +\*PRG/)
  assert.match(listing('$0'), /"TWO BLOCKS" +PRG</)
  assert.match(listing('$0'), /"TEXT" +SEQ/)
  const byType = listing('$0:* = S')
  assert.match(byType, /"CRISPEMU +"/)
  assert.match(byType, /"TEXT" +SEQ/)
  assert.doesNotMatch(byType, /"RUN ME"|\*PRG/)
  assert.match(listing('$:T?O*'), /"TWO BLOCKS"/)
  assert.doesNotMatch(listing('$:T?O*'), /"TEXT"/)
  assert.doesNotMatch(listing('$0:NO MATCH'), /"RUN ME"|"TWO BLOCKS"|"TEXT"/)
  assert.throws(() => listing('$1:*'), /D64 directory/)
  assert.throws(() => listing('$0:*=X'), /D64 directory/)
})

test('BASIC directories report standard BAM free space independently of the filter', () => {
  const disk = createD64('CLASS DISK')
  const {program, directory} = d64Fixture()
  disk.savePrg(Uint8Array.of(65), program)
  const image = disk.snapshot()
  const listing = openD64(image).directoryPrg(0x0801, '$0:Z*')
  const second = (listing[2] | listing[3] << 8) - 0x0801 + 2
  assert.equal(listing[second + 2] | listing[second + 3] << 8, 663)
  const text = new TextDecoder().decode(listing)
  assert.match(text, /"CLASS DISK +" 01 2A/)
  assert.match(text, /BLOCKS FREE\./)
  image[directory - 256 + 4]++
  assert.doesNotMatch(new TextDecoder().decode(openD64(image).directoryPrg(0x0801)), /BLOCKS FREE/)
})

test('sequential reads return the complete sector chain without a PRG header', () => {
  const {image, data} = d64SequentialFixture()
  const disk = openD64(image)
  assert.deepEqual(disk.readSequential('0:T?X*,S,R'), data)
  assert.deepEqual(disk.readSequential('EMPTY'), new Uint8Array(0))
  assert.equal(disk.readSequential('RUN ME'), undefined)
  assert.throws(() => disk.readSequential('TEXT,S,W'), /sequential filename/)
  image[5 * 256] = 1
  image[5 * 256 + 1] = 4
  assert.throws(() => openD64(image).readSequential('TEXT'), /Invalid D64 file chain/)
})

test('sequential saves store raw records and empty files without changing PRGs', () => {
  const builder = createD64()
  const encode = text => new TextEncoder().encode(text)
  const {program} = d64Fixture()
  const {data} = d64SequentialFixture()
  builder.savePrg(encode('PROGRAM'), program)
  builder.saveSequential(encode('NOTES'), data)
  builder.saveSequential(encode('EMPTY'), new Uint8Array())
  const image = builder.snapshot()
  const disk = openD64(image)
  assert.deepEqual(disk.readPrg(1), program)
  assert.deepEqual(disk.readSequential('NOTES,S,R'), data)
  assert.deepEqual(disk.readSequential('EMPTY'), new Uint8Array())
  assert.equal(disk.fileCount, 3)
  assert.deepEqual(copyD64(image).snapshot(), image)
  assert.throws(() => builder.saveSequential(encode('PROGRAM'), data), /already exists/)
  assert.deepEqual(builder.snapshot(), image)
})

test('sequential append and replacement reuse blocks without changing the source or locked files', () => {
  const name = new TextEncoder().encode('NOTES')
  const original = createD64()
  original.saveSequential(name, new Uint8Array(255).fill(65))
  const source = original.snapshot()
  const disk = copyD64(source)
  disk.saveSequential(name, Uint8Array.of(66, 13), 'append')
  let exported = openD64(disk.snapshot())
  assert.deepEqual(exported.readSequential('NOTES')?.slice(253), Uint8Array.of(65, 65, 66, 13))
  disk.saveSequential(name, Uint8Array.of(67, 13), 'replace')
  const replaced = disk.snapshot()
  exported = openD64(replaced)
  assert.deepEqual(exported.readSequential('NOTES'), Uint8Array.of(67, 13))
  assert.equal(exported.fileCount, 1)
  assert.match(new TextDecoder().decode(exported.directoryPrg(0x0801)), /BLOCKS FREE/)
  assert.deepEqual(source, original.snapshot())
  const {directory} = d64Fixture()
  replaced[directory + 2] |= 0x40
  const locked = copyD64(replaced)
  assert.throws(() => locked.saveSequential(name, Uint8Array.of(68), 'replace'), /locked/)
  assert.deepEqual(locked.snapshot(), replaced)
  assert.throws(() => disk.saveSequential(Uint8Array.of(88), Uint8Array.of(68), 'append'), /existing closed/)
})

test('DOS rename changes only the directory name on the owned writable image', () => {
  const name = value => new TextEncoder().encode(value)
  const builder = createD64()
  const records = name('RECORD\r')
  builder.saveSequential(name('OLD'), records)
  builder.saveSequential(name('TAKEN'), records)
  const source = builder.snapshot()
  const copy = copyD64(source)
  assert.equal(copy.renameFile(name('OLD'), name('TAKEN')), 63)
  assert.equal(copy.renameFile(name('MISSING'), name('NEW')), 62)
  assert.deepEqual(copy.snapshot(), source)
  assert.equal(copy.renameFile(name('OLD'), name('NEW')), 0)
  const renamed = copy.snapshot()
  const {directory} = d64Fixture()
  assert.ok(renamed.every((byte, i) => byte === source[i] || (i >= directory + 5 && i < directory + 21)))
  assert.deepEqual(openD64(renamed).readSequential('NEW'), records)
  assert.equal(openD64(renamed).readSequential('OLD'), undefined)
  assert.deepEqual(openD64(source).readSequential('OLD'), records)
  renamed[directory + 2] |= 0x40
  assert.equal(copyD64(renamed).renameFile(name('NEW'), name('LOCKED')), 26)
})

test('DOS copy preserves file bytes and scratch frees only unlocked matching entries', () => {
  const name = value => new TextEncoder().encode(value)
  const {program, directory} = d64Fixture()
  const builder = createD64('CLASS DISK', 'A7')
  builder.savePrg(name('START'), program)
  builder.savePrg(name('STAY'), program)
  const source = builder.snapshot()
  source[directory + 34] |= 0x40
  const writer = copyD64(source)
  assert.equal(writer.copyFile(name('START'), name('COPY')), 0)
  assert.equal(writer.copyFile(name('START'), name('COPY')), 63)
  assert.equal(writer.copyFile(name('UNKNOWN'), name('MISSING')), 62)
  assert.equal(writer.scratchFiles(name('ST*')), 1)
  assert.equal(writer.scratchFiles(name('ST*')), 0)
  assert.equal(writer.scratchFiles(name('Z?')), 0)
  const result = writer.snapshot()
  const disk = openD64(result)
  assert.deepEqual(disk.entries.map(entry => entry.name), ['STAY', 'COPY'])
  assert.deepEqual(disk.readPrg(2), program)
  assert.deepEqual(copyD64(result).snapshot(), result)
  assert.deepEqual(openD64(source).entries.map(entry => entry.name), ['START', 'STAY'])
  assert.match(new TextDecoder().decode(disk.directoryPrg(0x0801)), /A7 2A/)
})

test('VALIDATE reclaims only unclaimed allocations and preserves the disk contents', () => {
  const name = text => new TextEncoder().encode(text)
  const builder = createD64('WORK', 'A7')
  const {program, directory} = d64Fixture()
  // The ninth file extends the directory across two sectors.
  for (let i = 1; i <= 9; i++) builder.savePrg(name('FILE ' + i), program)
  const clean = builder.snapshot()
  const source = clean.slice()
  const bam = directory - 256
  source[bam + 4]--
  source[bam + 7] &= ~1 // Track 1 sector 16
  source[bam + 18 * 4]--
  source[bam + 18 * 4 + 1] &= ~8
  const before = source.slice()
  const writer = copyD64(source)
  assert.equal(writer.reclaimUnusedBlocks(), 2)
  assert.deepEqual(writer.snapshot(), clean)
  assert.equal(writer.reclaimUnusedBlocks(), 0)
  assert.deepEqual(source, before)
})

test('SCRATCH counts a file once when more than one pattern matches', () => {
  const name = text => new TextEncoder().encode(text)
  const writer = createD64()
  for (const file of ['ALPHA', 'BETA', 'KEEP']) writer.saveSequential(name(file), name(file))
  const before = writer.snapshot()
  assert.throws(() => writer.scratchFiles(name('*'), name('')), /scratch pattern/)
  assert.deepEqual(writer.snapshot(), before)
  assert.equal(writer.scratchFiles(name('A*'), name('ALPHA'), name('B?TA')), 2)
  assert.deepEqual(openD64(writer.snapshot()).readSequential('KEEP'), name('KEEP'))
  assert.equal(openD64(writer.snapshot()).fileCount, 1)
})

test('COPY joins closed sequential sources in order and rejects partial changes', () => {
  const name = text => new TextEncoder().encode(text)
  const writer = createD64()
  const records = [new Uint8Array(253).fill(65), Uint8Array.of(13, 66, 13)]
  writer.saveSequential(name('FIRST'), records[0])
  writer.saveSequential(name('SECOND'), records[1])
  writer.savePrg(name('PROGRAM'), Uint8Array.of(1, 8, 0x60))
  const before = writer.snapshot()
  assert.equal(writer.copyFiles([name('FIRST'), name('MISSING')], name('JOIN')), 62)
  assert.equal(writer.copyFiles([name('FIRST'), name('PROGRAM')], name('JOIN')), 64)
  assert.equal(writer.copyFiles([name('PROGRAM'), name('FIRST')], name('JOIN')), 64)
  assert.deepEqual(writer.snapshot(), before)
  assert.equal(writer.copyFiles([name('SECOND'), name('FIRST')], name('JOIN')), 0)
  const disk = openD64(writer.snapshot())
  assert.deepEqual(disk.readSequential('JOIN'), Uint8Array.from([...records[1], ...records[0]]))
  assert.deepEqual(disk.readSequential('FIRST'), records[0])
  assert.deepEqual(disk.readSequential('SECOND'), records[1])
})

test('quick format clears the linked directory and preserves disk ID and unaddressed sectors', () => {
  const name = text => new TextEncoder().encode(text)
  const writer = createD64('CLASS DISK', 'A7')
  const {program, directory} = d64Fixture()
  for (let i = 1; i <= 9; i++) writer.savePrg(name('FILE ' + i), program)
  const before = writer.snapshot()
  assert.throws(() => writer.clearDirectory(''), /disk title/)
  assert.deepEqual(writer.snapshot(), before)
  writer.clearDirectory('WORK')
  const result = writer.snapshot()
  assert.deepEqual(result.subarray(0, directory - 256), before.subarray(0, directory - 256))
  assert.deepEqual(result.subarray(directory + 256), before.subarray(directory + 256))
  assert.deepEqual(copyD64(result).snapshot(), result)
  const disk = openD64(result)
  assert.equal(disk.title, 'WORK')
  assert.equal(disk.fileCount, 0)
  const listing = disk.directoryPrg(0x0801)
  assert.match(new TextDecoder().decode(listing), /A7 2A/)
  const free = (listing[2] | listing[3] << 8) - 0x0801 + 4
  assert.equal(listing[free] | listing[free + 1] << 8, 664)
})

test('data channels distinguish PRG, SEQ and USR and retain the PRG load header', () => {
  const name = text => new TextEncoder().encode(text)
  const writer = createD64()
  const program = Uint8Array.of(1, 8, 0x60)
  writer.savePrg(name('CODE'), program)
  writer.saveSequential(name('RECORD'), name('SEQ'))
  writer.saveDataFile(name('USER'), name('ALPHA'), 'create', 'USR')
  writer.saveDataFile(name('USER'), name('BETA'), 'append', 'USR')
  const before = writer.snapshot()
  const disk = openD64(before)
  assert.deepEqual(disk.readDataFile('0:C?DE,PRG,READ'), program)
  assert.deepEqual(disk.readDataFile('CODE'), program)
  assert.equal(disk.readDataFile('CODE,S,R'), undefined)
  assert.deepEqual(disk.readDataFile('USER,U,R'), name('ALPHABETA'))
  assert.deepEqual(disk.readDataFile('RECORD,R'), name('SEQ'))
  assert.equal(disk.readSequential('USER'), undefined)
  assert.throws(() => writer.saveDataFile(name('USER'), name('X'), 'replace', 'SEQ'), /type mismatch/)
  assert.deepEqual(writer.snapshot(), before)
  writer.saveDataFile(name('USER'), name('NEW'), 'replace', 'USR')
  assert.deepEqual(openD64(writer.snapshot()).readDataFile('USER,USR'), name('NEW'))
  assert.match(new TextDecoder().decode(disk.directoryPrg(0x0801, '$:*=U')), /"USER" +USR/)
})

test('PRG data output validates the finished stream and keeps the previous program on failure', () => {
  const name = new TextEncoder().encode('CODE')
  const writer = createD64()
  writer.saveDataFile(name, Uint8Array.of(254, 255, 0x60), 'create', 'PRG')
  writer.saveDataFile(name, Uint8Array.of(0xea), 'append', 'PRG')
  const before = writer.snapshot()
  assert.throws(() => writer.saveDataFile(name, Uint8Array.of(0xea), 'append', 'PRG'), /exceeds C64 memory/)
  assert.throws(() => writer.saveDataFile(name, Uint8Array.of(1, 8), 'replace', 'PRG'), /Invalid PRG length/)
  assert.deepEqual(writer.snapshot(), before)
  assert.deepEqual(openD64(before).readPrg(1), Uint8Array.of(254, 255, 0x60, 0xea))
  writer.saveDataFile(name, Uint8Array.of(1, 8, 0xea, 0x60), 'replace', 'PRG')
  assert.deepEqual(openD64(writer.snapshot()).readPrg(1), Uint8Array.of(1, 8, 0xea, 0x60))
})

test('raw D64 sectors use each image geometry and return owned bytes', () => {
  const {image, directory} = d64Fixture()
  const disk = openD64(image)
  const bam = directory - 256
  const block = disk.readSector(18, 0)
  assert.deepEqual(block, image.subarray(bam, bam + 256))
  block.fill(0)
  assert.deepEqual(disk.readSector(18, 0), image.subarray(bam, bam + 256))
  assert.throws(() => disk.readSector(0, 0), /Invalid D64 sector/)
  assert.throws(() => disk.readSector(18, -1), /Invalid D64 sector/)
  assert.throws(() => disk.readSector(18, 19), /Invalid D64 sector/)
  assert.throws(() => disk.readSector(36, 0), /Invalid D64 sector/)
  assert.equal(openD64(d64Fixture(42).image).readSector(42, 16).length, 256)
  const mapped = d64Fixture(35, true).image.with(174848, 2)
  assert.throws(() => openD64(mapped).readSector(1, 0), /error map/)
})
