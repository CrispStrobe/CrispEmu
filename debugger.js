// SPDX-License-Identifier: MPL-2.0
export function address(value) {
  if (value == null || value === '') return
  if (typeof value !== 'string' || !/^(?:0x|\$)?[0-9a-f]{1,8}$/i.test(value)) throw Error('Use 1–8 hexadecimal digits')
  return parseInt(value.replace(/^\$/, ''), 16)
}

// Debug reads never touch the device bus. Use an explicit side-effect-free
// memory view when available, otherwise identify the original file by offset.
export function debuggerFor(cpu, image) {
  const pc = cpu.pc || (() => {
    const r = cpu.read().registers
    return r.pc ?? r.eip ?? r.ip
  })
  let pausedAt
  const path = new Uint32Array(64)
  let count = 0
  function prepare(debug = {}) {
    const stop = address(debug.breakpoint)
    const start = address(debug.memory)
    const memory = start === undefined ? null : cpu.memory ? cpu.memory() : image
    const base = cpu.memoryBase || 0
    if (start !== undefined && (!(memory instanceof Uint8Array) || start < base || start >= base + memory.length))
      throw Error('Address outside ' + (cpu.memory ? 'inspectable memory' : 'binary image'))
    if (!debug.history) count = 0
    if ((debug.history || stop !== undefined) && !Number.isInteger(pc()))
      throw Error('This engine does not expose a program counter')
    const resume = pausedAt
    pausedAt = undefined
    return {
      before: stop === undefined && !debug.history ? null : i => {
        const at = pc()
        if (at === stop && (i || resume !== at)) {
          pausedAt = at
          return true
        }
        if (debug.history) path[count++ % path.length] = at
        return false
      },
      finish(state) {
        if (debug.history) state.history = Array.from({length: Math.min(count, path.length)},
          (_, i) => path[(Math.max(0, count - path.length) + i) % path.length])
        if (start !== undefined) {
          const offset = start - base
          state.memory = {start, space: cpu.memory ? 'memory' : 'file', bytes: Array.from((cpu.memory ? cpu.memory() : memory).subarray(offset, offset + 32))}
        }
        if (cpu.decode && (debug.history || stop !== undefined || start !== undefined))
          state.instruction = cpu.decode()
        return state
      }
    }
  }
  return prepare
}
