// SPDX-License-Identifier: MPL-2.0
import {esp32Profiles} from '../esp32.js'
import {parseBytes} from '../trace.js'

// One initialized DRAM word and a separate C3 code segment at a non-default
// entry. LUI x1,0x60000 / LUI x2,0x3fc80 / LW a0,0(x2) / SW a0,0(x1) / EBREAK.
export function c3App() {
  const bytes = parseBytes(
    'E9 02 00 00 40 00 38 40 EE 00 00 00 05 00 00 00 00 00 00 00 00 00 00 00 ' +
    '00 00 C8 3F 04 00 00 00 A5 00 00 00 ' +
    '40 00 38 40 14 00 00 00 B7 00 00 60 37 01 C8 3F 03 25 01 00 23 A0 A0 00 73 00 10 00 ' +
    '00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00')
  bytes[79] = bytes.subarray(44, 64).reduce((sum, byte) => sum ^ byte, 0xef ^ 0xa5)
  return bytes
}

export function c3Flash(length = 0x20000) {
  const flash = new Uint8Array(length).fill(0xff)
  flash.set(c3App(), 0x10000)
  flash[length - 1] = 0x77 // Separate data after the application's checksum.
  return flash
}

// Build a tiny original reset ROM for each chip. Its UART store is distinct
// from the app at 0x10000, so direct entry cannot satisfy the ROM test.
export function testRom(id, vector, machine, program = parseBytes(esp32Profiles[id][1])) {
  const rom = new Uint8Array(84 + program.length)
  const view = new DataView(rom.buffer)
  rom.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1])
  for (const [at, n] of [[16, 2], [18, machine], [40, 52], [42, 32], [44, 1]]) view.setUint16(at, n, true)
  for (const [at, n] of [[20, 1], [24, vector], [28, 52], [52, 1], [56, 84], [60, vector], [64, vector],
    [68, program.length], [72, program.length], [76, 5], [80, 4]]) view.setUint32(at, n, true)
  rom.set(program, 84)
  return rom
}
