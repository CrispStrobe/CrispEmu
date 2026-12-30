// SPDX-License-Identifier: MPL-2.0
export function diskWithByte(value) {
  const disk = new Uint8Array(1024)
  const encode = string => new TextEncoder().encode(string)
  disk.set(encode('EXTENDED CPC DSK File\r\nDisk-Info\r\n'))
  disk.set([1, 1, 0, 0, 3], 0x30)
  disk.set(encode('Track-Info\r\n'), 256)
  disk.set([2, 1, 0x4e, 0xe5], 0x114)
  disk.set([0, 0, 0xc1, 2, 0, 0, 0, 2], 0x118)
  disk.fill(value, 512)
  return disk
}
