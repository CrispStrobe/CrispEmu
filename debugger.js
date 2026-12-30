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
  function prepare(debug = {}, inspect = false) {
    const points = debug.breakpoint ? debug.breakpoint.split(',').map(s => address(s.trim())) : []
    if (points.length > 16 || points.includes(undefined)) throw Error('Use up to 16 comma-separated PC addresses')
    const watch = address(debug.watch)
    if (watch !== undefined && !cpu.memory) throw Error('Watchpoints require live memory')
    const start = address(debug.memory)
    const memory = start === undefined && watch === undefined ? null : cpu.memory ? cpu.memory() : image
    const base = cpu.memoryBase || 0
    if (start !== undefined && (!(memory instanceof Uint8Array) || start < base || start >= base + memory.length))
      throw Error('Address outside ' + (cpu.memory ? 'inspectable memory' : 'binary image'))
    const index = watch - base
    if (watch !== undefined && (index < 0 || index >= memory.length)) throw Error('Watch address outside memory')
    const initial = watch === undefined ? undefined : memory[index]
    let change
    if ((debug.history || points.length) && !Number.isInteger(pc()))
      throw Error('This engine does not expose a program counter')
    const resume = pausedAt
    if (!inspect) {
      pausedAt = undefined
      if (!debug.history) count = 0
    }
    return {
      after: watch === undefined ? null : () => {
        const value = cpu.peek ? cpu.peek(watch) : memory[index]
        if (value === initial) return false
        change = {address: watch, before: initial, after: value}
        return true
      },
      before: !points.length && !debug.history ? null : i => {
        const at = pc()
        if (points.includes(at) && (i || resume !== at)) {
          pausedAt = at
          return true
        }
        if (debug.history) path[count++ % path.length] = at
        return false
      },
      finish(state) {
        if (change) state.change = change
        if (debug.history) state.history = Array.from({length: Math.min(count, path.length)},
          (_, i) => path[(Math.max(0, count - path.length) + i) % path.length])
        if (start !== undefined) {
          const offset = start - base
          state.memory = {start, space: cpu.memory ? 'memory' : 'file', bytes: Array.from((cpu.memory ? cpu.memory() : memory).subarray(offset, offset + 32))}
        }
        if (cpu.decode && (inspect || debug.history || points.length || watch !== undefined || start !== undefined))
          state.instruction = cpu.decode()
        return state
      }
    }
  }
  return prepare
}
