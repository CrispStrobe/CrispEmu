// SPDX-License-Identifier: MPL-2.0
export function diskWithByte(value, extended = true) {
  const disk = new Uint8Array(1024)
  const encode = string => new TextEncoder().encode(string)
  disk.set(encode(extended ? 'EXTENDED CPC DSK File\r\nDisk-Info\r\n' : 'MV - CPCEMU Disk-File\r\nDisk-Info\r\n'))
  disk.set(extended ? [1, 1, 0, 0, 3] : [1, 1, 0, 3], 0x30)
  disk.set(encode('Track-Info\r\n'), 256)
  disk.set([2, 1, 0x4e, 0xe5], 0x114)
  disk.set([0, 0, 0xc1, 2, 0, 0, 0, 2], 0x118)
  disk.fill(value, 512)
  return disk
}

// Original Z80 ROM. Motor on, then READ or WRITE DATA for C=H=0,
// R=$C1, N=2 and EOT=$C1 on drive A.
export function cpcDiskRoms(writeValue, partial = false) {
  const os = new Uint8Array(16384)
  const reading = writeValue === undefined
  const command = [reading ? 6 : 5, 0, 0, 0, 0xc1, 2, 0xc1, 0x4e, 0xff]
  const payload = reading ? [0xed, 0x78, 0x32, 0, 0x80] :
    partial ? [0x3e, writeValue, 0xed, 0x79] :
      [0x2e, 0, 0x26, 2, 0x1e, writeValue, 0x7b, 0xed, 0x79, 0x2b, 0x7c, 0xb5, 0x20, 0xf8]
  os.set([
    0xf3, 0x01, 0x7e, 0xfa, 0x3e, 1, 0xed, 0x79, 0x01, 0x7f, 0xfb,
    ...command.flatMap(byte => [0x3e, byte, 0xed, 0x79]),
    ...payload, 0x76
  ])
  return {os, basic: new Uint8Array(16384)}
}
