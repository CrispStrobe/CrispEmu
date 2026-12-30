// SPDX-License-Identifier: MPL-2.0
import {computerProfiles, createComputer} from './computers.js'
import {esp32ImageLimit, esp32Profiles, createEsp32} from './esp32.js'
import {pdp11Profiles, createPdp11} from './pdp11.js'
import {debuggerFor} from './debugger.js'
import {avrFlashSize, avrProfiles, createAvr} from './avr.js'
import {armProfiles, createArm} from './arm.js'
import {extra8052Profiles, create8052} from './emu8052.js'
import {m68kProfiles, createM68k} from './m68k.js'
import {espProfiles, createEsp} from './esp8266.js'
import {intelHex, parseIntelHex} from './intel-hex.js'
import {boards, createBoard, isWired} from './boards.js'
import {trainers, listings, createTrainer} from './trainers.js'
const parts = {stc12c5a60s2: 0, stc15f2k60s2: 1, stc89c52: 2, stc89c52rc: 2, stc15w408as: 3, stc12c5a16s2: 4}
// A taken branch synchronizes the 8088 prefetch timing estimator.
const x86 = 'EB 00 B0 80 E6 03 B0 2A E6 00 F4'
const mcs = '74 2A F5 90 80 FE'
export const profiles = {
  ...pdp11Profiles, ...computerProfiles, ...esp32Profiles,
  ...avrProfiles,
  ...armProfiles,
  ...extra8052Profiles,
  ...m68kProfiles,
  ...espProfiles,
  ...boards, ...trainers,
  i8085: ['Intel 8085', '3E 2A D3 01 76', 'Write 42 to port 1 through the address latch, then halt.'],
  cdp1802: ['RCA CDP1802', '7B 61 2A 7A 00', 'Raise Q, send 42 to port 1, lower Q and wait.'],
  i8086: ['Intel 8086', x86, 'Configure the 8255 and write 42 to port A.'],
  i8088: ['Intel 8088', x86, 'Run the same 8255 program with 8088 timing estimates.'],
  rv32uart: ['RISC-V RV32IMAC · 16550', 'B7 00 00 10 13 05 A0 02 23 80 A0 00 73 00 10 00', '16550 UART at $10000000 with machine external interrupt. Reset, then send a hex byte to a receiver program.'],
  rv32: ['RISC-V RV32IMA', 'B7 00 00 10 13 05 A0 02 23 80 A0 00 73 00 10 00', 'Store 42 at $10000000 (byte output) and stop on EBREAK.'],
  ...Object.fromEntries(['8051', ...Object.keys(parts)].map(id =>
    [id, [id.toUpperCase(), mcs, 'Write 42 to P1 and loop. Use a step limit to stop.']]))
}

async function make8051(id, bytes, emit) {
  const base = new URL('./engines/stc/', import.meta.url)
  let factory = globalThis.createEmu8051
  if (!factory && typeof importScripts === 'function') {
    importScripts(new URL('emu8051.js', base).href)
    factory = globalThis.createEmu8051
  }
  if (!factory && typeof process !== 'undefined') factory = (await import('./engines/stc/emu8051.js')).default
  if (!factory) throw Error('Load engines/stc/emu8051.js as a classic script first')
  const e = await factory({locateFile: name => new URL(name, base).href})
  e._emu_init(id === '8051' ? 0 : 1)
  if (id !== '8051') e._emu_set_part(parts[id])
  const flash = id === '8051' ? 65536 : e._emu_get_flash_size()
  if (bytes.length > flash) throw Error('Program exceeds ' + flash + ' bytes of flash')
  const text = intelHex(bytes)
  // ccall places string arguments on the WASM stack. A full-size Intel HEX
  // image is larger than that stack, so use a temporary heap allocation.
  const ptr = e._malloc(text.length + 1)
  if (!ptr) throw Error('Cannot allocate 8051 program buffer')
  try {
    e.stringToUTF8(text, ptr, text.length + 1)
    if (e._emu_load_hex(ptr, text.length) !== 0) throw Error('8051 program load failed')
  } finally { e._free(ptr) }
  let cycles = 0
  return {
    pc: () => e._emu_get_pc(),
    step() {
      const before = e._emu_get_sfr(0x90)
      for (let i = 0; i < 256; i++) {
        cycles++
        if (!e._emu_tick()) continue
        const after = e._emu_get_sfr(0x90)
        if (after !== before) emit('P1', after)
        return
      }
      throw Error('8051 did not retire an instruction within 256 ticks')
    },
    read: () => ({cycles, flash, registers: {pc: e._emu_get_pc(), acc: e._emu_dbg_acc(),
      b: e._emu_dbg_b(), psw: e._emu_dbg_psw(), sp: e._emu_dbg_sp(), dptr: e._emu_dbg_dptr(), p1: e._emu_get_sfr(0x90)}})
  }
}

