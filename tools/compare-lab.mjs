// SPDX-License-Identifier: MPL-2.0
// Small in-process differential check. Excludes module and machine startup.
import assert from 'node:assert/strict'
import {createLab} from '../lab.js'
import {parseBytes} from '../trace.js'

const code = parseBytes('13 05 15 00 6F F0 DF FF') // ADDI a0,a0,1 / JAL zero,-4
const variants = [
  ['uncached', {decodeCache: false}, 10000],
  ['cached', {}, 10000],
  ['cached, frequent snapshots', {}, 100],
  ['cached, deferred snapshots', {}, 100, true]
]
const samples = variants.map(() => [])
const sessions = await Promise.all(variants.map(([, opts]) => createLab('rv32', code, opts)))
for (let round = 0; round < 8; round++) {
  let reference
  for (let j = 0; j < sessions.length; j++) {
    const i = (j + round) % sessions.length
    const chunk = variants[i][2]
    let state
    const start = performance.now()
    for (let k = 0; k < 100000; k += chunk) {
      if (variants[i][3]) sessions[i].advance(chunk)
      else state = sessions[i].run(chunk)
    }
    state ??= sessions[i].snapshot()
    const duration = performance.now() - start
    assert.equal(state.reason, 'limit')
    assert.equal(state.registers.x10, 50000 * (round + 1))
    reference ??= state
    assert.deepEqual(state, reference)
    if (round) samples[i].push(duration)
  }
}
for (const [i, times] of samples.entries()) {
  const ms = times.sort((a, b) => a - b)[3]
  console.log(variants[i][0], 'median ms per 100k steps', ms.toFixed(3))
}
