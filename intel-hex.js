// SPDX-License-Identifier: MPL-2.0
export function intelHex(bytes) {
  const hex = n => (n & 255).toString(16).padStart(2, '0').toUpperCase()
  const record = row => ':' + row.map(hex).join('') + hex(-row.reduce((a, b) => a + b)) + '\n'
  let text = ''
  for (let i = 0; i < bytes.length; i += 16) {
    if (i && !(i & 65535)) text += record([2, 0, 0, 4, i >>> 24, (i >>> 16) & 255])
    const data = bytes.subarray(i, i + 16)
    const row = [data.length, (i >> 8) & 255, i & 255, 0, ...data]
    text += record(row)
  }
  return text + ':00000001FF\n'
}

// Intel HEX addresses count bytes, even on AVR. Preserve erased flash in
// sparse images and reject misplaced data instead of truncating addresses.
export const hexFileLimit = 5 * 1024 * 1024
export function parseIntelHex(source, capacity, wordAligned = false) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 262144) throw Error('Invalid flash capacity')
  if (typeof source !== 'string' || source.length > hexFileLimit) throw Error('Invalid Intel HEX source')
  const image = new Uint8Array(capacity).fill(255)
  const used = new Uint8Array(capacity)
  let base = 0, end = 0, eof = false, number = 0
  for (const raw of source.split(/\r?\n/)) {
    number++
    const line = raw.trim()
    if (!line) continue
    const fail = reason => { throw Error('Intel HEX line ' + number + ': ' + reason) }
    if (eof) fail('data after EOF')
    if (!/^:(?:[\da-f]{2}){5,260}$/i.test(line)) fail('invalid record')
    const row = Uint8Array.from(line.slice(1).match(/../g), token => parseInt(token, 16))
    const [length, hi, lo, type] = row
    if (length + 5 !== row.length) fail('incorrect byte count')
    if (row.reduce((a, b) => a + b) & 255) fail('checksum mismatch')
    const offset = hi * 256 + lo
    if (type === 0) {
      const start = base + offset
      if (start + length > capacity || offset + length > 65536) fail('record exceeds flash or address window')
      for (let i = 0; i < length; i++) {
        if (used[start + i]) fail('overlapping data')
        image[start + i] = row[4 + i]
        used[start + i] = 1
      }
      if (length) end = Math.max(end, start + length)
    } else if (type === 1 && !offset && !length) {
      eof = true
    } else if ((type === 2 || type === 4) && !offset && length === 2) {
      base = (row[4] * 256 + row[5]) * (type === 2 ? 16 : 65536)
    } else if ((type === 3 || type === 5) && !offset && length === 4) {
      // The selected MCU starts at its hardware reset vector.
      if (row.subarray(4, 8).some(Boolean)) fail('nonzero start address unsupported')
    } else fail('invalid or unsupported record type ' + type)
  }
  if (!eof || !end) throw Error('Intel HEX requires program data and EOF')
  return image.slice(0, wordAligned ? end + (end % 2) : end)
}