function drivePort(ports, value, first) {
  const match = /^IN([0-9a-f]{1,2})=([0-9a-f]{2})$/i.exec(value)
  if (!match) return false
  const port = parseInt(match[1], 16)
  if (port < first || port >= ports.length) throw Error('Input port out of range')
  ports[port] = parseInt(match[2], 16)
  return true
}

async function machine(id, bytes, emit, options) {
  if (!isWired(id) && (options.phase || options.disconnect || options.solver != null || options.hold != null)) throw Error('Choose a wired x86 processor')
  if (Object.hasOwn(pdp11Profiles, id)) return createPdp11(id, bytes, emit, options)
  if (Object.hasOwn(computerProfiles, id)) return createComputer(id, bytes, emit, options)
  if (Object.hasOwn(esp32Profiles, id)) return createEsp32(id, bytes, emit, options)
  if (Object.hasOwn(avrProfiles, id)) return createAvr(id, bytes, emit, options)
  if (Object.hasOwn(armProfiles, id)) return createArm(id, bytes, emit, options)
  if (Object.hasOwn(extra8052Profiles, id)) return create8052(id, bytes, emit, options)
  if (Object.hasOwn(m68kProfiles, id)) return createM68k(id, bytes, emit, options)
  if (Object.hasOwn(espProfiles, id)) return createEsp(id, bytes, emit, options)
  if (Object.hasOwn(boards, id)) return createBoard(id, bytes, emit, options)
  if (Object.hasOwn(trainers, id)) return createTrainer(id, bytes, emit)
  const port = (n, value) => emit('OUT ' + n, value)
  if (id === 'i8085') {
    const {I8085Machine} = await import('./engines/i8085.js')
    const cpu = new I8085Machine({onIoWrite: port})
    cpu.mem.set(bytes)
    return {
      pc: () => cpu.pc, memory: () => cpu.mem,
      input(value) {
        if (drivePort(cpu.ioInputs, value, 0)) return
        if (!/^(trap|rst[567]5)$/i.test(value)) throw Error('Use IN01=2A, TRAP, RST55, RST65 or RST75')
        cpu.raiseInterrupt(value.toLowerCase())
      },
      step() {
        cpu.step()
        for (const irq of cpu.interruptLog) emit(irq.kind.toUpperCase(), irq.vector)
        cpu.interruptLog.length = 0
        if (cpu.fault) throw Error(cpu.fault)
        cpu.busTrace.length = cpu.ioWrites.length = cpu.memWrites.length = 0
        if (cpu.halted) return 'halted'
      },
      read: () => ({cycles: cpu.cycles, registers: cpu.registers()})
    }
  }
  if (id === 'cdp1802') {
    const {Cdp1802Machine} = await import('./engines/cdp1802.js')
    const cpu = new Cdp1802Machine({memoryBytes: 65536, onOut: port, onQChange: v => emit('Q', v)})
    cpu.mem.set(bytes)
    cpu.start(0)
    return {
      pc: () => cpu.r[cpu.p], memory: () => cpu.mem,
      input(value) {
        if (drivePort(cpu.inPorts, value, 1)) return
        const flag = /^EF([1-4])=([01])$/i.exec(value)
        if (flag) return cpu.setEF(Number(flag[1]), Number(flag[2]))
        if (/^DMA=[0-9a-f]{2}$/i.test(value)) return cpu.dmaIn(parseInt(value.slice(4), 16))
        throw Error('Use EF1=1, IN1=2A or DMA=2A')
      },
      step() {
        cpu.step()
        cpu.outEvents.length = 0
        if (cpu.waiting) return 'waiting'
      },
      read: () => ({cycles: cpu.cycles, registers: {pc: cpu.r[cpu.p], d: cpu.d, df: cpu.df,
        q: cpu.q, p: cpu.p, x: cpu.x, ...Object.fromEntries(Array.from(cpu.r, (v, i) => ['r' + i.toString(16), v]))}})
    }
  }
  if (id === 'rv32' || id === 'rv32uart') {
    const {RiscV32} = await import('./engines/riscv32.js')
    const mem = new Uint8Array(65536)
    mem.set(bytes)
    const uart = id === 'rv32uart' && (await import('./engines/riscv32-uart.js')).createUart({
      onSerial: v => emit('UART', v), onRx: level => cpu.setInterruptPending(1 << 11, level)
    })
    const cpu = new RiscV32(mem, {decodeCache: options.decodeCache !== false, ramMirror: false, io8: [uart || {
      base: 0x10000000, size: 1, load8: () => 0, store8: (_, v) => emit('OUT', v)}]})
    return {
      pc: () => cpu.pc, memory: () => mem,
      input: uart ? value => {
        if (!/^[0-9a-f]{2}$/i.test(value)) throw Error('Enter one hexadecimal serial byte')
        uart.rxPush(parseInt(value, 16))
      } : undefined,
      step() {
        cpu.step()
        if (cpu.trap) throw Error(cpu.trap.cause + ' at PC ' + cpu.trap.pc)
        if (cpu.halted) return 'halted'
      },
      read: () => ({retired: cpu.instret, registers: {pc: cpu.pc,
        ...Object.fromEntries(Array.from(cpu.x, (v, i) => ['x' + i, v >>> 0]))}})
    }
  }
  if (id === 'i8086' || id === 'i8088') {
    const {I8086Machine, BREADBOARD8086, TIERA8088} = await import('./pc-emulator/src/i8086-machine.js')
    const timed = id === 'i8088'
    const board = new I8086Machine(timed ? TIERA8088 : BREADBOARD8086, {
      onPortAccess: event => { if (event.dir === 'out') port(event.port, event.value) }
    })
    if (timed) board.enableI8088CycleTiming(true, await import('./pc-emulator/src/i8088-timing.js'))
    board.mem.set(bytes)
    const cpu = board.cpu
    cpu.cs = cpu.ip = 0
    const {disasmI8086} = await import('./pc-emulator/src/i8086-disasm.js')
    return {
      pc: () => cpu.ip, memory: () => board.mem,
      decode: () => disasmI8086(a => board.mem[a & 0xfffff], (cpu.cs << 4) + cpu.ip, {ip: cpu.ip}).text,
      step() { board.step(); if (cpu.halted) return 'halted' },
      read: () => ({cycles: board.cycles, timing: board.cycleTimingStats(),
        registers: Object.fromEntries(['cs','ip','ax','bx','cx','dx','si','di','bp','sp','ds','es','ss','flags'].map(k => [k, cpu[k]]))})
    }
  }
  if (id === '8051' || Object.hasOwn(parts, id)) return make8051(id, bytes, emit)
  throw Error('Missing processor adapter for ' + id)
}

