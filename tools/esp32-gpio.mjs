// SPDX-License-Identifier: MPL-2.0
// From the CrispEmu repository root, choose a new output directory:
//   node tools/esp32-gpio.mjs guest
//   node crispemu.js lab --cpu esp32c3 --steps 40 --input 00 --firmware guest/app.bin
//   node crispemu.js lab --cpu esp32c3 --steps 40 --flash --rom guest/reset.elf guest/flash.bin
// The app accepts an even/odd UART byte to pulse GPIO4/5 twice. The reset
// ROM reads flash byte 0x12000 (default 1) instead. Each rising/falling
// edge is followed by the GPIO_OUT low byte on UART0 (16/0 or 32/0).
// To rebuild from esp32-gpio.s, add --assemble before the output directory.
// Set CROSS_COMPILE for another GNU RISC-V binutils prefix.
import {execFileSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {testRom} from './esp-app-fixture.mjs'

const reset = 0x40000000
const entry = 0x40380040

// GNU binutils 2.47, RV32I. --assemble checks both linked .text sections
// against these bytes so normal Node tests need no cross toolchain.
function text(rom) {
  const selector = rom ? 'b72300603725010023a2a3003705008023a0a30003a58305' : '03250300'
  return Buffer.from('b742006037030060' + selector +
    '1375150013054500930510003395a50023a2a2029303200023a4a20083a54200' +
    '2320b30023a6a20083a542002320b3009383f3ffe39203fe73001000', 'hex')
}

function assemble(dir, rom) {
  const prefix = process.env.CROSS_COMPILE || 'riscv64-elf-'
  const source = fileURLToPath(new URL('esp32-gpio.s', import.meta.url))
  const base = join(dir, rom ? 'reset' : 'app')
  const target = '0x' + (rom ? reset : entry).toString(16)
  execFileSync(prefix + 'as', ['-march=rv32i', '-mabi=ilp32', ...(rom ? ['--defsym', 'RESET_ROM=1'] : []),
    source, '-o', base + '.o'])
  execFileSync(prefix + 'ld', ['-m', 'elf32lriscv', '--no-relax', '-n', '-Ttext=' + target,
    base + '.o', '-o', base + '.elf'])
  execFileSync(prefix + 'objcopy', ['-O', 'binary', '-j', '.text', base + '.elf', base + '.text'])
  const code = readFileSync(base + '.text')
  if (!code.equals(text(rom))) throw Error('Guest code differs from the checked RV32I text')
  return code
}

export function gpioGuest(dir) {
  const code = dir ? assemble(dir, false) : text(false)
  const romCode = dir ? assemble(dir, true) : text(true)
  const rom = dir ? readFileSync(join(dir, 'reset.elf')) : testRom('esp32c3', reset, 243, romCode)
  // ESP-IDF app image with one IRAM segment and the required XOR checksum.
  const app = new Uint8Array((32 + code.length + 16) & ~15)
  const header = new DataView(app.buffer)
  app.set([0xe9, 1])
  header.setUint32(4, entry, true)
  header.setUint16(12, 5, true)
  header.setUint32(24, entry, true)
  header.setUint32(28, code.length, true)
  app.set(code, 32)
  app[app.length - 1] = code.reduce((sum, byte) => sum ^ byte, 0xef)
  const flash = new Uint8Array(0x20000).fill(0xff)
  flash.set(app, 0x10000)
  flash[0x12000] = 1
  return {app, flash, rom}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const rebuild = args[0] === '--assemble'
  if (rebuild) args.shift()
  if (args.length !== 1) throw Error('Usage: node tools/esp32-gpio.mjs [--assemble] NEW_DIRECTORY')
  const dir = resolve(args[0])
  mkdirSync(dir)
  const {app, rom, flash} = gpioGuest(rebuild ? dir : undefined)
  writeFileSync(join(dir, 'app.bin'), app)
  writeFileSync(join(dir, 'flash.bin'), flash)
  if (!rebuild) writeFileSync(join(dir, 'reset.elf'), rom)
}
