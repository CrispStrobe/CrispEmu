// SPDX-License-Identifier: MPL-2.0
// Adapters only. Instruction decode, RAM, ports and clocks live in cw-board.
export const listings = {
  cardiac: '01: 104\n02: 504\n03: 900\n04: 042',
  microtronic: '00: 1A0\n01: FE0\n02: F00'
}
const p1 = '23 2A 39 04 03'
export const trainers = {
  mcs48: ['Intel MCS-48', p1, 'Raw code at $000. Write 42 to P1 and loop. Up to 4096 bytes.'],
  cp1: ['Kosmos CP1 · 8049 firmware', p1, '8049 firmware, up to 2048 bytes padded with $FF. Write 42 to P1. No monitor required.'],
  sbc6507: ['6507 SBC · 6532 RIOT', 'A9 FF 85 81 A9 2A 85 80 4C 08 10',
    'ROM at $1000. Set PA to output and write 42. A full 4 KiB ROM supplies its own vectors. Uses a masked CMOS core.'],
  tms1600: ['TI TMS1600', '79 0A 83',
    'Load ten into A and transfer it to O. Short programs follow the reset page LFSR. Use 4096 bytes for a physical ROM.'],
  microtronic: ['Busch Microtronic 2090', '01 A0 0F E0 0F 00',
    'Three hex digits per word. Load ten into R0, write OUT and halt. Behavioral model.'],
  cardiac: ['CARDIAC', '00 68 01 F8 03 84 00 2A',
    'Decimal words. Use @NN for the entry cell. Load cell 04, output 42 and halt.']
}

function words(bytes) {
  if (bytes.length % 2) throw Error('Each word needs two bytes')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return Array.from({length: bytes.length / 2}, (_, i) => view.getInt16(2 * i))
}

export async function createTrainer(id, bytes, emit) {
  if (id === 'cardiac') {
    const {createCardiacMachine, stepCardiacMachine, enqueueCardiacInput} = await import('./engines/trainers/cardiac-machine.js')
    const m = createCardiacMachine(typeof bytes === 'string' ? bytes : {entry: 1, words: words(bytes).map((value, i) => ({address: i + 1, value}))})
    return {
      input(value) {
        if (!/^-?\d{1,3}$/.test(value)) throw Error('Enter a card from -999 to 999')
        enqueueCardiacInput(m, Number(value))
      },
      step() {
        const event = stepCardiacMachine(m)
        if (m.error) throw Error(m.error)
        if (event?.output != null) emit('CARD', event.output)
        if (m.waiting) return 'waiting'
        if (m.halted) return 'halted'
      },
      read: () => ({registers: {pc: m.pc, acc: m.acc}})
    }
  }
  if (id === 'microtronic') {
    const {createMicrotronicMachine, stepMicrotronicMachine, keyMicrotronicMachine} = await import('./engines/trainers/microtronic-machine.js')
    const m = createMicrotronicMachine(typeof bytes === 'string' ? bytes : words(bytes))
    keyMicrotronicMachine(m, 'RUN')
    return {
      input(value) {
        if (!/^[0-9a-f]$/i.test(value)) throw Error('Enter a single hexadecimal key')
        keyMicrotronicMachine(m, value)
      },
      step() {
        const word = m.program[m.pc]
        stepMicrotronicMachine(m, {singleStep: false})
        if (m.error) throw Error(m.error)
        if ((word & 0xff0) === 0xfe0) emit('OUT', m.output)
        if (m.waitingForKey !== null) return 'waiting'
        if (word === 0xf00) return 'halted'
      },
      read: () => ({display: m.display, registers: {pc: m.pc, out: m.output,
        c: +m.carry, z: +m.zero, ...Object.fromEntries(m.registers.map((v, i) => ['r' + i.toString(16), v]))}})
    }
  }
  if (id === 'tms1600') {
    const {Tms1600, nextTms1600Word, TMS1600_RESET_ADDRESS} = await import('./engines/trainers/tms1600.js')
    if (bytes.length > 64 && bytes.length !== 4096) throw Error('Use up to 64 instructions or a 4096-byte ROM')
    const rom = new Uint8Array(4096)
    if (bytes.length === 4096) rom.set(bytes)
    else {
      let word = 0
      for (const byte of bytes) {
        rom[TMS1600_RESET_ADDRESS + word] = byte
        word = nextTms1600Word(word)
      }
    }
    const cpu = new Tms1600(rom)
    return {
      step() {
        const r = cpu.r
        if (cpu.step() === 0x0a) emit('O', cpu.o)
        if (cpu.r !== r) emit('R', cpu.r)
      },
      read: () => ({registers: {pc: cpu.address, a: cpu.a, x: cpu.x, y: cpu.y, o: cpu.o, r: cpu.r}})
    }
  }
  if (id === 'sbc6507') {
    const {M6507Machine} = await import('./engines/trainers/m6507-machine.js')
    if (bytes.length > 4096) throw Error('ROM exceeds 4096 bytes')
    const rom = new Uint8Array(4096)
    rom.set(bytes)
    if (bytes.length !== rom.length) rom.set([0, 0x10], 0xffc)
    const m = new M6507Machine()
    m.loadRom(rom)
    m.reset()
    const {disasm6502} = await import('./engines/computers/w65c02-disasm.js')
    const {cpu, riot} = m
    return {
      pc: () => cpu.pc, memory: () => m.rom, memoryBase: 0x1000,
      decode: () => (cpu.pc & 0x1000) && (cpu.pc & 4095) <= 4093 ?
        disasm6502(a => m.rom[a & 4095], cpu.pc).text : undefined,
      step() {
        const a = riot.ora & riot.ddra, b = riot.orb & riot.ddrb
        m.step()
        if (a !== (riot.ora & riot.ddra)) emit('PA', riot.ora & riot.ddra)
        if (b !== (riot.orb & riot.ddrb)) emit('PB', riot.orb & riot.ddrb)
        if (cpu.stopped) return 'halted'
        if (cpu.waiting) return 'waiting'
      },
      read: () => ({cycles: m.cycles, registers: {pc: cpu.pc, a: cpu.a, x: cpu.x, y: cpu.y,
        s: cpu.s, p: cpu.p, pa: riot.ora, pb: riot.orb, ddra: riot.ddra, ddrb: riot.ddrb}})
    }
  }
  let m
  if (id === 'cp1') {
    const {Cp1Machine} = await import('./engines/trainers/cp1-machine.js')
    if (bytes.length > 2048) throw Error('CP1 firmware exceeds 2048 bytes')
    const rom = new Uint8Array(2048).fill(255)
    rom.set(bytes)
    m = new Cp1Machine({rom})
  } else {
    const {MCS48} = await import('./engines/trainers/mcs48.js')
    m = new MCS48({rom: bytes})
  }
  const cpu = m.cpu ?? m
  const {disasmMCS48} = await import('./engines/trainers/mcs48-disasm.js')
  return {
    pc: () => cpu.pc, memory: () => cpu.rom,
    decode: () => disasmMCS48(cpu.rom, cpu.pc).text,
    step() {
      const {p1, p2} = cpu
      m.step()
      if (cpu.p1 !== p1) emit('P1', cpu.p1)
      if (cpu.p2 !== p2) emit('P2', cpu.p2)
    },
    read: () => ({cycles: m.cycles, segments: m.getDisplay?.().digits, registers: {pc: cpu.pc, a: cpu.a, psw: cpu.psw, p1: cpu.p1, p2: cpu.p2}})
  }
}
