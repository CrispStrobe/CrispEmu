// SPDX-License-Identifier: MPL-2.0
export function intelHex(bytes) {
  const hex = n => (n & 255).toString(16).padStart(2, '0').toUpperCase()
  let text = ''
  for (let i = 0; i < bytes.length; i += 16) {
    const data = bytes.subarray(i, i + 16)
    const row = [data.length, i >> 8, i & 255, 0, ...data]
    text += ':' + row.map(hex).join('') + hex(-row.reduce((a, b) => a + b)) + '\n'
  }
  return text + ':00000001FF\n'
}
