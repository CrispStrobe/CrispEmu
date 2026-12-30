// SPDX-License-Identifier: MPL-2.0
// Exercise a portable export in separate processes using only original test media.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync, rmSync, truncateSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {c3Flash, testRom} from './esp-app-fixture.mjs'
import {intelHex} from '../intel-hex.js'
import {parseBytes} from '../trace.js'

const launcher = resolve(process.argv[2] || '.', 'crispemu.js')
const cwd = mkdtempSync(join(tmpdir(), 'crispemu-media-'))
function run(cpu, args, expectedError) {
  const result = spawnSync(process.execPath, [launcher, 'lab', '--cpu', cpu, ...args],
    {cwd, encoding: 'utf8', timeout: 95000})
  if (result.error) throw result.error
  if (expectedError) {
    assert.equal(result.status, 1)
    assert.match(result.stderr, expectedError)
    return
  }
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

try {
  const disk = join(cwd, 'demo.img')
  writeFileSync(disk, parseBytes('C0 15 34 12 1F 10 40 01 00 00'))
  truncateSync(disk, 10485760)
  const boot = ['--disk', 'demo.img', '--boot']
  const result = run('pdp11', [...boot, '--memory', '0'])
  assert.equal(result.boot, 'rl0')
  assert.equal(result.reason, 'halted')
  assert.equal(result.ram0500, 0x1234)
  assert.equal(result.registers.rlda, 4)
  assert.deepEqual(result.memory.bytes.slice(0, 4), [192, 21, 52, 18])
  run('pdp11', [...boot, '--hex', '00 00'], /no program/)
  run('pdp11', [...boot, '--save-disk', 'out.img'], /read-only/)
  console.log('RL0 booted and executed a disk program in', result.steps, 'steps')

  writeFileSync(join(cwd, 'combined.bin'), c3Flash())
  writeFileSync(join(cwd, 'reset.elf'), testRom('esp32c3', 0x40000000, 243))
  const flash = ['--flash', 'combined.bin']
  const rom = ['--rom', 'reset.elf']
  const direct = run('esp32c3', flash)
  assert.equal(direct.firmware.boot, 'app')
  assert.equal(direct.events[0].value, 165)
  const reset = run('esp32c3', [...rom, ...flash])
  assert.equal(reset.firmware.boot, 'rom')
  assert.equal(reset.events[0].value, 42)
  run('esp32', flash, /requires a reset ROM/)
  run('esp32c3', rom, /requires --flash/)
  console.log('ESP32-C3 direct and reset-ROM startup produced distinct UART bytes')

  const hex = ['--ihex', 'program.hex']
  writeFileSync(join(cwd, 'program.hex'), intelHex(parseBytes('0F EF 04 B9 09 E2 05 B9 FF CF')))
  assert.equal(run('atmega2560', hex).events.at(-1).value, 41)
  run('atmega2560', [...hex, '--hex', '00 00'], /one program/)
  writeFileSync(join(cwd, 'program.hex'), ':0000000100')
  run('8051', hex, /checksum/)
  console.log('ATmega2560 executed Intel HEX and malformed input was rejected')
} finally {
  rmSync(cwd, {recursive: true, force: true})
}
