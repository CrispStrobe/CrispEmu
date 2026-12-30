// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {openD64} from '../d64.js'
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
      '--peek', '90', '--peek', '806', '--peek', 'c000'
    ], {encoding: 'utf8', timeout: 90_000}))
  }

  const loaded = run('load"run me",8\nrun\n')
  const transfer = {filename: 'RUN ME', address: 0x0801, bytes: program.length - 2}
  assert.deepEqual(loaded.drive8, transfer)
  assert.equal(loaded.memory.c000, 42)

  const match = run('load"run me",8\nverify"run me",8\n')
  assert.deepEqual(match.drive8, {...transfer, verified: true})
  assert.equal(match.memory['90'], 0x40)
  assert.equal(match.memory['806'], program[7])

  const mismatch = run('load"run me",8\npoke2054,7\nverify"run me",8\n')
  assert.deepEqual(mismatch.drive8, {...transfer, verified: false})
  assert.equal(mismatch.memory['90'], 0x50)
  assert.equal(mismatch.memory['806'], 7)

  const missing = run('verify"missing",8\n')
  assert.deepEqual(missing.drive8, {filename: 'MISSING', error: 'File not found'})
  const imagePath = join(scratch, 'new.d64')
  const saved = run('10 poke49152,42\nsave"run me",8\nsave"run me",8\n',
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
  console.log('Packaged C64: LOAD and RUN, VERIFY, SAVE, filtered directories, writable copies, and read-only mounts passed')
} finally {
  rmSync(scratch, {recursive: true, force: true})
}
