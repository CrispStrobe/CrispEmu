// SPDX-License-Identifier: MPL-2.0
// Memory and device adapters. All CPUs and both circuit solvers come from cw-board.
const ram = 'B8 2A 00 A3 00 05 A1 00 05 F4'
const functional = 'Start at 0000:0000 with 1 MiB RAM. Write 42 to $0500 and read it back.'
const wired = 'Reset jumps to F000:0100. Watch RAM at $0500. Open D0 to interrupt the transfer. Full 64 KiB images supply their own reset vector.'
export const boards = {
  m6809: ['MC6809 trainer', '86 2A B7 A0 01 20 FE', 'ROM at $F000. Write 42 to the MC6850 at $A001 and loop. A full 4 KiB ROM supplies its own vectors.'],
  i80286: ['80286 · functional', ram, functional],
  i80386: ['80386 · functional', ram, functional],
  harris286: ['Harris 80C286 · wired boot CPU', ram, wired],
  i80386dx: ['80386DX · wired', ram, wired]
}
export const isWired = id => id === 'harris286' || id === 'i80386dx'

async function functionalCPU(dx, bytes, emit) {
  const memory = new Uint8Array(1024 * 1024)
  memory.set(bytes)
  const out = (port, value) => emit('OUT ' + port, value)
  const bus = {
    read: address => memory[address >>> 0] ?? 255,
    write(address, value) {
      memory[address >>> 0] = value
      if (address === 0x500) emit('RAM 0500', value & 255)
    },
    out, outPort: out
  }
  let cpu
  if (dx) {
    const {ExperimentalI80386} = await import('./pc-emulator/src/experimental/i80386.js')
    cpu = new ExperimentalI80386(bus, {cpuProfile: 'strict386'})
  } else {
    const {ProtectedI80286} = await import('./pc-emulator/src/experimental/i80286-protected.js')
    cpu = new ProtectedI80286(bus)
    cpu.cs = cpu.ip = 0
  }
  const {disasmI80386} = await import('./pc-emulator/src/i80386-disasm.js')
  const names = dx ? ['eax','ebx','ecx','edx','ebp','esp','esi','edi','eip','eflags','cr0'] :
    ['ax','bx','cx','dx','bp','sp','si','di','ip','flags','msw']
  return {
    memory: () => memory, pc: () => dx ? cpu.eip : cpu.ip,
    decode() {
      if (dx ? cpu.cr0 & 1 : cpu.msw & 1) return
      const ip = dx ? cpu.eip : cpu.ip
      return disasmI80386(bus.read, (cpu.cs << 4) + ip, {eip: ip}).text
    },
    step() {
      cpu.step()
      if (cpu.shutdown) throw Error('CPU shutdown')
      if (cpu.halted) return 'halted'
    },
    read: () => ({registers: Object.fromEntries([...names,'cs','ds','es','ss'].map(k => [k, cpu[k]]))})
  }
}

async function wiredCPU(dx, bytes, emit, {solver = 'compiled', disconnect = false, phase = false, hold = 0}) {
  if (!Number.isInteger(hold) || hold < 0 || hold > 32) throw Error('Hold READY for 0–32 ticks')
  if (!['compiled','reference'].includes(solver)) throw Error('Unknown circuit solver')
  if (bytes.length > 0xfef0 && bytes.length !== 65536) throw Error('Program overlaps the reset vector')
  const rom = new Uint8Array(65536).fill(255)
  if (bytes.length === rom.length) rom.set(bytes)
  else {
    rom.set([0xea, 0, 1, 0, 0xf0], 0xfff0)
    rom.set(bytes, 0x100)
  }
  const {registerBusMemory} = await import('./engines/board/devices/bus-memory.js')
  const {getDevice} = await import('./engines/board/devices.js')
  if (!getDevice('62256')) registerBusMemory()
  const options = {
    enabled: true, rom, romLowAlias: true, netBackend: solver,
    editWires: wires => disconnect ? wires.filter(w => !(w.to === 'ram0' && w.toTerminal === 'd0')) : wires
  }
  let advance, state
  if (dx) {
    const {createI80386DXMemoryBoard} = await import('./engines/board/experimental/i80386dx-memory-board.js')
    const board = createI80386DXMemoryBoard(options)
    board.stepPhase({reset: true})
    advance = stalled => board.stepPhase({holdReady: stalled})
    state = () => board.snapshot().cpu
  } else {
    const {createHarrisMemoryBoard} = await import('./engines/board/experimental/harris-80c286-memory-board.js')
    const {HarrisBootCPU} = await import('./engines/board/experimental/harris-80c286-boot-cpu.js')
    const cpu = new HarrisBootCPU({enabled: true, board: createHarrisMemoryBoard(options)})
    cpu.initialize()
    advance = stalled => cpu.stepClock(Number(stalled))
    state = () => cpu
  }
  const transfers = []
  let ticks = 0
  return {
    step() {
      const before = state().retired
      for (let n = 0; n < 4096; n++) {
        const cycle = advance(ticks < hold)
        ticks++
        if (cycle) {
          const {kind, address, width, waits} = cycle
          const value = cycle.data ?? cycle.value
          if (transfers.length === 64) transfers.shift()
          transfers.push({tick: ticks, kind, address, width, value, waits})
          if (kind === 'memory-read' && address === 0x500) emit('RAM 0500', value)
        }
        const current = state()
        if (current.status === 'halted') return 'halted'
        if (current.status !== 'running') throw Error(current.fault?.message || current.status)
        if (phase || current.retired !== before) return
      }
      throw Error('No instruction retired in 4096 bus ticks')
    },
    read() {
      const s = state()
      return {solver, ticks, unit: dx ? 'phases' : 'clocks', retired: s.retired,
        transfers: structuredClone(transfers), registers: dx ?
          {cs: s.cs, base: s.csBase, eip: s.eip, eax: s.eax, edx: s.edx, eflags: s.eflags} :
          {cs: s.cs, base: s.csBase, ip: s.ip, ...s.regs, flags: s.flags}}
    }
  }
}

export async function createBoard(id, bytes, emit, options) {
  if (isWired(id)) return wiredCPU(id === 'i80386dx', bytes, emit, options)
  if (id !== 'm6809') return functionalCPU(id === 'i80386', bytes, emit)
  if (bytes.length > 4096) throw Error('MC6809 ROM exceeds 4096 bytes')
  const {M6809Trainer} = await import('./engines/board/m6809-trainer.js')
  const rom = new Uint8Array(4096)
  rom.set(bytes)
  if (bytes.length !== rom.length) rom.set([0xf0, 0], 4094)
  const m = new M6809Trainer({rom, onSerial: value => emit('ACIA', value)})
  return {
    pc: () => m.pc, memory: () => m.mem,
    input(value) {
      if (!/^[0-9a-f]{2}$/i.test(value)) throw Error('Enter one hexadecimal serial byte')
      if (m.acia.rdrf) throw Error('ACIA input is still pending')
      m.sendSerial(parseInt(value, 16))
    },
    step() {
      m.step()
      m.serialOut.length = 0
      if (m.fault) throw Error(m.fault)
      if (m.halted) return 'halted'
    },
    read: () => ({cycles: m.cycles, registers: {...m.registers(), rxReady: Number(m.acia.rdrf)}})
  }
}
