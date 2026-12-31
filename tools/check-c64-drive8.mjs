// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {createD64, openD64} from '../d64.js'
import {d64Fixture} from './retro-fixtures.mjs'

const [bundle, roms] = process.argv.slice(2)
if (!bundle || !roms) throw Error('Usage: node tools/check-c64-drive8.mjs PORTABLE_DIRECTORY C64_ROM_DIRECTORY')
const scratch = mkdtempSync(join(tmpdir(), 'crispemu-drive8-'))
const disk = join(scratch, 'programs.d64')
const {image, program} = d64Fixture()
try {
  writeFileSync(disk, image)
  function run(input, media = ['--drive8', disk]) {
    return JSON.parse(execFileSync(process.execPath, [
      resolve(bundle, 'crispemu.js'), 'retro', '--machine', 'c64',
      '--os', resolve(roms, 'kernal.bin'), '--basic', resolve(roms, 'basic.bin'),
      '--chars', resolve(roms, 'chargen.bin'), ...media, '--type', input,
      '--peek', '90', '--peek', '806', '--peek', 'c000', '--peek', 'c001', '--peek', 'c002'
    ], {encoding: 'utf8', timeout: 90_000}))
  }

  const loaded = run('load"0:run me",8\nrun\n')
  const transfer = {filename: 'RUN ME', address: 0x0801, bytes: program.length - 2}
  assert.deepEqual(loaded.drive8, {...transfer, filename: '0:RUN ME'})
  assert.equal(loaded.memory.c000, 42)

  const match = run('load"run me",8\nverify"0:run me",8\n')
  assert.deepEqual(match.drive8, {...transfer, filename: '0:RUN ME', verified: true})
  assert.equal(match.memory['90'], 0x40)
  assert.equal(match.memory['806'], program[7])

  const mismatch = run('load"run me",8\npoke2054,7\nverify"run me",8\n')
  assert.deepEqual(mismatch.drive8, {...transfer, verified: false})
  assert.equal(mismatch.memory['90'], 0x50)
  assert.equal(mismatch.memory['806'], 7)

  const missing = run('verify"missing",8\n')
  assert.deepEqual(missing.drive8, {filename: 'MISSING', error: 'File not found'})
  const imagePath = join(scratch, 'new.d64')
  const saved = run('10 poke49152,42\nsave"0:run me",8\nsave"run me",8\n',
    ['--new-d64', 'WORK', '--save-d64', imagePath])
  assert.deepEqual(saved.drive8Save, {filename: 'RUN ME', sequence: 2, error: 'File already exists'})
  const readBack = run('load"run me",8\nrun\nsave"readonly",8\n', ['--drive8', imagePath])
  assert.equal(readBack.memory.c000, 42)
  assert.equal(readBack.drive8Save.error, 'Mounted image is read-only')
  const source = new Uint8Array(readFileSync(imagePath))
  const copyPath = join(scratch, 'copy.d64')
  const savedCopy = run('10 poke49152,43\nsave"second",8\n',
    ['--copy-d64', imagePath, '--save-d64', copyPath])
  assert.equal(savedCopy.drive8Save.filename, 'SECOND')
  assert.equal(savedCopy.drive8Save.error, undefined)
  assert.deepEqual(new Uint8Array(readFileSync(imagePath)), source)
  const copy = openD64(new Uint8Array(readFileSync(copyPath)))
  assert.deepEqual(copy.entries.map(file => file.name), ['RUN ME', 'SECOND'])
  assert.deepEqual(copy.readPrg(1), openD64(source).readPrg(1))
  const copiedProgram = run('load"second",8\nrun\n', ['--drive8', copyPath])
  assert.equal(copiedProgram.memory.c000, 43)
  const directory = run('load"$0:s*=p",8\nlist\n', ['--drive8', copyPath])
  assert.deepEqual(directory.drive8, {
    filename: '$0:S*=P', address: 0x0801,
    bytes: copy.directoryPrg(0x0801, '$0:S*=P').length - 2
  })
  const records = new TextEncoder().encode('ALPHA\rBETA\r')
  const seqDisk = join(scratch, 'sequential.d64')
  const seqImage = d64Fixture().image
  seqImage.set([0, records.length + 1, ...records], 4 * 256)
  writeFileSync(seqDisk, seqImage)
  const sequential = run([
    '10 open2,8,2,"text,s,r"', '20 get#2,a$', '30 poke49152,asc(a$)',
    '40 input#2,b$', '50 poke49153,asc(b$):close2', 'run', ''
  ].join('\n'), ['--drive8', seqDisk])
  assert.deepEqual(sequential.drive8Open, {filename: 'TEXT,S,R', logicalFile: 2, bytes: records.length})
  assert.equal(sequential.memory.c000, 65)
  assert.equal(sequential.memory.c001, 76)
  const overwritten = join(scratch, 'overwritten.d64')
  const replacedPrg = run('10 poke49152,47\nsave"@0:run me",8\n', ['--copy-d64', imagePath, '--save-d64', overwritten])
  assert.equal(replacedPrg.drive8Save.error, undefined)
  assert.equal(replacedPrg.drive8Save.filename, '@0:RUN ME')
  assert.equal(openD64(new Uint8Array(readFileSync(overwritten))).fileCount, 1)
  assert.equal(run('load"0:run me",8\nrun\n', ['--drive8', overwritten]).memory.c000, 47)
  assert.deepEqual(new Uint8Array(readFileSync(imagePath)), source)

  const output = join(scratch, 'sequential-output.d64')
  const writer = 'open2,8,2,"notes,s,w"\nprint#2,"alpha"\nprint#2,"beta"\n'
  const outputResult = run(writer + 'close2\n', ['--new-d64', 'WORK', '--save-d64', output])
  assert.deepEqual(outputResult.drive8Save, {filename: 'NOTES', sequence: 1, bytes: 11, type: 'SEQ'})
  assert.deepEqual(openD64(new Uint8Array(readFileSync(output))).readSequential('NOTES'), records)
  const unclosed = join(scratch, 'unclosed.d64')
  const unfinished = run(writer, ['--new-d64', 'WORK', '--save-d64', unclosed])
  assert.equal(unfinished.drive8Save, undefined)
  assert.equal(openD64(new Uint8Array(readFileSync(unclosed))).fileCount, 0)
  const readOnly = run('open2,8,2,"other,s,w"\n', ['--drive8', output])
  assert.equal(readOnly.drive8Open.error, 'Mounted image is read-only')
  const appended = join(scratch, 'append.d64')
  const replaced = join(scratch, 'replace.d64')
  const edit = (source, target, request, text) => run(
    `open2,8,2,"${request}"\nprint#2,"${text}"\nclose2\n`,
    ['--copy-d64', source, '--save-d64', target])
  assert.equal(edit(output, appended, '0:notes,a', 'gamma').drive8Save.error, undefined)
  assert.equal(edit(appended, replaced, '@0:notes,s,w', 'delta').drive8Save.error, undefined)
  const recordText = file => new TextDecoder().decode(openD64(new Uint8Array(readFileSync(file))).readSequential('NOTES'))
  assert.equal(recordText(output), 'ALPHA\rBETA\r')
  assert.equal(recordText(appended), 'ALPHA\rBETA\rGAMMA\r')
  assert.equal(recordText(replaced), 'DELTA\r')
  const renamed = join(scratch, 'renamed.d64')
  const dos = run([
    '10 open15,8,15', '20 input#15,e,m$,t,s:poke49152,e',
    '30 input#15,e,m$,t,s:poke49153,e', '40 print#15,"r0:new=notes"',
    '50 input#15,e,m$,t,s:poke49154,e:close15', 'run', ''
  ].join('\n'), ['--copy-d64', output, '--save-d64', renamed])
  assert.deepEqual(dos.drive8Dos, {command: 'R0:NEW=NOTES', code: 0, message: 'OK'})
  assert.deepEqual([dos.memory.c000, dos.memory.c001, dos.memory.c002], [73, 0, 0])
  assert.equal(new TextDecoder().decode(openD64(new Uint8Array(readFileSync(renamed))).readSequential('NEW')), 'ALPHA\rBETA\r')
  const protectedDos = run([
    '10 open15,8,15,"r0:new=notes"', '20 input#15,e,m$,t,s:poke49152,e', 'run', ''
  ].join('\n'), ['--drive8', output])
  assert.equal(protectedDos.drive8Dos.code, 26)
  assert.equal(protectedDos.memory.c000, 26)
  assert.equal(recordText(output), 'ALPHA\rBETA\r')
  const copied = join(scratch, 'copied.d64')
  const scratchResult = run([
    '10 open15,8,15', '20 print#15,"c0:copy=new"', '30 print#15,"s0:n*,0:new,missing"',
    '40 input#15,e,m$,t,s:poke49152,e:poke49153,t:close15', 'run', ''
  ].join('\n'), ['--copy-d64', renamed, '--save-d64', copied])
  assert.deepEqual(scratchResult.drive8Dos, {command:'S0:N*,0:NEW,MISSING', code:1, message:'FILES SCRATCHED', track:1})
  assert.deepEqual([scratchResult.memory.c000, scratchResult.memory.c001], [1, 1])
  const copiedDisk = openD64(new Uint8Array(readFileSync(copied)))
  assert.equal(copiedDisk.fileCount, 1)
  assert.deepEqual(copiedDisk.readSequential('COPY'), records)
  assert.equal(copiedDisk.readSequential('NEW'), undefined)

  const formatted = join(scratch, 'formatted.d64')
  const formatResult = run('open15,8,15,"n0:work,a7"\nclose15\n', ['--copy-d64', copied, '--save-d64', formatted])
  assert.equal(formatResult.drive8Dos.code, 0)
  const newDisk = openD64(new Uint8Array(readFileSync(formatted)))
  assert.equal(newDisk.title, 'WORK')
  assert.equal(newDisk.fileCount, 0)
  assert.match(new TextDecoder().decode(newDisk.directoryPrg(0x0801)), /A7 2A/)
  const reserved = join(scratch, 'reserved.d64')
  const validated = join(scratch, 'validated.d64')
  const withReserved = new Uint8Array(readFileSync(copied))
  const trackOneBam = 0x16504
  withReserved[trackOneBam]--
  withReserved[trackOneBam + 3] &= ~1
  writeFileSync(reserved, withReserved)
  const validate = run('open15,8,15,"v0"\nclose15\n', ['--copy-d64', reserved, '--save-d64', validated])
  assert.equal(validate.drive8Dos.code, 0)
  assert.equal(validate.drive8Save.type, 'VALIDATE')
  assert.equal(validate.drive8Save.blocks, 1)
  assert.deepEqual(readFileSync(validated), readFileSync(copied))
  assert.deepEqual(new Uint8Array(readFileSync(reserved)), withReserved)
  const joined = join(scratch, 'joined.d64')
  const concat = run([
    '10 open15,8,15,"c0:second=copy"', '20 print#15,"c0:full=0:copy,0:second"',
    '30 close15', 'run', ''
  ].join('\n'), ['--copy-d64', copied, '--save-d64', joined])
  assert.equal(concat.drive8Dos.code, 0)
  const joinedImage = new Uint8Array(readFileSync(joined))
  assert.deepEqual(openD64(joinedImage).readSequential('FULL'), Uint8Array.from([...records, ...records]))

  const cleared = join(scratch, 'cleared.d64')
  const quickFormat = run('open15,8,15,"n0:class"\nclose15\n', ['--copy-d64', joined, '--save-d64', cleared])
  assert.equal(quickFormat.drive8Dos.code, 0)
  const clearedImage = new Uint8Array(readFileSync(cleared))
  const clearedDisk = openD64(clearedImage)
  assert.equal(clearedDisk.title, 'CLASS')
  assert.equal(clearedDisk.fileCount, 0)
  assert.match(new TextDecoder().decode(clearedDisk.directoryPrg(0x0801)), /01 2A/)
  assert.deepEqual(clearedImage.subarray(0, 0x16500), joinedImage.subarray(0, 0x16500))
  assert.deepEqual(new Uint8Array(readFileSync(joined)), joinedImage)
  const immediateInput = join(scratch, 'immediate-input.d64')
  const fixture = createD64('CLASS DISK', 'A7')
  const encode = text => new TextEncoder().encode(text)
  fixture.saveSequential(encode('FIRST'), encode('ALPHA\r'))
  fixture.saveSequential(encode('SECOND'), encode('BETA\r'))
  writeFileSync(immediateInput, fixture.snapshot())
  const immediate = join(scratch, 'immediate-format.d64')
  const immediateFormat = run([
    'open15,8,15,"c0:full=0:first,0:second"',
    'print#15,"n0:work"', 'close15', ''
  ].join('\n'), ['--copy-d64', immediateInput, '--save-d64', immediate])
  assert.equal(immediateFormat.drive8Dos.command, 'N0:WORK')
  assert.equal(immediateFormat.drive8Dos.code, 0)
  assert.equal(openD64(new Uint8Array(readFileSync(immediate))).title, 'WORK')
  assert.equal(immediateFormat.pendingKeys, 0)
  const prgChannel = run([
    '10 open2,8,2,"0:run me,p,r"', '20 get#2,l$:get#2,h$:close2',
    '30 poke49152,asc(l$):poke49153,asc(h$)', 'run', ''
  ].join('\n'), ['--drive8', imagePath])
  assert.deepEqual([prgChannel.memory.c000, prgChannel.memory.c001], [1, 8])

  const fileTypes = join(scratch, 'file-types.d64')
  const channels = run([
    '10 open3,8,3,"user,u,w"', '20 print#3,"alpha"', '30 close3',
    '40 open3,8,3,"0:user,u,a"', '50 print#3,"beta"', '60 close3',
    '70 open3,8,3,"user,u,r"', '80 input#3,t$', '90 poke49154,asc(t$)',
    '100 close3', 'run', ''
  ].join('\n'), ['--copy-d64', imagePath, '--save-d64', fileTypes])
  assert.equal(channels.memory.c002, 65)
  assert.deepEqual(channels.drive8Save, {filename: 'USER', sequence: 2, bytes: 5, type: 'USR'})
  const userDisk = openD64(new Uint8Array(readFileSync(fileTypes)))
  assert.equal(new TextDecoder().decode(userDisk.readDataFile('USER,U,R')), 'ALPHA\rBETA\r')
  assert.equal(userDisk.readSequential('USER'), undefined)
  const prgOutput = join(scratch, 'prg-output.d64')
  const programOutput = run([
    '10 open2,8,2,"code,p,w"',
    '20 print#2,chr$(0);chr$(192);',
    '30 print#2,chr$(169);chr$(42);',
    '40 close2',
    '50 open2,8,2,"code,p,a"',
    '60 print#2,chr$(141);chr$(2);',
    '70 print#2,chr$(192);chr$(96);',
    '80 close2', 'run', ''
  ].join('\n'), ['--new-d64', 'WORK', '--save-d64', prgOutput])
  assert.deepEqual(programOutput.drive8Save, {filename: 'CODE', sequence: 2, bytes: 4, type: 'PRG'})
  const savedProgram = readFileSync(prgOutput)
  assert.deepEqual(openD64(savedProgram).readPrg(1), Uint8Array.of(0, 192, 169, 42, 141, 2, 192, 96))
  const ranProgram = run('load"code",8,1\nsys49152\n', ['--drive8', prgOutput])
  assert.equal(ranProgram.memory.c002, 42)

  const conflict = join(scratch, 'conflicting-prg.d64')
  const duplicateWriter = run([
    '10 open2,8,2,"@0:code,p,w"', '20 open3,8,3,"@0:code,p,w"', 'run', ''
  ].join('\n'), ['--copy-d64', prgOutput, '--save-d64', conflict])
  assert.equal(duplicateWriter.drive8Open.error, 'Write file open')
  assert.deepEqual(readFileSync(conflict), savedProgram)
  const closed = join(scratch, 'closed-drive.d64')
  const closeCommandChannel = run([
    '10 open15,8,15',
    '20 open2,8,2,"first,s,w"',
    '30 print#2,"alpha"',
    '40 open3,8,3,"second,u,w"',
    '50 print#3,"beta"',
    '60 close15',
    '70 open2,8,2,"first,s,r"',
    '80 input#2,t$:poke49152,asc(t$)',
    '90 close2', 'run', ''
  ].join('\n'), ['--new-d64', 'WORK', '--save-d64', closed])
  assert.equal(closeCommandChannel.memory.c000, 65)
  assert.equal(closeCommandChannel.drive8Save.sequence, 2)
  const closedDisk = openD64(readFileSync(closed))
  const decode = bytes => new TextDecoder().decode(bytes)
  assert.equal(decode(closedDisk.readSequential('FIRST')), 'ALPHA\r')
  assert.equal(decode(closedDisk.readDataFile('SECOND,U')), 'BETA\r')

  const mixedClose = join(scratch, 'mixed-close.d64')
  run([
    '10 open15,8,15',
    '20 open2,8,2,"bad,p,w"',
    '30 print#2,chr$(1);chr$(8);',
    '40 open3,8,3,"good,s,w"',
    '50 print#3,"record"',
    '60 close15', 'run', ''
  ].join('\n'), ['--new-d64', 'WORK', '--save-d64', mixedClose])
  const mixedDisk = openD64(readFileSync(mixedClose))
  assert.equal(mixedDisk.fileCount, 1)
  assert.equal(decode(mixedDisk.readSequential('GOOD')), 'RECORD\r')

  const afterClall = join(scratch, 'clall.d64')
  const reopened = run([
    '10 open2,8,2,"notes,s,w"',
    '20 print#2,"old"',
    '30 sys65511',
    '40 open2,8,2,"notes,s,w"',
    '50 print#2,"new"',
    '60 close2', 'run', ''
  ].join('\n'), ['--new-d64', 'WORK', '--save-d64', afterClall])
  assert.equal(reopened.drive8Save.error, undefined)
  assert.equal(decode(openD64(readFileSync(afterClall)).readSequential('NOTES')), 'NEW\r')
  const blockRead = run([
    '10 open7,8,2,"#":open15,8,15',
    '20 print#15,"u1:2 0 18 0"',
    '30 get#7,t$:poke49152,asc(t$)',
    '40 print#15,"b-p:2,144"',
    '50 get#7,t$:poke49153,asc(t$)',
    '60 print#15,"b-p:2,255"',
    '70 get#7,t$:poke49154,st', 'run', ''
  ].join('\n'), ['--drive8', imagePath])
  assert.deepEqual([blockRead.memory.c000, blockRead.memory.c001, blockRead.memory.c002], [18, 87, 64])
  assert.equal(blockRead.drive8Dos.code, 0)

  const invalidSector = run([
    '10 open2,8,2,"#":open15,8,15',
    '20 print#15,"u1:2 0 18 19"',
    '30 input#15,e,m$,t,s',
    '40 poke49152,e:poke49153,s', 'run', ''
  ].join('\n'), ['--drive8', imagePath])
  assert.deepEqual(invalidSector.drive8Dos, {command:'U1:2 0 18 19', code:66,
    message:'ILLEGAL TRACK OR SECTOR', track:18, sector:19})
  assert.deepEqual([invalidSector.memory.c000, invalidSector.memory.c001], [66, 19])
  console.log('Packaged C64: directory, SEQ, USR and PRG I/O, DOS status, rename, copy, concatenate, scratch, both formats, validation, sector reads, closing channels and write protection passed')
} finally {
  rmSync(scratch, {recursive: true, force: true})
}
