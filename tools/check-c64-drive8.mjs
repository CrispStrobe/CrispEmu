// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {d64Fixture} from './retro-fixtures.mjs'

const [bundle, roms] = process.argv.slice(2)
if (!bundle || !roms) throw Error('Usage: node tools/check-c64-drive8.mjs PORTABLE_DIRECTORY C64_ROM_DIRECTORY')
const scratch = mkdtempSync(join(tmpdir(), 'crispemu-drive8-'))
const disk = join(scratch, 'programs.d64')
const {image, program} = d64Fixture()
try {
  writeFileSync(disk, image)
  function run(input) {
    return JSON.parse(execFileSync(process.execPath, [
      resolve(bundle, 'crispemu.js'), 'retro', '--machine', 'c64',
      '--os', resolve(roms, 'kernal.bin'), '--basic', resolve(roms, 'basic.bin'),
      '--chars', resolve(roms, 'chargen.bin'), '--drive8', disk, '--type', input,
      '--peek', '90', '--peek', '806', '--peek', 'c000'
    ], {encoding: 'utf8', timeout: 60_000}))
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
  console.log('Packaged C64: LOAD and RUN, VERIFY match, mismatch without RAM write, missing file passed')
} finally {
  rmSync(scratch, {recursive: true, force: true})
}
