// SPDX-License-Identifier: MPL-2.0
const spectrumDemo = '3E 2A D3 FE 21 50 60 22 8D 59 22 8F 59 22 91 59 22 AD 59 22 AF 59 22 B1 59 76'
const spectrumHint = 'Set the border and draw a red and green panel. Enter held keys (caps z, sym, space, enter) or release.'
export const computerProfiles = {
  cpm64k: ['Z80 · CP/M 64K board', '3E 2A D3 81 C9',
    'Raw code at $0100 returns to HALT. Add a CP/M 2.2 system image for a real boot with LAB.COM on drive A. Click Run to A>, then send DIR or LAB.'],
  kim1: ['KIM-1 · NMOS 6502', 'A9 FF 8D 01 17 A9 2A 8D 00 17 00',
    'Up to 512 bytes at $0200. Drive PA with 42 and return to the teaching monitor on BRK. PB accepts a hex byte with bit 6 reserved.'],
  spectrum48: ['ZX Spectrum 48K', spectrumDemo, 'ROM at $0000, up to 16 KiB. ' + spectrumHint],
  spectrum128: ['ZX Spectrum 128K', spectrumDemo, 'Up to two consecutive 16 KiB ROM banks, starting with ROM 0. ' + spectrumHint],
  searle: ['Searle Z80 · MC6850', '3E 2A D3 81 76',
    'ROM at $0000, up to 8 KiB. Write 42 over the ACIA at $81 and halt. Input accepts one hexadecimal byte.']
}

function hexByte(value) {
  if (!/^[\da-f]{2}$/i.test(value)) throw Error('Enter one hexadecimal byte')
  return parseInt(value, 16)
}

async function kim1(bytes, emit) {
  if (bytes.length > 512) throw Error('KIM-1 program exceeds 512 bytes at $0200')
  const {createKim1Machine, keyKim1Machine, stepKim1Machine, observeKim1Inputs} =
    await import('./engines/computers/kim1-machine.js')
  const source = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(' ')
  const m = createKim1Machine('0200: ' + source)
  keyKim1Machine(m, 'GO')
  return {
    pc: () => m.cpu.pc,
    memory: () => m.ram,
    input(value) { observeKim1Inputs(m, 0, hexByte(value)) },
    step() {
      const a = m.portA & m.ddrA, b = m.portB & m.ddrB
      stepKim1Machine(m, {singleStep: false})
      if (m.error) throw Error(m.error)
      if (a !== (m.portA & m.ddrA)) emit('PA', m.portA & m.ddrA)
      if (b !== (m.portB & m.ddrB)) emit('PB', m.portB & m.ddrB)
      if (!m.running) return 'halted'
    },
    read() {
      const {cycles, ...registers} = m.cpu
      return {cycles, display: m.display, registers: {...registers, pa: m.portA, pb: m.portB, ddra: m.ddrA, ddrb: m.ddrB}}
    }
  }
}

async function cpm(bytes, emit, {system, diskImage}) {
  const {Z80Machine, CPM64K} = await import('./pc-emulator/src/z80-machine.js')
  const {disasmZ80} = await import('./engines/computers/z80-disasm.js')
  if (bytes.length > 0xe300) throw Error('Program must fit between $0100 and $E400')
  let display = '', pending = []
  function onSerial(v) {
    emit('ACIA', v)
    if (v === 8) display = display.slice(0, -1)
    else if (v === 10 || (v >= 32 && v < 127)) display = (display + String.fromCharCode(v)).slice(-2048)
  }
  let m, disk
  if (system || diskImage !== undefined) {
    const {createCpmSystem, SYS_LEN} = await import('./engines/computers/cpm-system.js')
    if (diskImage !== undefined) {
      if (!(diskImage instanceof Uint8Array)) throw Error('Expected CP/M disk bytes')
      system ??= diskImage.subarray(0, SYS_LEN)
    }
    if (!(system instanceof Uint8Array) || (system.length !== SYS_LEN && system.length !== 5683))
      throw Error('Use a 5632 or 5683 byte CP/M 2.2 CCP+BDOS image for 64K')
    const url = new URL('./engines/computers/bios.bin', import.meta.url)
    const bios = url.protocol === 'file:' ? new Uint8Array(await (await import('node:fs/promises')).readFile(url)) :
      new Uint8Array(await (await fetch(url)).arrayBuffer())
    if (bios.length !== 527) throw Error('Could not load CP/M BIOS')
    const media = diskImage ? {diskImage} : {files: {'LAB.COM': bytes}}
    const computer = createCpmSystem({Z80Machine, CPM64K, bios, ccpBdos: system, ...media, onSerial})
    m = computer.machine
    disk = computer.disk
  } else {
    m = new Z80Machine(CPM64K, {onSerial})
    m.mem.set(bytes, 0x100)
    m.mem[0] = 0x76
    m.cpu.pc = 0x100
    m.cpu.sp = 0xfffe
  }
  const {cpu} = m
  const serial = m.chips.acia1
  return {
    diskImage: disk && (() => disk.slice()),
    pc: () => cpu.pc, memory: () => m.mem,
    decode: () => disasmZ80(a => m.mem[a & 65535], cpu.pc).text,
    input(value) {
      if (!/^[ -~]{0,80}$/.test(value) || pending.length) throw Error('Send one ASCII line after the previous input has drained')
      pending = Array.from(value + '\r', ch => ch.charCodeAt(0))
    },
    step() {
      if (pending.length && !serial.rdrf) serial.rxPush(pending.shift())
      m.step()
      if (cpu.halted && !cpu.iff1) return 'halted'
    },
    read: () => ({cycles: m.cycles, display, registers: {pc: cpu.pc, sp: cpu.sp, a: cpu.a, f: cpu.f, bc: cpu.bc, de: cpu.de, hl: cpu.hl}})
  }
}

