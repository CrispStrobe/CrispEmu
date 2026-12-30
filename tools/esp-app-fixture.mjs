// SPDX-License-Identifier: MPL-2.0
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