export function inputPrompt(id) {
  if (id === 'i8085') return 'IN01=2A, TRAP, RST55, RST65 or RST75'
  if (id === 'cdp1802') return 'IN1=2A, EF1=1 or DMA=2A'
  if (Object.hasOwn(avrProfiles, id)) return 'Drive PB0=1 or send RX=65'
  if (Object.hasOwn(esp32Profiles, id)) return 'UART0 byte (00–FF)'
  if (id === 'm6809' || id === 'searle') return 'ACIA byte (00–FF)'
  if (['m68000', 'rv32uart'].includes(id)) return 'UART byte (00–FF)'
  if (id === 'kim1') return 'Port B (00–FF)'
  if (id === 'cpm64k') return 'Console line'
  if (id.startsWith('spectrum')) return 'Keys (caps z, enter or release)'
}

export function acceptsIntelHex(id) {
  return Object.hasOwn(avrProfiles, id) || Object.hasOwn(parts, id) || id === '8051' || id === '8052'
}

export function loadIntelHex(id, source) {
  if (!acceptsIntelHex(id)) throw Error('Intel HEX requires AVR, 8051, 8052 or STC')
  return parseIntelHex(source, imageLimit(id), Object.hasOwn(avrProfiles, id))
}

export function imageLimit(id, firmware = false, flash = false) {
  if (firmware) {
    const limit = esp32ImageLimit(id, flash)
    if (!limit) throw Error('Firmware images require an ESP32 profile')
    return limit
  }
  return avrFlashSize(id) ?? 65536
}

