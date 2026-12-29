// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict'
import {countdown} from './countdown.js'

for (const n of [1, 8, 128, 255]) {
  const writes = Array.from({length: n}, (_, i) => n - i)
  const expected = ['W65C02', 'NMOS6502', 'Z80'].map(model => ({
    model,
    steps: 1 + 3 * n,
    cycles: model === 'Z80' ? 29 * n + 2 : 9 * n + 1,
    pc: 0x0208,
    writes
  }))
  assert.deepEqual(countdown(n), expected)
}
for (const value of [0, -1, 256, NaN, 1.5]) {
  assert.throws(() => countdown(value), RangeError)
}
console.log('Passed countdown traces, timing, final PC and input bounds on all three cores')