export async function createComputer(id, bytes, emit, options = {}) {
  if (id === 'cpm64k') return cpm(bytes, emit, options)
  if (!Object.hasOwn(computerProfiles, id)) throw Error('Unknown computer')
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw Error('Choose a nonempty binary')
  if (id === 'kim1') return kim1(bytes, emit)
  const serial = id === 'searle', banked = id === 'spectrum128'
  const capacity = serial ? 8192 : banked ? 32768 : 16384
  if (bytes.length > capacity) throw Error('ROM exceeds ' + capacity + ' bytes')
  const {Z80Machine, SEARLE} = await import('./pc-emulator/src/z80-machine.js')
  const m = new Z80Machine(serial ? SEARLE : {
    clockHz: banked ? 3546900 : 3500000, ula: true, zx128: banked, contention: true,
    regions: [{kind: 'rom', start: 0, end: 0x3fff}, {kind: 'ram', start: 0x4000, end: 0xffff}]
  }, {onSerial: v => emit('ACIA', v)})
  if (banked) {
    m.loadRom128(0, bytes)
    m.loadRom128(1, bytes.subarray(16384))
  } else m.mem.set(bytes)
  const {disasmZ80} = await import('./engines/computers/z80-disasm.js')
  const {cpu, ula} = m
  if (ula) {
    const out = cpu.outPort
    cpu.outPort = (port, v) => {
      out(port, v)
      if (!(port & 1)) emit('ULA', v)
    }
  }
  return {
    pc: () => cpu.pc,
    decode() {
      const mem = this.memory()
      return disasmZ80(a => mem[a & 65535], cpu.pc).text
    },
    peek(address) {
      if (banked && address < 0x4000) return m.roms[m._bank.rom][address]
      if (banked && address >= 0xc000) return m.pages[m._bank.page][address - 0xc000]
      return m.mem[address]
    },
    memory() {
      if (!banked) return m.mem
      // Only the two middle windows are backed by the flat array on 128K.
      const mem = m.mem.slice()
      mem.set(m.roms[m._bank.rom])
      mem.set(m.pages[m._bank.page], 0xc000)
      return mem
    },
    input(value) {
      if (serial) {
        const acia = m.chips.acia1
        if (acia.rdrf) throw Error('ACIA input is still pending')
        acia.rxPush(hexByte(value))
        return
      }
      const keys = value.toLowerCase() === 'release' ? [] : value.toLowerCase().split(/\s+/)
      if (!keys.every(k => /^([a-z0-9]|caps|sym|space|enter)$/.test(k))) throw Error('Unknown Spectrum key')
      ula.setKeys(keys)
    },
    step() {
      m.step()
      if (cpu.halted && !cpu.iff1) return 'halted'
    },
    read() {
      const {pc, sp, a, f, bc, de, hl, ix, iy, i, r} = cpu
      const registers = {pc, sp, a, f, bc, de, hl, ix, iy, i, r}
      if (serial) return {cycles: m.cycles, registers: {...registers, rxReady: Number(m.chips.acia1.rdrf)}}
      if (banked) Object.assign(registers, m._bank)
      return {cycles: m.cycles, video: ula.videoFrame(), registers: {...registers, border: ula.border, speaker: ula.speaker}}
    }
  }
}