export async function createLab(id, bytes, options = {}) {
  if (!Object.hasOwn(profiles, id)) throw Error('Unknown processor')
  if ((options.system || (options.diskImage !== undefined && id !== 'pdp11')) && id !== 'cpm64k') throw Error('System image requires the CP/M 64K board')
  if (options.decodeCache === false && !['rv32', 'rv32uart'].includes(id)) throw Error('Uncached execution requires RV32')
  if (options.firmware !== undefined && typeof options.firmware !== 'boolean') throw Error('Expected boolean firmware option')
  if (options.boot !== undefined && typeof options.boot !== 'boolean') throw Error('Expected boolean boot option')
  if (options.boot && (id !== 'pdp11' || !options.diskImage)) throw Error('Boot requires a PDP-11 RL02 disk')
  if (options.boot) {
    if (bytes != null) throw Error('Boot uses the disk instead of program bytes')
    bytes = new Uint8Array(0)
  }
  if (options.flash !== undefined && typeof options.flash !== 'boolean') throw Error('Expected boolean flash option')
  if (options.flash && !options.firmware) throw Error('Use firmware mode for ESP flash')
  if (options.rom !== undefined && !options.flash) throw Error('ROM requires ESP flash mode')
  const maxBytes = imageLimit(id, options.firmware, options.flash)
  const listing = typeof bytes === 'string'
  if (listing && (!Object.hasOwn(listings, id) || !bytes.trim() || bytes.length > 65536))
    throw Error('Use a nonempty CARDIAC or Microtronic listing up to 65536 characters')
  if (!listing && (!(bytes instanceof Uint8Array) || (!bytes.length && !options.boot) || bytes.length > maxBytes)) throw Error('Choose 1–' + maxBytes + ' bytes')
  const original = listing ? bytes : Uint8Array.from(bytes)
  let steps = 0, reason = 'ready', fault
  const events = []
  let cursor = 0
  const cpu = await machine(id, original, (port, value) => {
    events[cursor] = {step: steps + 1, port, value}
    cursor = (cursor + 1) & 63
  }, options)
  const prepare = debuggerFor(cpu, cpu.fileImage ?? original)
  const snapshot = () => ({id, steps, reason, fault, ...cpu.read(), events: structuredClone(events.length < 64 || !cursor ? events : events.slice(cursor).concat(events.slice(0, cursor)))})
  function execute(limit, control) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw Error('Choose 1–10000 steps')
    if (!['ready', 'limit', 'breakpoint', 'watchpoint'].includes(reason)) return reason
    reason = 'limit'
    for (let i = 0; i < limit; i++) {
      if (cpu.needsBatch?.()) break
      if (control.before && control.before(i)) { reason = 'breakpoint'; break }
      let stop
      try { stop = cpu.step() }
      catch (error) { reason = 'fault'; fault = error.message || String(error); break }
      // CARDIAC retries INP at the same PC until a card is available.
      if (id !== 'cardiac' || stop !== 'waiting') steps++
      const changed = control.after?.()
      if (stop || changed) { reason = stop || 'watchpoint'; break }
    }
    return reason
  }
  return {
    snapshot,
    saveDisk() {
      if (!cpu.diskImage) throw Error('No CP/M disk mounted')
      return cpu.diskImage()
    },
    advance(limit = 100) { return execute(limit, prepare()) },
    input(value) {
      const wake = (id === 'i8085' && reason === 'halted') || (id === 'cdp1802' && reason === 'waiting')
      if (!cpu.input || (!wake && (inputPrompt(id) ? !['ready', 'limit', 'breakpoint', 'watchpoint'].includes(reason) : reason !== 'waiting'))) throw Error('No input requested')
      cpu.input(String(value).trim())
      reason = 'ready'
    },
    runToPrompt(debug) {
      if (!cpu.diskImage) throw Error('Load a CP/M 2.2 system image first')
      const before = steps
      let state
      do {
        state = this.run(10000, debug)
        if (state.reason !== 'limit' || /(?:^|\n)A>$/.test(state.display)) return state
      } while (steps - before < 500000)
      return {...state, fault: 'No A> prompt within 500000 steps'}
    },
    inspect(debug) { return prepare(debug, true).finish(snapshot()) },
    async runAsync(limit = 100, debug) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw Error('Choose 1–10000 steps')
      if (cpu.prepareRun && ['ready', 'limit', 'breakpoint', 'watchpoint'].includes(reason))
        await cpu.prepareRun(limit)
      return this.run(limit, debug)
    },
    run(limit = 100, debug) {
      const control = prepare(debug)
      execute(limit, control)
      return control.finish(snapshot())
    }
  }
}
