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

// Test-only directory and two original PRGs. The first is a BASIC POKE
// program, and the second spans two sectors so terminal length is exercised.
export function d64Fixture(tracks = 35, errors = false) {
  const sectors = tracks === 35 ? 683 : tracks === 40 ? 768 : 802
  const image = new Uint8Array(sectors * (errors ? 257 : 256))
  if (errors) image.fill(1, sectors * 256)
  const bam = 17 * 21 * 256
  const directory = bam + 256
  const text = new TextEncoder()
  image.set([18, 1, 65], bam)
  image.fill(0xa0, bam + 0x90, bam + 0xa0)
  image.set(text.encode('CRISPEMU'), bam + 0x90)
  image.set([0, 0xff], directory)
  function entry(slot, name, type, block, count) {
    const at = directory + slot * 32
    image.set([type, 1, block], at + 2)
    image.fill(0xa0, at + 5, at + 21)
    image.set(text.encode(name), at + 5)
    image[at + 30] = count
  }
  entry(0, 'RUN ME', 0x82, 0, 1)
  entry(1, 'TWO BLOCKS', 0xc2, 1, 2)
  entry(2, 'OPEN', 2, 3, 1)
  entry(3, 'TEXT', 0x81, 4, 1)
  const body = Uint8Array.of(0x97, ...text.encode('49152,42'), 0)
  const next = 0x0801 + body.length + 4
  const program = Uint8Array.of(1, 8, next & 255, next >> 8, 10, 0, ...body, 0, 0)
  image.set([0, program.length + 1, ...program])
  image.set([1, 2, 1, 0xc0], 256)
  image.fill(0x5a, 260, 512)
  image.set([0, 3, 0x39, 0x72], 512)
  return {image, directory, program}
}

// An original PETSCII file spanning two sectors, with a second
// empty file for end-of-information handling.
export function d64SequentialFixture() {
  const {image, directory} = d64Fixture()
  const encode = text => new TextEncoder().encode(text)
  const data = new Uint8Array(256).fill(65, 0, 254)
  data.set(encode('XY'), 254)
  image.set([1, 5], 4 * 256)
  image.set(data.subarray(0, 254), 4 * 256 + 2)
  image.set([0, 3, 88, 89], 5 * 256)
  image[directory + 126] = 2
  image.set([0x81, 1, 6], directory + 130)
  image.fill(0xa0, directory + 133, directory + 149)
  image.set(encode('EMPTY'), directory + 133)
  image[directory + 158] = 1
  image.set([0, 1], 6 * 256)
  return {image, data}
}
