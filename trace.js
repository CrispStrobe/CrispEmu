// SPDX-License-Identifier: MPL-2.0
import {W65C02, NMOS6502, Z80} from './cpu-cores/index.js'

const models = {W65C02, NMOS6502, Z80}
export const examples = {
  W65C02: 'A2 08 8E 00 40 CA D0 FA DB',
  NMOS6502: 'A2 08 8E 00 40 CA D0 FA 4C 08 02',
  Z80: '3E 08 32 00 40 3D 20 FA 76'
}

export function address(value) {
  if (typeof value === 'string' && /^(?:0x|\$)?[0-9a-f]{1,4}$/i.test(value))
    return parseInt(value.replace(/^\$/, ''), 16)
  if (Number.isInteger(value) && value >= 0 && value <= 65535) return value
  throw new RangeError('Expected a hex address from 0000 to FFFF')
}

export function parseBytes(text, maxBytes = 65536) {
  const tokens = text.trim().split(/\s+/)
  if (tokens.length > maxBytes || !tokens.every(token => /^[0-9a-f]{2}$/i.test(token)))
    throw new Error('Use up to ' + maxBytes + ' two-digit hex bytes separated by spaces')
  return Uint8Array.from(tokens, token => parseInt(token, 16))
}

export function createTrace({model, bytes, load = 0x200, start = load}) {
  if (!Object.hasOwn(models, model)) throw new Error('Unknown CPU')
  load = address(load)
  start = address(start)
  if (!(bytes instanceof Uint8Array) || !bytes.length || load + bytes.length > 65536)
    throw new RangeError('Program must fit in 64 KiB starting at the load address')
  const original = Uint8Array.from(bytes)
  const ram = new Uint8Array(65536)
  const names = model === 'Z80' ? ['pc', 'sp', 'af', 'bc', 'de', 'hl', 'ix', 'iy'] : ['pc', 'a', 'x', 'y', 's', 'p']
  let cpu, steps, history, writes, reason
  // Keep the boundary before the oldest instruction as well as each result.
  // Reuse register slots for long runs, copying only on read.
  const states = Array.from({length: 65}, () => ({registers: {}}))
  function capture() {
    const slot = states[steps % states.length]
    slot.cycles = cpu.cycles
    for (const name of names) slot.registers[name] = cpu[name]
  }

  function stateAt(step = steps) {
    const first = steps - history.length
    if (!Number.isSafeInteger(step) || step < first || step > steps)
      throw new RangeError('Choose a step from ' + first + ' to ' + steps)
    const {registers, cycles} = states[step % states.length]
    const previous = step > first ? states[(step - 1) % states.length].registers : null
    const changed = previous ? names.filter(name => previous[name] !== registers[name]) : []
    const flags = {}
    const changedFlags = []
    const z80 = model === 'Z80'
    const status = z80 ? 'af' : 'p'
    const labels = z80 ? ['C', 'N', 'P/V', null, 'H', null, 'Z', 'S'] :
      ['C', 'Z', 'I', 'D', null, null, 'V', 'N']
    labels.forEach((name, bit) => {
      if (!name) return
      flags[name] = (registers[status] >> bit) & 1
      if (previous && ((registers[status] ^ previous[status]) & (1 << bit))) changedFlags.push(name)
    })
    const stack = z80 ? registers.sp : 0x100 | registers.s
    return {step, cycles, registers: {...registers}, flags, changed, changedFlags, stack}
  }

  const bus = {
    read: addr => ram[addr],
    write(addr, value) {
      writes.push({address: addr, before: ram[addr], value})
      ram[addr] = value
    }
  }

  function reset() {
    ram.fill(0)
    ram.set(original, load)
    writes = []
    cpu = new models[model](bus)
    cpu.pc = start
    history = []
    steps = 0
    reason = 'ready'
    capture()
    return snapshot()
  }

  function snapshot() {
    const trace = history.length < 64 ? history : history.slice(steps % 64).concat(history.slice(0, steps % 64))
    return {model, reason, steps, cycles: cpu.cycles,
      registers: Object.fromEntries(names.map(name => [name, cpu[name]])),
      trace: structuredClone(trace)}
  }

  // RAM after a retained instruction, or just before the oldest one.
  // Undo writes in reverse bus order on a small detached window only.
  function memory(at, step = steps) {
    const focus = address(at)
    const base = focus & 0xffc0
    const first = steps - history.length
    if (!Number.isSafeInteger(step) || step < first || step > steps)
      throw new RangeError('Choose a memory step from ' + first + ' to ' + steps)
    const data = ram.slice(base, base + 64)
    function undo(changes) {
      for (let i = changes.length - 1; i >= 0; i--) {
        const {address, before} = changes[i]
        if (address >= base && address < base + 64) data[address - base] = before
      }
    }
    if (reason === 'fault') undo(writes)
    for (let n = steps; n > step; n--) undo(history[(n - 1) % 64].writes)
    const selected = step > first ? history[(step - 1) % 64] : null
    return {step, base, focus, bytes: Array.from(data), writes: structuredClone(selected?.writes ?? [])}
  }

  function run(limit, {breakpoint, watch} = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw new RangeError('Choose 1 to 10000 instructions')
    if (breakpoint !== undefined) breakpoint = address(breakpoint)
    if (watch !== undefined) watch = address(watch)
    if (cpu.stopped || cpu.waiting || cpu.halted || reason === 'fault') return snapshot()
    reason = 'limit'
    for (let i = 0; i < limit; i++) {
      const pc = cpu.pc
      if (pc === breakpoint) { reason = 'breakpoint'; break }
      const opcode = ram[pc]
      const before = cpu.cycles
      writes = []
      try { cpu.step() } catch (error) {
        reason = 'fault'
        throw error
      }
      history[steps % 64] = {step: ++steps, pc, opcode, cycles: cpu.cycles - before, writes}
      capture()
      if (cpu.halted || cpu.stopped) { reason = 'halted'; break }
      if (cpu.waiting) { reason = 'waiting'; break }
      if (watch !== undefined && writes.some(write => write.address === watch)) {
        reason = 'write'
        break
      }
    }
    return snapshot()
  }
  reset()
  return {reset, run, snapshot, stateAt, memory, peek: addr => ram[address(addr)]}
}
